import { useState, useEffect, useCallback } from "react";
import { FirebaseAccess } from "./components/FirebaseAccess";
import { TopBar } from "./components/TopBar";
import { MetricsBar } from "./components/MetricsBar";
import { LocalQueueSync } from "./components/LocalQueueSync";
import { IntakeForm } from "./components/IntakeForm";
import { TriageFeed } from "./components/TriageFeed";
import { SupervisorReport } from "./components/SupervisorReport";
import { useNetworkStatus } from "./hooks/useNetworkStatus";
import type { InferenceModeSetting, TriageRecord } from "./types/triage";
import { hasLocalTriageRecords, subscribeTriageRecords, subscribeTriageSyncFailures, type StorageMode, type StorageStatus } from "./services/triageStore";
import { app as firebaseApp, getRemoteInferenceMode, isFirebaseConfigured } from "./lib/firebase";

export function App() {
  const isOnline = useNetworkStatus(firebaseApp?.options.projectId);
  const [localWorkspace, setLocalWorkspace] = useState(() => !navigator.onLine || hasLocalTriageRecords());
  const openLocal = useCallback(() => setLocalWorkspace(true), []);

  if (!isFirebaseConfigured || localWorkspace) {
    return (
      <Workspace
        key="local"
        storageMode="local"
        isOnline={isOnline}
        onSignIn={isFirebaseConfigured ? () => setLocalWorkspace(false) : undefined}
      />
    );
  }

  return (
    <FirebaseAccess isOnline={isOnline} onUseLocal={openLocal}>
      {(onSignOut) => (
        <Workspace key="firebase" storageMode="firebase" isOnline={isOnline} onUseLocal={openLocal} onSignOut={onSignOut} />
      )}
    </FirebaseAccess>
  );
}

function Workspace({ storageMode, isOnline, onSignIn, onUseLocal, onSignOut }: {
  storageMode: StorageMode;
  isOnline: boolean;
  onSignIn?: () => void;
  onUseLocal?: () => void;
  onSignOut?: () => void;
}) {
  const [activeTab, setActiveTab] = useState<"intake" | "supervisor">("intake");
  const [records, setRecords] = useState<TriageRecord[]>([]);
  const [storageStatus, setStorageStatus] = useState<StorageStatus>(storageMode === "firebase" ? "connecting" : "local");
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [syncError, setSyncError] = useState(false);
  const [inferenceMode, setInferenceMode] = useState<InferenceModeSetting>("PREFER_ON_DEVICE");
  const cloudAvailable = storageMode === "firebase" && isOnline;
  const effectiveInferenceMode = cloudAvailable ? inferenceMode : "ONLY_ON_DEVICE";

  useEffect(() => {
    let active = true;
    if (storageMode === "firebase") {
      void getRemoteInferenceMode().then((mode) => {
        if (active) setInferenceMode(mode);
      });
    }

    const unsubscribe = subscribeTriageRecords(storageMode, (updatedRecords, pendingCount, status) => {
      setRecords(updatedRecords);
      setPendingSyncCount(pendingCount);
      setStorageStatus(status);
    });
    const unsubscribeFailures = storageMode === "firebase"
      ? subscribeTriageSyncFailures(() => setSyncError(true))
      : undefined;

    return () => {
      active = false;
      unsubscribe();
      unsubscribeFailures?.();
    };
  }, [storageMode]);

  return (
    <div className="min-h-screen bg-white text-slate-900 flex flex-col font-sans">
      {/* Top Status & Controls Bar */}
      <TopBar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        isOnline={isOnline}
        storageStatus={storageStatus}
        pendingSyncCount={pendingSyncCount}
        inferenceMode={effectiveInferenceMode}
        cloudAvailable={cloudAvailable}
        onSignIn={onSignIn}
        onUseLocal={onUseLocal}
        setInferenceMode={setInferenceMode}
        onSignOut={onSignOut}
      />

      {/* Main Content Area */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-8">
        {syncError && (
          <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
            <p>Firebase rejected a queued record. Check your workspace access before retrying.</p>
            <button type="button" onClick={() => setSyncError(false)} className="underline">Dismiss</button>
          </div>
        )}
        {isFirebaseConfigured && <LocalQueueSync isOnline={isOnline} storageMode={storageMode} />}
        {/* Tab 1: Field Responder Intake & Live Feed */}
        {activeTab === "intake" && (
          <div className="mx-auto max-w-3xl space-y-7">
            <IntakeForm inferenceMode={effectiveInferenceMode} storageMode={storageMode} isOnline={isOnline} />
            <TriageFeed records={records} storageMode={storageMode} />
          </div>
        )}

        {/* Tab 2: Basecamp Supervisor & Cloud Escalation */}
        {activeTab === "supervisor" && (
          <div className="space-y-6">
            <MetricsBar records={records} />
            <SupervisorReport records={records} storageMode={storageMode} cloudAvailable={cloudAvailable} />
            <TriageFeed records={records} storageMode={storageMode} />
          </div>
        )}
      </main>

    </div>
  );
}
