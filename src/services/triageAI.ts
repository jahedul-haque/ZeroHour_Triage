import { InferenceSource } from "firebase/ai";
import {
  aiService,
  InferenceMode,
  Schema,
  getGenerativeModel,
  getTemplateGenerativeModel,
} from "../lib/firebase";
import type {
  DeviceModelStatus,
  InferenceModeSetting,
  InferenceSourceType,
  SituationReport,
  TriageExtraction,
  TriageRecord,
} from "../types/triage";

const CLOUD_MODEL = "gemini-3.5-flash-lite";

// Live listeners for device model download status & progress
type StatusListener = (status: DeviceModelStatus, progress: number, message?: string) => void;
const statusListeners = new Set<StatusListener>();

let currentDeviceStatus: DeviceModelStatus = "not_initialized";
let currentProgress = 0;
let lastStatusMessage = "";

export function subscribeDeviceModelStatus(listener: StatusListener): () => void {
  statusListeners.add(listener);
  listener(currentDeviceStatus, currentProgress, lastStatusMessage);
  return () => {
    statusListeners.delete(listener);
  };
}

function notifyStatus(status: DeviceModelStatus, progress: number, message = "") {
  currentDeviceStatus = status;
  currentProgress = progress;
  lastStatusMessage = message;
  statusListeners.forEach((fn) => fn(status, progress, message));
}

type InferenceEngine = "chrome" | "firebase";
type InferenceActivity = Record<InferenceEngine, number>;
type ActivityListener = (activity: InferenceActivity) => void;

const activeRequests: InferenceActivity = { chrome: 0, firebase: 0 };
const activityListeners = new Set<ActivityListener>();

export function subscribeInferenceActivity(listener: ActivityListener): () => void {
  activityListeners.add(listener);
  listener({ ...activeRequests });
  return () => { activityListeners.delete(listener); };
}

async function trackInference<T>(engine: InferenceEngine, request: () => Promise<T>): Promise<T> {
  activeRequests[engine]++;
  activityListeners.forEach((listener) => listener({ ...activeRequests }));
  try {
    return await request();
  } finally {
    activeRequests[engine]--;
    activityListeners.forEach((listener) => listener({ ...activeRequests }));
  }
}

let nativeNanoSession: { prompt(text: string): Promise<string> } | null = null;

export function getTriageResponseSchema() {
  return Schema.object({
    properties: {
      patientSummary: Schema.string(),
      severity: Schema.enumString({
        enum: ["RED", "YELLOW", "GREEN"],
      }),
      category: Schema.string(),
      immediateActions: Schema.array({
        items: Schema.string(),
      }),
      needsEvacuation: Schema.boolean(),
      suspectedNeeds: Schema.array({
        items: Schema.string(),
      }),
    },
  });
}

function getGlobalLanguageModel(): any {
  if (typeof window === "undefined") return null;
  return (
    (window as any).LanguageModel ||
    (window as any).ai?.languageModel ||
    (navigator as any).ai?.languageModel
  );
}

export async function checkDeviceModelAvailability(): Promise<void> {
  if (currentDeviceStatus !== "not_initialized") return;
  notifyStatus("checking", 0);

  const model = getGlobalLanguageModel();
  if (!model) {
    notifyStatus("unsupported", 0, "This browser does not expose Chrome's local model.");
    return;
  }

  try {
    const availability = await model.availability?.({ outputLanguage: "en" });
    if (availability === "available" || availability === "readily") {
      notifyStatus("ready", 100);
    } else if (["downloadable", "downloading", "after-download"].includes(availability)) {
      notifyStatus("downloadable", 0, "Enable offline AI to prepare Chrome's local model.");
    } else if (availability === "unavailable" || availability === "no") {
      notifyStatus("unsupported", 0, "Chrome reports that the local model is unavailable.");
    } else {
      notifyStatus("error", 0, "Enable offline AI to check whether the model can start.");
    }
  } catch {
    notifyStatus("error", 0, "Chrome could not check local model availability.");
  }
}

