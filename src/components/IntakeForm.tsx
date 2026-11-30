import React, { useState, useRef, useEffect } from "react";
import {
  Mic,
  MicOff,
  Camera,
  ImagePlus,
  X,
  Sparkles,
  AlertCircle,
  ChevronDown,
  Loader2,
  Stethoscope,
} from "lucide-react";
import type { InferenceModeSetting, InferenceSourceType, PresetCase } from "../types/triage";
import { triagePatientIntake } from "../services/triageAI";
import { InferenceSourceBadge } from "./InferenceSourceBadge";
import { saveTriageRecord, type StorageMode } from "../services/triageStore";

interface IntakeFormProps {
  inferenceMode: InferenceModeSetting;
  storageMode: StorageMode;
  isOnline: boolean;
  onTriageCreated?: () => void;
}

const MAX_PHOTO_SIZE = 700_000;

function encodePhoto(source: CanvasImageSource, width: number, height: number): string {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Image conversion is unavailable.");

  for (const maxSide of [1280, 960, 640]) {
    const scale = Math.min(1, maxSide / Math.max(width, height));
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    const photo = canvas.toDataURL("image/jpeg", 0.8);
    // The attachment is stored as text inside the Firestore document.
    if (photo.startsWith("data:image/jpeg;") && photo.length <= MAX_PHOTO_SIZE) return photo;
  }

  throw new Error("The image could not be compressed for attachment.");
}

type CameraState = "closed" | "opening" | "preview";
type DictationState = "idle" | "starting" | "listening" | "stopping";
type LocalSpeechStatus = "checking" | "available" | "downloadable" | "downloading" | "unavailable";
const SPEECH_LANGUAGE = "en-US";
const LOCAL_SPEECH_OPTIONS = { langs: [SPEECH_LANGUAGE], processLocally: true };

interface BrowserSpeechRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  processLocally?: boolean;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

interface BrowserSpeechRecognitionConstructor {
  new (): BrowserSpeechRecognition;
  available?(options: typeof LOCAL_SPEECH_OPTIONS): Promise<LocalSpeechStatus>;
  install?(options: typeof LOCAL_SPEECH_OPTIONS): Promise<boolean>;
}

function getSpeechRecognition() {
  const speechWindow = window as Window & {
    SpeechRecognition?: BrowserSpeechRecognitionConstructor;
    webkitSpeechRecognition?: BrowserSpeechRecognitionConstructor;
  };
  return speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
}

const DICTATION_ERRORS: Record<string, string> = {
  "not-allowed": "Microphone access was denied. Allow it in your browser and try again.",
  "service-not-allowed": "This browser blocked its speech recognition service.",
  "audio-capture": "No microphone is available. Check your Windows microphone settings.",
  "network": "The browser's speech recognition service could not connect.",
  "language-not-supported": "Chrome’s speech pack is unavailable. Prepare offline dictation again or type your observations.",
  "no-speech": "No speech was detected. Try again and speak clearly into the microphone.",
};

const PRESET_CASES: PresetCase[] = [
  {
    label: "Flood trauma — leg laceration",
    icon: "🌊",
    notes:
      "Patient rescued from swiftwater. Deep 14cm laceration across right lower leg with heavy venous bleeding. Pale, BP 94/60, pulse 115 bpm. Alert but shivering vigorously. Needs wound exploration and hemostasis.",
  },
  {
    label: "3-day pediatric fever + dehydration",
    icon: "👶",
    notes:
      "2-year-old child with persistent 39.2C fever for 3 days. Lethargic, sunken eyes, dry oral mucosa, skin tenting. Refusing oral fluids, diarrhea x6 in last 12 hours. Capillary refill > 3s.",
  },
  {
    label: "Elderly severe chest pain",
    icon: "🫀",
    notes:
      "67-year-old male presenting with sudden substernal crushing chest pressure radiating to left jaw. Diaphoretic, dyspneic on room air with SpO2 89%, BP 178/104. History of hypertension and stent placement.",
  },
  {
    label: "Building collapse crush injury",
    icon: "🏚️",
    notes:
      "38-year-old construction worker extricated after 4 hours trapped under collapsed concrete slab. Severe pain and swelling in bilateral thighs, gross hematuria (coca-cola urine). High risk crush injury syndrome.",
  },
];

