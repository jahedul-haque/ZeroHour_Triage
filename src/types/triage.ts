export type Severity = "RED" | "YELLOW" | "GREEN";

export type InferenceSourceType = "on_device" | "in_cloud" | "local_fallback" | "demo" | "unknown";

export type InferenceModeSetting = "PREFER_ON_DEVICE" | "ONLY_ON_DEVICE" | "PREFER_IN_CLOUD";

export type DeviceModelStatus =
  | "not_initialized"
  | "checking"
  | "downloadable"
  | "downloading"
  | "ready"
  | "unsupported"
  | "error";

export interface TriageExtraction {
  patientSummary: string;
  severity: Severity;
  category: string;
  immediateActions: string[];
  needsEvacuation: boolean;
  suspectedNeeds: string[];
}

export interface TriageRecord extends TriageExtraction {
  id: string;
  rawNotes: string;
  photoUrl?: string;
  inferenceSource: InferenceSourceType;
  createdAt: number;
  responderName?: string;
  hasPendingWrites?: boolean;
  anonymousBackupUid?: string;
}

export interface SituationReport {
  id: string;
  title: string;
  generatedAt: number;
  totalPatients: number;
  redCount: number;
  yellowCount: number;
  greenCount: number;
  evacuationQueue: Array<{
    patientSummary: string;
    category: string;
    priorityReason: string;
  }>;
  criticalBottlenecks: string[];
  operationalRecommendations: string[];
  rawMarkdown: string;
  inferenceSource: InferenceSourceType;
}

export interface PresetCase {
  label: string;
  icon: string;
  notes: string;
}