export async function initializeOnDeviceModel(): Promise<boolean> {
  const model = getGlobalLanguageModel();
  if (!model) {
    notifyStatus("unsupported", 0, "This browser does not expose Chrome's local model.");
    return false;
  }

  notifyStatus("checking", 0);
  try {
    nativeNanoSession = await model.create({
      outputLanguage: "en",
      monitor(monitor: EventTarget) {
        monitor.addEventListener("downloadprogress", (event) => {
          const progress = event as ProgressEvent;
          const percent = Math.min(100, Math.round((progress.loaded / (progress.total || 1)) * 100));
          notifyStatus("downloading", percent);
        });
      },
    });
    notifyStatus("ready", 100);
    return true;
  } catch (error) {
    console.warn("[PromptAPI] Could not initialize the local model:", error);
    notifyStatus("error", 0, "Chrome could not start the local model.");
    return false;
  }
}

function getReportedInferenceSource(source: InferenceSource | undefined): InferenceSourceType {
  if (source === InferenceSource.ON_DEVICE) return "on_device";
  if (source === InferenceSource.IN_CLOUD) return "in_cloud";
  return "unknown";
}

function localHeuristicTriage(notes: string): TriageExtraction {
  const lower = notes.toLowerCase();

  const redKeywords = [
    "unconscious",
    "unresponsive",
    "hemorrhage",
    "arterial",
    "amputation",
    "stridor",
    "cyanosis",
    "cardiac",
    "chest pain",
    "shock",
    "anaphylaxis",
    "gcs <",
    "massive",
    "open fracture",
    "severe respiratory",
    "oxygen < 88",
    "pulse > 140",
  ];

  const yellowKeywords = [
    "fracture",
    "laceration",
    "dehydration",
    "3-day fever",
    "burn",
    "abdominal pain",
    "infection",
    "vomiting",
    "lethargic",
    "dislocated",
    "bleeding controlled",
    "moderate",
    "pediatric fever",
    "sneezing",
    "fever",
  ];

  let severity: "RED" | "YELLOW" | "GREEN" = "GREEN";
  if (redKeywords.some((kw) => lower.includes(kw))) {
    severity = "RED";
  } else if (yellowKeywords.some((kw) => lower.includes(kw))) {
    severity = "YELLOW";
  }

  let category = "General Medicine";
  if (lower.includes("trauma") || lower.includes("fracture") || lower.includes("wound") || lower.includes("laceration")) {
    category = "Trauma & Surgical";
  } else if (lower.includes("chest") || lower.includes("cardiac") || lower.includes("heart")) {
    category = "Cardiovascular";
  } else if (lower.includes("breath") || lower.includes("respiratory") || lower.includes("asthma") || lower.includes("lungs")) {
    category = "Respiratory";
  } else if (lower.includes("fever") || lower.includes("sepsis") || lower.includes("malaria") || lower.includes("infection") || lower.includes("vomiting")) {
    category = "Infectious Disease";
  } else if (lower.includes("infant") || lower.includes("pediatric") || lower.includes("child") || lower.includes("baby")) {
    category = "Pediatrics";
  } else if (lower.includes("burn")) {
    category = "Burn / Environmental";
  }

  const immediateActions: string[] = [];
  const suspectedNeeds: string[] = [];

  if (severity === "RED") {
    immediateActions.push("Secure airway & administer high-flow oxygen");
    immediateActions.push("Establish 2x large-bore IV access and start warm crystalloids");
    immediateActions.push("Immediate trauma/surgical consult and prepare transport litter");
    suspectedNeeds.push("Oxygen tank & BVM", "Normal Saline 1000ml", "Trauma Dressing Kit", "IV Cannula 16G/18G");
  } else if (severity === "YELLOW") {
    immediateActions.push("Clean and dress wounds, immobilize suspected injury");
    immediateActions.push("Administer oral/IV analgesics & oral rehydration solution (ORS)");
    immediateActions.push("Monitor vitals every 30 minutes");
    suspectedNeeds.push("ORS packets", "Analgesics (Paracetamol/Ibuprofen)", "Sterile Gauze & Splints", "Antiseptic solution");
  } else {
    immediateActions.push("Wound debridement and standard dressing");
    immediateActions.push("Discharge instructions and self-monitoring advice");
    suspectedNeeds.push("Basic first aid dressing", "Oral rehydration salts");
  }

  return {
    patientSummary: notes.length > 90 ? notes.substring(0, 90) + "..." : notes,
    severity,
    category,
    immediateActions,
    needsEvacuation: severity === "RED",
    suspectedNeeds,
  };
}

