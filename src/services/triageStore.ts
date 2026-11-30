import {
  collection,
  setDoc,
  query,
  orderBy,
  onSnapshot,
  deleteDoc,
  doc,
  runTransaction,
  type Unsubscribe,
} from "firebase/firestore";
import { signInAnonymously, type User } from "firebase/auth";
import { auth, db } from "../lib/firebase";
import type { TriageRecord, TriageExtraction, InferenceSourceType } from "../types/triage";

const FIRESTORE_COLLECTION = "triage_records";
const ANONYMOUS_WORKSPACES = "fieldsync_anonymous_workspaces";
export const DEMO_RESPONDER_NAME = "Basecamp Rapid Triage Team";
const LOCAL_STORAGE_KEY = "fieldsync_med_offline_records_v1";

export type StorageMode = "local" | "firebase";

export type StorageStatus = "local" | "connecting" | "firebase" | "firebase_cache" | "firebase_error";

type RecordsSubscriber = (records: TriageRecord[], pendingCount: number, status: StorageStatus) => void;

const syncFailureListeners = new Set<() => void>();

export function subscribeTriageSyncFailures(listener: () => void): Unsubscribe {
  syncFailureListeners.add(listener);
  return () => { syncFailureListeners.delete(listener); };
}

// Local workspace has its own browser records.
function loadLocalFallbackRecords(): TriageRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      const records: unknown = JSON.parse(raw);
      if (Array.isArray(records)) return records;
    }
  } catch (e) {
    console.warn("[TriageStore] Failed to parse local records:", e);
  }
  return [];
}

function saveLocalFallbackRecords(records: TriageRecord[]) {
  localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(records));
}

export function hasLocalTriageRecords() {
  return loadLocalFallbackRecords().length > 0;
}

export function getQueuedLocalRecords(records: TriageRecord[], user: User | null) {
  return records.filter((record) => !user?.isAnonymous || record.anonymousBackupUid !== user.uid);
}

export async function syncLocalTriageQueue() {
  if (!auth || !db || !navigator.onLine) throw new Error("Firebase is unavailable.");

  const firebaseAuth = auth;
  const firestore = db;
  await firebaseAuth.authStateReady();
  const localRecords = loadLocalFallbackRecords();
  if (!localRecords.length) return null;

  const user = firebaseAuth.currentUser ?? (await signInAnonymously(firebaseAuth)).user;
  const queued = getQueuedLocalRecords(localRecords, user);
  const workspace = user.isAnonymous
    ? collection(firestore, ANONYMOUS_WORKSPACES, user.uid, FIRESTORE_COLLECTION)
    : collection(firestore, FIRESTORE_COLLECTION);
  let synced = 0;
  let errorCode = "";

  for (const record of queued) {
    if (!navigator.onLine || firebaseAuth.currentUser?.uid !== user.uid) break;

    const { id, hasPendingWrites, anonymousBackupUid, ...fields } = record;
    const data = { ...fields, syncedByUid: user.uid };
    const reference = doc(workspace, `queued_${id}`);
    try {
      await runTransaction(firestore, async (transaction) => {
        const existing = await transaction.get(reference);
        if (firebaseAuth.currentUser?.uid !== user.uid) throw new Error("Firebase account changed.");
        if (!existing.exists()) {
          transaction.set(reference, data);
        } else if (!Object.entries(fields).every(([key, value]) =>
          JSON.stringify(existing.get(key)) === JSON.stringify(value)
        )) {
          throw new Error("A different record already uses this ID.");
        }
      });

      const current = loadLocalFallbackRecords();
      saveLocalFallbackRecords(user.isAnonymous
        ? current.map((item) => item.id === id ? { ...item, anonymousBackupUid: user.uid } : item)
        : current.filter((item) => item.id !== id));
      synced++;
      window.dispatchEvent(new Event("storage"));
    } catch (error) {
      const code = (error as { code?: string } | null)?.code ?? "";
      errorCode ||= code;
      if (code === "permission-denied" || code === "unavailable" || code === "unauthenticated") break;
    }
  }

  return { synced, remaining: queued.length - synced, isAnonymous: user.isAnonymous, errorCode };
}

/**
 * Subscribe to triage records with real-time updates and metadata tracking.
 * Uses { includeMetadataChanges: true } to honestly detect hasPendingWrites.
 */