export const IntakeForm: React.FC<IntakeFormProps> = ({
  inferenceMode,
  storageMode,
  isOnline,
  onTriageCreated,
}) => {
  const [notes, setNotes] = useState("");
  const [photoBase64, setPhotoBase64] = useState<string | null>(null);
  const [isPreparingPhoto, setIsPreparingPhoto] = useState(false);
  const [cameraState, setCameraState] = useState<CameraState>("closed");
  const [cameraReady, setCameraReady] = useState(false);
  const cameraOpen = cameraState !== "closed";
  const [dictationState, setDictationState] = useState<DictationState>("idle");
  const [localSpeechStatus, setLocalSpeechStatus] = useState<LocalSpeechStatus>("checking");
  const [preparingSpeech, setPreparingSpeech] = useState(false);
  const isDictating = dictationState !== "idle";
  const [isProcessing, setIsProcessing] = useState(false);
  const [lastSource, setLastSource] = useState<InferenceSourceType | null>(null);
  const [firebaseFailed, setFirebaseFailed] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const notesRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement>(null);
  const attachmentMenuRef = useRef<HTMLDetailsElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const cameraStream = useRef<MediaStream | null>(null);
  const cameraRequest = useRef(0);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const dictationBase = useRef("");

  useEffect(() => {
    const SpeechRecognition = getSpeechRecognition();
    if (!SpeechRecognition) return;

    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = SPEECH_LANGUAGE;
    recognition.onstart = () => {
      setDictationState((state) => state === "starting" ? "listening" : state);
    };
    recognition.onresult = ({ results }) => {
      // The browser returns the full session and can replace earlier partial words.
      const transcript = Array.from(results, (result) => result[0]?.transcript.trim())
        .filter(Boolean)
        .join(" ");
      const base = dictationBase.current;
      const separator = base && transcript && !/\s$/.test(base) ? " " : "";
      setNotes(base + separator + transcript);
    };
    recognition.onerror = ({ error }) => {
      if (error !== "aborted") {
        setErrorMsg(DICTATION_ERRORS[error] ?? "Dictation stopped unexpectedly. Try again or type your observations.");
      }
    };
    recognition.onend = () => setDictationState("idle");
    recognitionRef.current = recognition;

    return () => {
      recognition.onstart = null;
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      recognition.abort();
      recognitionRef.current = null;
    };
  }, []);

  useEffect(() => {
    const SpeechRecognition = getSpeechRecognition();
    if (!SpeechRecognition?.available || !SpeechRecognition.install) {
      setLocalSpeechStatus("unavailable");
      return;
    }
    let active = true;
    SpeechRecognition.available(LOCAL_SPEECH_OPTIONS).then(
      (status) => { if (active) setLocalSpeechStatus(status); },
      () => { if (active) setLocalSpeechStatus("unavailable"); },
    );
    return () => { active = false; };
  }, [isOnline, preparingSpeech]);

  const prepareOfflineDictation = async () => {
    const SpeechRecognition = getSpeechRecognition();
    if (!SpeechRecognition?.install || preparingSpeech) return;
    if (!navigator.onLine) {
      setErrorMsg("Connect to the internet to download Chrome’s English speech pack.");
      return;
    }
    setErrorMsg("");
    setPreparingSpeech(true);
    try {
      const installed = await SpeechRecognition.install(LOCAL_SPEECH_OPTIONS);
      if (installed) {
        setLocalSpeechStatus("available");
      } else {
        setErrorMsg("Chrome couldn’t install the English speech pack. Try again while connected.");
      }
    } catch {
      setErrorMsg("Chrome couldn’t install the English speech pack. Check browser permissions and try again.");
    } finally {
      setPreparingSpeech(false);
    }
  };

  const toggleDictation = () => {
    const recognition = recognitionRef.current;
    if (!recognition) {
      setErrorMsg("Speech recognition is unavailable in this browser. Open ZeroHour Triage in desktop Chrome or type your observations.");
      return;
    }

    if (isDictating) {
      setDictationState("stopping");
      recognition.stop();
      return;
    }

    const useLocalSpeech = !isOnline;
    if (useLocalSpeech && (localSpeechStatus !== "available" || !("processLocally" in recognition))) {
      setErrorMsg(localSpeechStatus === "unavailable"
        ? "This Chrome setup can’t dictate offline. Type your observations to continue."
        : "Offline dictation needs Chrome’s English speech pack. Reconnect and select Enable offline dictation.");
      return;
    }

    dictationBase.current = notes;
    setErrorMsg("");
    setDictationState("starting");
    try {
      if ("processLocally" in recognition) recognition.processLocally = useLocalSpeech;
      recognition.start();
    } catch (error) {
      console.warn("Could not start speech recognition:", error);
      setDictationState("idle");
      setErrorMsg("Dictation could not start. Check microphone access and try again.");
    }
  };

  useEffect(() => () => {
    cameraRequest.current++;
    cameraStream.current?.getTracks().forEach((track) => track.stop());
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (cameraState === "preview" && video) video.srcObject = cameraStream.current;
  }, [cameraState]);

  const closeCamera = () => {
    cameraRequest.current++;
    cameraStream.current?.getTracks().forEach((track) => track.stop());
    cameraStream.current = null;
    setCameraReady(false);
    setCameraState("closed");
  };

  const openCamera = async () => {
    if (cameraOpen || isPreparingPhoto || isProcessing) return;
    if (attachmentMenuRef.current) attachmentMenuRef.current.open = false;
    setErrorMsg("");

    if (!navigator.mediaDevices?.getUserMedia) {
      if (window.matchMedia("(pointer: coarse)").matches) {
        nativeCameraInputRef.current?.click();
      } else {
        setErrorMsg("Direct capture needs a camera-enabled browser on localhost or HTTPS. You can still choose an image file.");
      }
      return;
    }

    const request = ++cameraRequest.current;
    setCameraState("opening");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      if (request !== cameraRequest.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      cameraStream.current = stream;
      setCameraState("preview");
    } catch (error) {
      if (request !== cameraRequest.current) return;
      closeCamera();
      setErrorMsg(error instanceof DOMException && error.name === "NotAllowedError"
        ? "Camera access was denied. Allow camera access in your browser or choose an image file."
        : "Could not open the camera. Check that it is connected and available, or choose an image file.");
    }
  };

  const takePhoto = () => {
    const video = videoRef.current;
    if (!cameraReady || !video?.videoWidth || !video.videoHeight) return;

    try {
      setPhotoBase64(encodePhoto(video, video.videoWidth, video.videoHeight));
      setErrorMsg("");
    } catch {
      setErrorMsg("Could not capture the photo. Try again or choose an image file.");
    } finally {
      closeCamera();
    }
  };

  const handleImageUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;

    setIsPreparingPhoto(true);
    setErrorMsg("");
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      setPhotoBase64(encodePhoto(image, image.naturalWidth, image.naturalHeight));
    } catch {
      setErrorMsg("Could not attach this image. Choose a readable photo and try again.");
    } finally {
      URL.revokeObjectURL(url);
      setIsPreparingPhoto(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isDictating || isProcessing || cameraOpen || isPreparingPhoto || !notes.trim()) return;

    setIsProcessing(true);
    setLastSource(null);
    setFirebaseFailed(false);
    setErrorMsg("");

    try {
      // 1. Run hybrid structured triage extraction
      const { extraction, inferenceSource, firebaseFailed } = await triagePatientIntake(
        notes.trim(),
        inferenceMode,
        photoBase64 || undefined
      );

      // 2. Persist to Firestore with persistent offline cache
      await saveTriageRecord(
        storageMode,
        extraction,
        notes.trim(),
        inferenceSource,
        photoBase64 || undefined
      );

      setLastSource(inferenceSource);
      setFirebaseFailed(Boolean(firebaseFailed));

      // Reset form
      setNotes("");
      setPhotoBase64(null);
      if (onTriageCreated) onTriageCreated();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMsg(`Triage processing error: ${msg}`);
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <section aria-labelledby="field-intake-title" className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
      <h2 id="field-intake-title" className="mb-5 flex items-center gap-2 text-xl font-semibold tracking-tight text-blue-950">
        <Stethoscope aria-hidden="true" className="h-5 w-5 text-blue-700" />
        Emergency field intake
      </h2>

      <form onSubmit={handleSubmit}>
        <div className="mb-3">
          <label htmlFor="field-notes" className="mb-2 block text-sm font-medium text-slate-800">
            Patient observations
          </label>
          <textarea
            id="field-notes"
            ref={notesRef}
            value={notes}
            readOnly={isDictating}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Enter symptoms, vital signs, and relevant history."
            rows={5}
            className="w-full min-h-32 resize-y rounded-xl border border-slate-300 bg-slate-50 p-3.5 text-base text-slate-900 placeholder:text-slate-500 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
          />

          <div id="dictation-status" role="status">
            {isDictating && (
              <span className="mt-1 inline-flex items-center gap-2 text-sm text-rose-800">
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-rose-500 motion-safe:animate-pulse" />
                {dictationState === "starting" ? "Starting microphone..." :
                  dictationState === "stopping" ? "Finishing transcript..." :
                    recognitionRef.current?.processLocally ? "Listening on device..." : "Listening online..."}
              </span>
            )}
            {!isDictating && localSpeechStatus === "available" && (
              <p className="mt-1 text-sm text-slate-600">Offline dictation ready</p>
            )}
          </div>
          {(localSpeechStatus === "downloadable" || localSpeechStatus === "downloading" || preparingSpeech) && (
            <button
              type="button"
              onClick={() => void prepareOfflineDictation()}
              disabled={preparingSpeech || isDictating}
              className="mt-1 min-h-9 rounded-md px-2 text-sm font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-60"
            >
              {preparingSpeech ? "Preparing offline dictation…" : "Enable offline dictation"}
            </button>
          )}
        </div>

        {cameraOpen && (
          <section aria-label="Camera preview" className="mb-3 max-w-lg rounded-xl border border-slate-200 bg-slate-50 p-3">
            {cameraState === "opening" ? (
              <p role="status" className="text-sm text-slate-700">Waiting for camera access...</p>
            ) : (
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                aria-label="Live camera"
                onLoadedData={() => setCameraReady(true)}
                onError={() => {
                  closeCamera();
                  setErrorMsg("Could not display the camera preview. Try again or choose an image file.");
                }}
                className="max-h-[45vh] w-full rounded-lg bg-slate-950 object-contain"
              />
            )}
            <div className="mt-3 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={closeCamera}
                className="min-h-10 rounded-lg border border-slate-300 px-3 text-sm font-medium text-slate-700 hover:bg-blue-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={takePhoto}
                disabled={!cameraReady}
                className="min-h-10 rounded-lg bg-blue-700 px-3 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
              >
                Capture photo
              </button>
            </div>
          </section>
        )}

        {/* Photo Attachment Preview */}
        {photoBase64 && (
          <div className="mb-3 flex items-center gap-3 p-2 bg-slate-50 rounded-xl border border-slate-200 max-w-sm">
            <img
              src={photoBase64}
              alt="Attached photo"
              className="w-14 h-14 object-cover rounded-lg border border-slate-300"
            />
            <div className="flex-1 min-w-0">
              <div className="text-xs font-medium text-slate-800 truncate">
                Clinical photo attached
              </div>
              <div className="text-[10px] text-slate-600">Ready for multimodal analysis</div>
            </div>
            <button
              type="button"
              onClick={() => setPhotoBase64(null)}
              aria-label="Remove photo"
              className="p-1.5 text-slate-600 hover:text-rose-800 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Error notification */}
        {errorMsg && (
          <div role="alert" className="mb-3 text-sm text-rose-800 bg-rose-50 border border-rose-200 p-2.5 rounded-lg flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-700 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Bottom Actions Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200">
          <div className="flex flex-wrap items-center gap-2">
            {/* Microphone Dictation Button */}
            <button
              type="button"
              onClick={toggleDictation}
              disabled={isProcessing || preparingSpeech || dictationState === "stopping"}
              aria-controls="field-notes"
              aria-describedby="dictation-status"
              className={`flex items-center gap-1.5 min-h-11 px-3 rounded-lg text-sm font-medium transition-all disabled:opacity-60 ${
                isDictating
                  ? "bg-rose-600 text-white shadow-md shadow-rose-600/30 animate-pulse"
                  : "bg-slate-100 hover:bg-blue-100 text-slate-700 border border-slate-300"
              }`}
              title="Dictate clinical observations using browser Web Speech API"
            >
              {isDictating ? (
                <>
                  <MicOff className="w-3.5 h-3.5" />
                  <span>Stop dictation</span>
                </>
              ) : (
                <>
                  <Mic className="w-3.5 h-3.5 text-rose-700" />
                  <span>Dictate</span>
                </>
              )}
            </button>

            <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleImageUpload} />
            <input ref={nativeCameraInputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={handleImageUpload} />
            <details ref={attachmentMenuRef} className="relative">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-100 px-3 text-sm font-medium text-slate-700 hover:bg-blue-100 [&::-webkit-details-marker]:hidden">
                <Camera aria-hidden="true" className="h-4 w-4 text-blue-700" />
                {isPreparingPhoto ? "Preparing photo..." : "Attach photo"}
                <ChevronDown aria-hidden="true" className="h-3.5 w-3.5" />
              </summary>
              <div className="absolute top-full z-10 mt-1 grid w-36 rounded-lg border border-slate-200 bg-white p-1 shadow-md">
                <button
                  type="button"
                  onClick={openCamera}
                  disabled={cameraOpen || isPreparingPhoto || isProcessing}
                  className="flex min-h-10 items-center gap-2 rounded-md px-2 text-left text-sm text-slate-800 hover:bg-blue-50 disabled:opacity-50"
                >
                  <Camera aria-hidden="true" className="h-4 w-4 text-blue-700" />
                  Take photo
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (attachmentMenuRef.current) attachmentMenuRef.current.open = false;
                    fileInputRef.current?.click();
                  }}
                  disabled={cameraOpen || isPreparingPhoto || isProcessing}
                  className="flex min-h-10 items-center gap-2 rounded-md px-2 text-left text-sm text-slate-800 hover:bg-blue-50 disabled:opacity-50"
                >
                  <ImagePlus aria-hidden="true" className="h-4 w-4 text-blue-700" />
                  Choose file
                </button>
              </div>
            </details>
          </div>

          {/* Submit Button */}
          <button
            type="submit"
            disabled={isDictating || isProcessing || cameraOpen || isPreparingPhoto || !notes.trim()}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50 sm:w-auto"
          >
            {isProcessing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Processing intake…</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4 text-blue-100" />
                <span>Extract and log</span>
              </>
            )}
          </button>
        </div>
        <div role="status" className={lastSource ? "mt-3 flex flex-wrap items-center gap-2 text-sm text-slate-700" : undefined}>
          {lastSource && <>Processed by <InferenceSourceBadge source={lastSource} /></>}
          {firebaseFailed && <p className="w-full">Firebase AI couldn’t complete extraction. The record was saved using the local rulebook.</p>}
        </div>
      </form>

      <details className="group mt-4 border-t border-slate-200 pt-2">
        <summary className="flex min-h-10 w-fit cursor-pointer list-none items-center gap-1.5 text-sm font-medium text-slate-700 hover:text-blue-800 [&::-webkit-details-marker]:hidden">
          Try a demo case
          <ChevronDown aria-hidden="true" className="h-4 w-4 group-open:rotate-180" />
        </summary>
        <div className="grid gap-2 pb-1 sm:grid-cols-2">
          {PRESET_CASES.map((preset) => (
            <button
              key={preset.label}
              type="button"
              disabled={isDictating || isProcessing}
              onClick={(event) => {
                setNotes(preset.notes);
                const disclosure = event.currentTarget.closest("details");
                if (disclosure) disclosure.open = false;
                notesRef.current?.focus();
              }}
              className="flex min-h-11 items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-left text-sm text-slate-800 hover:bg-blue-50 disabled:opacity-50"
            >
              <span aria-hidden="true">{preset.icon}</span>
              {preset.label}
            </button>
          ))}
        </div>
      </details>
    </section>
  );
};