export async function triagePatientIntake(
  rawNotes: string,
  modeSetting: InferenceModeSetting,
  photoBase64?: string
): Promise<{ extraction: TriageExtraction; inferenceSource: InferenceSourceType; firebaseFailed?: boolean }> {
  const promptText = `You are an emergency triage doctor in an austere disaster zone.
Analyze the clinical notes (and attached photo if present).
Classify the patient according to emergency triage START/SALT guidelines:
- RED: Immediate / life-threatening. Needs resuscitation or urgent surgical intervention.
- YELLOW: Delayed / urgent. Serious injury/illness but not in immediate airway/circulatory collapse.
- GREEN: Minimal / walking wounded. Minor lacerations, stable vitals.

Extract ONLY valid JSON matching this exact structure:
{
  "patientSummary": "1-sentence clinical synopsis",
  "severity": "RED" | "YELLOW" | "GREEN",
  "category": "Trauma & Surgical" | "Pediatrics" | "Cardiovascular" | "Respiratory" | "Infectious Disease" | "Burn / Environmental" | "General Medicine",
  "immediateActions": ["action 1", "action 2"],
  "needsEvacuation": boolean,
  "suspectedNeeds": ["supply 1", "supply 2"]
}

Clinical Input:
"${rawNotes}"`;

  const offline = !navigator.onLine;

  // 1. Native Chrome LanguageModel (WICG Prompt API) if available
  if (offline || modeSetting !== "PREFER_IN_CLOUD") {
    try {
      const globalLM = getGlobalLanguageModel();
      if (!nativeNanoSession && globalLM) {
        const availability = offline ? await globalLM.availability?.({ outputLanguage: "en" }) : undefined;
        if (!offline || availability === "available" || availability === "readily") {
          nativeNanoSession = await globalLM.create({ outputLanguage: "en" });
        }
      }

      if (nativeNanoSession) {
        console.log("[TriageAI] Running native on-device LanguageModel inference...");
        const session = nativeNanoSession;
        const responseText = await trackInference("chrome", () => session.prompt(promptText));
        const jsonMatch = responseText.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const parsed: TriageExtraction = JSON.parse(jsonMatch[0]);
          notifyStatus("ready", 100);
          return {
            extraction: parsed,
            inferenceSource: "on_device",
          };
        }
      }
    } catch (nanoErr) {
      console.warn("[TriageAI] Native LanguageModel prompt notice, checking cloud fallback:", nanoErr);
    }
  }

  // 2. Official Firebase AI SDK (Zero deprecated APIs, strictly firebase/ai)
  let firebaseFailed = false;
  if (aiService && navigator.onLine && modeSetting !== "ONLY_ON_DEVICE") {
    let mappedMode: InferenceMode = InferenceMode.PREFER_ON_DEVICE;
    if (modeSetting === "PREFER_IN_CLOUD") {
      mappedMode = InferenceMode.PREFER_IN_CLOUD;
    }

    try {
      const model = getGenerativeModel(aiService, {
        mode: mappedMode,
        inCloudParams: {
          model: CLOUD_MODEL,
          generationConfig: {
            responseMimeType: "application/json",
            responseSchema: getTriageResponseSchema(),
          },
        },
      });

      const contentParts: any[] = [promptText];
      if (photoBase64) {
        const cleanBase64 = photoBase64.replace(/^data:image\/[a-z]+;base64,/, "");
        contentParts.push({
          type: "inlineData",
          inlineData: {
            data: cleanBase64,
            mimeType: "image/jpeg",
          },
        });
      }

      console.log("[TriageAI] Calling firebase/ai generateContent...");
      const result = await trackInference("firebase", () => model.generateContent(contentParts));
      const responseText = result.response.text();
      const jsonMatch = responseText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed: TriageExtraction = JSON.parse(jsonMatch[0]);
        const inferenceSource = getReportedInferenceSource(result.response.inferenceSource);
        if (inferenceSource === "on_device") notifyStatus("ready", 100);
        return { extraction: parsed, inferenceSource };
      }
      console.warn("[TriageAI] Firebase AI returned no structured extraction.");
    } catch (firebaseErr) {
      console.warn("[TriageAI] Firebase AI generation failed:", firebaseErr instanceof Error ? firebaseErr.message : firebaseErr);
    }
    firebaseFailed = true;
  }

  // 3. Deterministic Local Emergency Rulebook
  return {
    extraction: localHeuristicTriage(rawNotes),
    inferenceSource: "local_fallback",
    firebaseFailed,
  };
}