export function subscribeTriageRecords(mode: StorageMode, callback: RecordsSubscriber): Unsubscribe {
  const firestore = mode === "firebase" ? db : null;
  let status: StorageStatus = mode === "local" ? "local" : firestore ? "connecting" : "firebase_error";
  let remoteRecords: TriageRecord[] = [];
  let pendingWrites = 0;
  let unsubscribe: Unsubscribe | undefined;
  let disposed = false;

  const publish = () => {
    const records = status === "local" ? loadLocalFallbackRecords() : [...remoteRecords];
    const weight = { RED: 3, YELLOW: 2, GREEN: 1 };
    records.sort((a, b) => weight[b.severity] - weight[a.severity] || b.createdAt - a.createdAt);
    callback(records, pendingWrites, status);
  };

  const handleFirestoreError = (error: unknown) => {
    if (disposed) return;
    console.warn("[Firestore] Listener unavailable:", error);
    status = "firebase_error";
    remoteRecords = [];
    pendingWrites = 0;
    publish();
  };

  if (mode === "local") window.addEventListener("storage", publish);
  publish();

  if (firestore) {
    try {
      const recordsQuery = query(collection(firestore, FIRESTORE_COLLECTION), orderBy("createdAt", "desc"));
      unsubscribe = onSnapshot(recordsQuery, { includeMetadataChanges: true }, (snapshot) => {
        if (disposed) return;
        pendingWrites = 0;
        remoteRecords = snapshot.docs.map((record) => {
          const hasPendingWrites = record.metadata.hasPendingWrites;
          if (hasPendingWrites) pendingWrites++;
          return {
            ...record.data() as Omit<TriageRecord, "id" | "hasPendingWrites">,
            id: record.id,
            hasPendingWrites,
          };
        });
        status = snapshot.metadata.fromCache ? "firebase_cache" : "firebase";
        publish();
      }, handleFirestoreError);
    } catch (error) {
      handleFirestoreError(error);
    }
  }

  return () => {
    disposed = true;
    unsubscribe?.();
    window.removeEventListener("storage", publish);
  };
}

/**
 * Save new structured triage record to Firestore
 * In offline mode, Firestore persistentLocalCache queues this write automatically.
 */
export async function saveTriageRecord(
  mode: StorageMode,
  extraction: TriageExtraction,
  rawNotes: string,
  inferenceSource: InferenceSourceType,
  photoUrl?: string,
  responderName = "Field Responder 1"
): Promise<string> {
  const newRecordData = {
    ...extraction,
    rawNotes,
    inferenceSource,
    photoUrl: photoUrl || "",
    createdAt: Date.now(),
    responderName,
  };

  if (mode === "firebase") {
    if (!db) throw new Error("Firebase storage is unavailable.");
    const reference = doc(collection(db, FIRESTORE_COLLECTION));

    return new Promise<string>((resolve, reject) => {
      let locallySaved = false;
      const unsubscribe = onSnapshot(reference, { includeMetadataChanges: true }, (snapshot) => {
        if (!snapshot.exists()) return;
        locallySaved = snapshot.metadata.hasPendingWrites;
        unsubscribe();
        resolve(reference.id);
      }, reject);

      const handleWriteError = (error: unknown) => {
        unsubscribe();
        if (locallySaved) {
          console.warn("[Firestore] Rejected queued triage record:", error);
          syncFailureListeners.forEach((listener) => listener());
        } else {
          reject(error);
        }
      };

      // The local snapshot can arrive long before the server acknowledges the write.
      try {
        void setDoc(reference, newRecordData).then(() => {
          unsubscribe();
          resolve(reference.id);
        }, handleWriteError);
      } catch (error) {
        handleWriteError(error);
      }
    });
  }

  // Standalone local storage write
  const existing = loadLocalFallbackRecords();
  const id = "local_" + Date.now() + "_" + Math.random().toString(36).substring(2, 7);
  const createdRecord: TriageRecord = {
    ...newRecordData,
    id,
    hasPendingWrites: false,
  };
  existing.unshift(createdRecord);
  saveLocalFallbackRecords(existing);
  // Dispatch local storage event for reactive UI updates
  window.dispatchEvent(new Event("storage"));
  return id;
}

/**
 * Delete a triage record
 */
export async function removeTriageRecord(mode: StorageMode, id: string): Promise<void> {
  if (mode === "firebase") {
    if (!db) return;
    try {
      await deleteDoc(doc(db, FIRESTORE_COLLECTION, id));
      return;
    } catch (err) {
      console.warn("[Firestore] DeleteDoc error:", err);
      return;
    }
  }

  const existing = loadLocalFallbackRecords().filter((r) => r.id !== id);
  saveLocalFallbackRecords(existing);
  window.dispatchEvent(new Event("storage"));
}

/**
 * Clear all triage records
 */
export async function clearAllTriageRecords(mode: StorageMode, records: TriageRecord[]): Promise<void> {
  if (mode === "firebase") {
    if (!db) return;
    for (const r of records) {
      if (!r.id.startsWith("local_")) {
        try {
          await deleteDoc(doc(db, FIRESTORE_COLLECTION, r.id));
        } catch (e) {
          console.warn("[Firestore] Clear record error:", e);
        }
      }
    }
    return;
  }
  saveLocalFallbackRecords([]);
  window.dispatchEvent(new Event("storage"));
}

/**
 * Realistic Disaster Demo Cases Seeder
 * Instantly provides 6 rich, varied triage scenarios for hackathon judges
 */
