import { useEffect, useState } from "react";
import { Activity, ChevronDown, CircleCheck, Cloud, Cpu, Database, Loader2, Settings2, Wifi, WifiOff } from "lucide-react";
import type { DeviceModelStatus, InferenceModeSetting } from "../types/triage";
import { aiService } from "../lib/firebase";
import type { StorageStatus } from "../services/triageStore";
import { checkDeviceModelAvailability, initializeOnDeviceModel, subscribeDeviceModelStatus, subscribeInferenceActivity } from "../services/triageAI";

const localModelLabels: Record<DeviceModelStatus, string> = {
  not_initialized: "Checking Chrome model",
  checking: "Checking Chrome model",
  downloadable: "Chrome model downloadable",
  downloading: "Downloading Chrome model",
  ready: "Chrome model ready",
  unsupported: "Chrome model unavailable",
  error: "Chrome model unverified",
};

const storageLabels: Record<StorageStatus, string> = {
  local: "Local storage",
  connecting: "Connecting to Firebase",
  firebase: "Connected to Firebase",
  firebase_cache: "Firebase offline cache",
  firebase_error: "Firebase unavailable",
};

interface TopBarProps {
  activeTab: "intake" | "supervisor";
  setActiveTab: (tab: "intake" | "supervisor") => void;
  isOnline: boolean;
  storageStatus: StorageStatus;
  pendingSyncCount: number;
  inferenceMode: InferenceModeSetting;
  setInferenceMode: (mode: InferenceModeSetting) => void;
  cloudAvailable: boolean;
  onSignIn?: () => void;
  onUseLocal?: () => void;
  onSignOut?: () => void;
}