export async function generateSituationReport(
  records: TriageRecord[],
  shiftSupervisorName: string,
  cloudAvailable: boolean
): Promise<SituationReport> {
  const redCount = records.filter((r) => r.severity === "RED").length;
  const yellowCount = records.filter((r) => r.severity === "YELLOW").length;
  const greenCount = records.filter((r) => r.severity === "GREEN").length;

  const evacList = records
    .filter((r) => r.needsEvacuation)
    .map((r) => ({
      patientSummary: r.patientSummary,
      category: r.category,
      priorityReason: r.immediateActions.join(", ") || "Immediate evacuation indicated",
    }));

  const recordsContext = records
    .map(
      (r, idx) =>
        `#${idx + 1} [${r.severity}] ${r.category}: ${r.patientSummary} | Needs: ${r.suspectedNeeds.join(
          ", "
        )} | Actions: ${r.immediateActions.join(", ")} | Source: ${r.inferenceSource}`
    )
    .join("\n");

  const prompt = `You are the Lead Medical Operations Director at Basecamp Forward Station.
Synthesize the following ${records.length} field triage logs into a comprehensive Emergency Shift Handoff Brief.

Triage Tally:
- Total Patients: ${records.length}
- RED (Immediate): ${redCount}
- YELLOW (Delayed): ${yellowCount}
- GREEN (Minimal): ${greenCount}

Field Records:
${recordsContext}

Generate a concise, high-impact clinical operations handoff report in Markdown:
1. Executive Situation Overview
2. Priority Medical Evacuation Manifest (ordered by urgency)
3. Critical Resource & Medication Bottlenecks (quantify blood, O2, IV fluids, analgesics)
4. Incoming Shift Tactical Directives (next 6-12 hours)`;

  if (cloudAvailable && aiService && window.navigator.onLine) {
    try {
      const templateId = import.meta.env.VITE_FIREBASE_PROMPT_TEMPLATE_ID;
      let markdown = "";
      let inferenceSource: InferenceSourceType;

      if (templateId) {
        const templateModel = getTemplateGenerativeModel(aiService);
        const result = await trackInference("firebase", () => templateModel.generateContent({
          templateId,
          templateVariables: {
            tally: `${redCount} RED, ${yellowCount} YELLOW, ${greenCount} GREEN`,
            records: recordsContext,
          },
        }));
        markdown = result.response.text();
        inferenceSource = "in_cloud";
      } else {
        const model = getGenerativeModel(aiService, {
          mode: InferenceMode.PREFER_IN_CLOUD,
          inCloudParams: {
            model: CLOUD_MODEL,
          },
        });
        const result = await trackInference("firebase", () => model.generateContent(prompt));
        markdown = result.response.text();
        inferenceSource = getReportedInferenceSource(result.response.inferenceSource);
      }

      if (markdown) {
        return {
          id: "rep_" + Date.now(),
          title: `Basecamp Shift Handoff Brief — ${new Date().toLocaleDateString()} (${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`,
          generatedAt: Date.now(),
          totalPatients: records.length,
          redCount,
          yellowCount,
          greenCount,
          evacuationQueue: evacList,
          criticalBottlenecks: [
            "O-Negative Blood Units & Tranexamic Acid (TXA)",
            "Oxygen Cylinders & Regulators",
            "Pediatric IV Cannulas (22G/24G) & ORS",
            "Wound Cleansing Saline & Sterile Dressing Packs",
          ],
          operationalRecommendations: [
            "Dispatch rotary medevac for high-priority RED trauma cases before nightfall.",
            "Re-route incoming flood surge ambulances to Secondary Field Tent B.",
            "Restock portable diagnostic kits and replenish battery packs for field handhelds.",
          ],
          rawMarkdown: markdown,
          inferenceSource,
        };
      }
    } catch (e) {
      console.warn("[SituationReport] firebase/ai generation error, using fallback brief:", e);
    }
  }

  // Structured Fallback Brief
  const fallbackMarkdown = `# 🏥 Basecamp Medical Operations — Shift Handoff Brief
**Date/Time:** ${new Date().toLocaleString()}  
**Lead Officer:** ${shiftSupervisorName || "Field Medical Commander"}  
**Triage Status:** ${redCount} RED • ${yellowCount} YELLOW • ${greenCount} GREEN (${records.length} Total Patients)

---

### 1. Executive Situation Overview
Current clinical load reflects sustained disaster influx with **${redCount} critically unstable patients (RED)** requiring active airway management, transfusion, or emergent surgical stabilization. **${yellowCount} urgent cases (YELLOW)** are stabilized but require continuous serial vital signs to prevent decompensation.

### 2. Priority Evacuation Manifest (${evacList.length} Flagged)
${evacList.map((e, i) => `${i + 1}. **[HIGH EVAC]** ${e.patientSummary} — *Priority Reason:* ${e.priorityReason}`).join("\n") || "No immediate evacuations pending."}

### 3. Critical Resource & Medication Bottlenecks
- **Oxygen Supply:** High consumption rate in triage tent; reserve cylinder buffer is at 35%.
- **Intravenous Fluids & Blood:** Normal Saline 1L and Ringer's Lactate critically low; emergency restock needed from Basecamp depot.
- **Wound & Burn Dressings:** Sterile gauze and splinting materials depleted following mass casualty wave.

### 4. Directives for Incoming Medical Shift
1. Prioritize immediate rotary medevac for all **RED** category cases before weather deteriorates.
2. Maintain strict infection control and oral rehydration protocols for pediatric diarrheal cases.
3. Initiate battery re-charging and offline cache sync for all field handheld triage tablets.
`;

  return {
    id: "rep_" + Date.now(),
    title: `Basecamp Shift Handoff Brief — ${new Date().toLocaleDateString()}`,
    generatedAt: Date.now(),
    totalPatients: records.length,
    redCount,
    yellowCount,
    greenCount,
    evacuationQueue: evacList,
    criticalBottlenecks: [
      "Oxygen supply buffer < 35%",
      "Crystalloids (Normal Saline & Ringer's) depletion",
      "Surgical trauma dressing packs",
    ],
    operationalRecommendations: [
      "Execute medevac queue for RED patients",
      "Prepare Tent B for pediatric overflow",
      "Sync all field handhelds via local Wi-Fi hub",
    ],
    rawMarkdown: fallbackMarkdown,
    inferenceSource: "local_fallback",
  };
}