export async function seedRealisticDemoCases(mode: StorageMode): Promise<void> {
  const demoCases: Array<{
    extraction: TriageExtraction;
    rawNotes: string;
  }> = [
    {
      extraction: {
        patientSummary: "34yo male, flood rescue, open right tib-fib fracture with active hemorrhage",
        severity: "RED",
        category: "Trauma & Surgical",
        immediateActions: [
          "Apply combat application tourniquet (CAT) proximal to wound",
          "Pressure dressing & rigid splint immobilization",
          "IV Access 16G + 1000ml Ringer's Lactate infusion",
          "Stat orthopedic surgical medevac",
        ],
        needsEvacuation: true,
        suspectedNeeds: ["CAT Tourniquet", "Ringer's Lactate 1000ml", "IV Cannula 16G", "Tetanus Toxoid"],
      },
      rawNotes: "Patient pulled from collapsed flood wall. Compound right leg fracture with bone protruding. Significant pulsating bleeding controlled with direct pressure for now. Pale, clammy, BP 85/55, HR 128. Needs immediate air evacuation.",
    },
    {
      extraction: {
        patientSummary: "14mo infant, severe dehydration secondary to 4-day choleraic diarrhea",
        severity: "RED",
        category: "Pediatrics",
        immediateActions: [
          "Immediate intraosseous (IO) or pediatric IV line attempt",
          "Administer 20ml/kg bolus of normal saline over 15 minutes",
          "Continuous thermal stabilization and hypoglycemia fingerstick",
        ],
        needsEvacuation: true,
        suspectedNeeds: ["Pediatric IO Needle", "Normal Saline 500ml", "Dextrose 10%", "Pediatric ORS"],
      },
      rawNotes: "Infant unconscious, sunked fontanelle, skin turgor > 3 seconds, dry mucous membranes, pulse weak and thready at 165 bpm. Watery diarrhea for 4 days in flood evacuation shelter.",
    },
    {
      extraction: {
        patientSummary: "58yo female, crush syndrome to lower extremities following roof collapse",
        severity: "RED",
        category: "Trauma & Surgical",
        immediateActions: [
          "Aggressive IV hydration with Sodium Bicarbonate",
          "Continuous ECG monitoring for hyperkalemia peak T waves",
          "Strict urine output monitoring via Foley catheter",
        ],
        needsEvacuation: true,
        suspectedNeeds: ["Sodium Bicarbonate IV", "Normal Saline 3000ml", "Foley Catheter Kit", "Calcium Gluconate"],
      },
      rawNotes: "Trapped under concrete beam for 5 hours. Bilateral lower limb swelling and severe bruising, no pulse in right dorsalis pedis. Dark tea-colored urine noted. High risk of acute kidney injury and hyperkalemia.",
    },
    {
      extraction: {
        patientSummary: "26yo male, deep 12cm forearm laceration from corrugated metal roofing",
        severity: "YELLOW",
        category: "Trauma & Surgical",
        immediateActions: [
          "Wound irrigation with 500ml sterile saline",
          "Local anesthesia (Lidocaine 1%) and layered closure/suturing",
          "Administer Tetanus booster and prophylactic oral antibiotics",
        ],
        needsEvacuation: false,
        suspectedNeeds: ["Lidocaine 1%", "Suture Kit 3-0/4-0 Ethilon", "Sterile Gauze", "Amoxicillin-Clavulanate"],
      },
      rawNotes: "Cut by flying debris during hurricane wind gusts. Deep laceration to left forearm, muscular fascia visible but no tendon severance. Capillary refill intact, motor function normal. Vitals stable.",
    },
    {
      extraction: {
        patientSummary: "42yo female, 2nd-degree thermal burns covering 15% TBSA (chest and upper arms)",
        severity: "YELLOW",
        category: "Burn / Environmental",
        immediateActions: [
          "Calculate Parkland formula for fluid resuscitation",
          "Apply silver sulfadiazine / hydrogel burn dressings",
          "Administer IV morphine or multimodal analgesia",
        ],
        needsEvacuation: false,
        suspectedNeeds: ["Hydrogel Burn Dressings", "Silver Sulfadiazine Cream", "Ringer's Lactate 2000ml", "IV Analgesia"],
      },
      rawNotes: "Propane burner explosion in disaster shelter. Partial thickness blistering burns to anterior chest wall and bilateral upper arms. Patient in severe pain (8/10), vitals: BP 130/80, HR 96, SpO2 98%.",
    },
    {
      extraction: {
        patientSummary: "9yo boy, mild abrasions and contusions to knees and elbows",
        severity: "GREEN",
        category: "Pediatrics",
        immediateActions: [
          "Clean wounds with antiseptic chlorhexidine solution",
          "Apply non-adherent sterile dressing",
          "Provide oral rehydration and reassure guardian",
        ],
        needsEvacuation: false,
        suspectedNeeds: ["Chlorhexidine wash", "Adhesive bandages", "Pediatric paracetamol syrup"],
      },
      rawNotes: "Tripped on loose rubble while evacuating building. Superficial abrasions to both knees and left elbow. Walking without limp, alert, active, vitals completely normal.",
    },
  ];

  for (const item of demoCases) {
    await saveTriageRecord(
      mode,
      item.extraction,
      item.rawNotes,
      "demo",
      undefined,
      DEMO_RESPONDER_NAME
    );
  }
}