export function TopBar({
  activeTab, setActiveTab, isOnline, storageStatus, pendingSyncCount, inferenceMode, setInferenceMode, cloudAvailable, onSignIn, onUseLocal, onSignOut,
}: TopBarProps) {
  const [inferenceActivity, setInferenceActivity] = useState({ chrome: 0, firebase: 0 });
  const [deviceStatus, setDeviceStatus] = useState<DeviceModelStatus>("not_initialized");
  const [deviceProgress, setDeviceProgress] = useState(0);
  const [statusMessage, setStatusMessage] = useState("");
  const [isInitializing, setIsInitializing] = useState(false);

  useEffect(() => {
    const unsubscribe = subscribeDeviceModelStatus((status, progress, message) => {
      setDeviceStatus(status);
      setDeviceProgress(progress);
      setStatusMessage(message ?? "");
    });
    void checkDeviceModelAvailability();
    return unsubscribe;
  }, []);

  useEffect(() => subscribeInferenceActivity(setInferenceActivity), []);

  async function enableOfflineAI() {
    setIsInitializing(true);
    try {
      await initializeOnDeviceModel();
    } finally {
      setIsInitializing(false);
    }
  }

  const ConnectionIcon = isOnline ? Wifi : WifiOff;
  const isChromeRunning = inferenceActivity.chrome > 0;
  const isFirebaseRunning = cloudAvailable && inferenceActivity.firebase > 0;
  const isFirebaseEnabled = cloudAvailable && !!aiService;
  const isChromeReady = deviceStatus === "ready";
  const ChromeIcon = isChromeRunning ? Loader2 : isChromeReady ? CircleCheck : Cpu;
  const FirebaseIcon = isFirebaseRunning ? Loader2 : Cloud;
  const currentStorage = !isOnline && storageStatus === "firebase" ? "firebase_cache" : storageStatus;
  const localModelLabel = isChromeRunning ? "Chrome local model running" : localModelLabels[deviceStatus];
  const firebaseModelLabel = isFirebaseRunning ? "Firebase AI running" : isFirebaseEnabled ? "Firebase AI on" : "Firebase AI off";

  const inactiveBadge = "border-slate-200 bg-slate-50 text-slate-700";
  const chromeBadge = isChromeRunning ? "border-emerald-800 bg-emerald-800 font-semibold text-white"
    : isChromeReady ? "border-emerald-300 bg-emerald-100 font-semibold text-emerald-950" : inactiveBadge;
  const firebaseBadge = isFirebaseRunning ? "border-blue-800 bg-blue-800 font-semibold text-white"
    : isFirebaseEnabled ? "border-blue-300 bg-blue-100 font-semibold text-blue-950" : inactiveBadge;

  return (
    <header className="border-b border-blue-100 bg-white">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-4 sm:pt-5">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl border border-blue-200 bg-blue-50 text-blue-700">
              <Activity aria-hidden="true" className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-blue-950">
                ZeroHour <span className="text-blue-700">Triage</span>
              </h1>
              <p className="text-xs text-slate-600">AI medic assistant when every minute counts</p>
            </div>
          </div>
          <div role="status" className="flex flex-wrap items-center gap-2 text-xs font-medium">
            <span className={`inline-flex items-center gap-1.5 ${isOnline ? "text-slate-600" : "text-amber-800"}`}>
              <ConnectionIcon aria-hidden="true" className="h-4 w-4" />
              {isOnline ? "Online" : "Offline"}
            </span>
            <span className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 ${currentStorage === "firebase"
              ? "border-blue-200 bg-blue-50 text-blue-800"
              : "border-slate-200 bg-slate-50 text-slate-700"}`}>
              <Database aria-hidden="true" className="h-4 w-4" />
              {storageLabels[currentStorage]}
            </span>
            {pendingSyncCount > 0 && (
              <span className="text-amber-800">{pendingSyncCount} pending sync</span>
            )}
            <span className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 ${chromeBadge}`}>
              <ChromeIcon aria-hidden="true" className={`h-4 w-4 ${isChromeRunning ? "motion-safe:animate-spin" : ""}`} />
              {localModelLabel}
            </span>
            <span className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 ${firebaseBadge}`}>
              <FirebaseIcon aria-hidden="true" className={`h-4 w-4 ${isFirebaseRunning ? "motion-safe:animate-spin" : ""}`} />
              {firebaseModelLabel}
            </span>
          </div>
        </div>

        <div className="relative mt-3 flex flex-wrap items-center justify-between gap-x-3">
          <nav aria-label="Workspace" className="flex gap-4 sm:gap-7">
            {([
              { id: "intake", label: "Field Intake", Icon: Activity },
              { id: "supervisor", label: "Basecamp Handoff", Icon: Cloud },
            ] as const).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                aria-current={activeTab === id ? "page" : undefined}
                onClick={() => setActiveTab(id)}
                className={`inline-flex min-h-11 items-center gap-1.5 border-b-2 text-sm font-medium ${activeTab === id
                  ? "border-blue-700 text-blue-700"
                  : "border-transparent text-slate-700 hover:text-blue-800"}`}
              >
                <Icon aria-hidden="true" className="h-4 w-4" />
                {label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-4">
            <details className="group">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-sm text-slate-700 hover:text-blue-800 [&::-webkit-details-marker]:hidden">
                <Settings2 aria-hidden="true" className="h-4 w-4" />
                <span>AI settings</span>
                <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 group-open:rotate-180" />
              </summary>
              <div className="absolute right-0 top-full z-20 grid w-64 max-w-full gap-3 rounded-xl border border-slate-300 bg-white p-4 shadow-xl">
                <label className="grid gap-1.5 text-sm text-slate-700">
                  Inference mode
                  <select
                    value={inferenceMode}
                    disabled={!cloudAvailable}
                    onChange={(event) => setInferenceMode(event.target.value as InferenceModeSetting)}
                    className="w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-2 text-sm text-slate-900"
                  >
                    <option value="PREFER_ON_DEVICE">Prefer on-device</option>
                    <option value="ONLY_ON_DEVICE">Only on-device</option>
                    <option value="PREFER_IN_CLOUD">Prefer cloud</option>
                  </select>
                </label>
                {deviceStatus !== "ready" && (
                  <button
                    type="button"
                    onClick={enableOfflineAI}
                    disabled={!isOnline || isInitializing || deviceStatus === "checking" || deviceStatus === "downloading"}
                    className="flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 px-3 text-sm text-slate-900 hover:bg-blue-50 disabled:opacity-60"
                  >
                    <Cpu aria-hidden="true" className="h-4 w-4 text-blue-700" />
                    {deviceStatus === "downloading" ? `Downloading (${deviceProgress}%)` :
                      isInitializing ? "Preparing model…" : "Enable offline AI"}
                  </button>
                )}
                {statusMessage && deviceStatus !== "ready" && (
                  <p role="status" className="text-xs text-slate-600">{statusMessage}</p>
                )}
              </div>
            </details>
            {onSignIn && (
              <button
                type="button"
                onClick={onSignIn}
                disabled={!isOnline}
                className="min-h-11 text-sm font-medium text-blue-700 hover:text-blue-900 disabled:text-slate-500"
              >
                {isOnline ? "Sign in to Firebase" : "Sign in when online"}
              </button>
            )}
            {onUseLocal && (
              <button type="button" onClick={onUseLocal} className="min-h-11 text-sm font-medium text-slate-700 hover:text-blue-800">
                Local workspace
              </button>
            )}
            {onSignOut && (
              <button
                type="button"
                onClick={onSignOut}
                className="min-h-11 text-sm font-medium text-slate-700 hover:text-blue-800"
              >
                Sign out
              </button>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
