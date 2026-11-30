import { useCallback, useEffect, useRef, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth } from "../lib/firebase";
import { getQueuedLocalRecords, subscribeTriageRecords, syncLocalTriageQueue, type StorageMode } from "../services/triageStore";
import type { TriageRecord } from "../types/triage";

export function LocalQueueSync({ isOnline, storageMode }: { isOnline: boolean; storageMode: StorageMode }) {
  const [user, setUser] = useState<User | null>();
  const [records, setRecords] = useState<TriageRecord[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const active = useRef(false);
  const lastAttempt = useRef("");

  useEffect(() => {
    if (auth) return onAuthStateChanged(auth, setUser);
  }, []);
  useEffect(() => subscribeTriageRecords("local", setRecords), []);

  const queued = getQueuedLocalRecords(records, user ?? null);
  const pendingKey = queued.length ? JSON.stringify([user?.uid, queued.map(({ id }) => id)]) : "";
  const usePrivateBackup = !user || user.isAnonymous;

  const sync = useCallback(async () => {
    if (!isOnline || !pendingKey || active.current) return;
    active.current = true;
    lastAttempt.current = pendingKey;
    setSyncing(true);
    setFailed(false);
    setMessage("");

    try {
      const result = await syncLocalTriageQueue();
      if (!result) return;
      if (result.remaining) {
        setFailed(true);
        setMessage(result.errorCode === "permission-denied"
          ? "Firebase denied access. Check the workspace permissions and published Firestore rules. Unsynced records stay on this device."
          : `${result.synced} synced, ${result.remaining} still on this device. Try again when connected.`);
      } else if (result.synced) {
        setMessage(result.isAnonymous
          ? `Firebase backed up ${result.synced} privately. Sign in to sync them to the shared workspace.`
          : `Firebase synced ${result.synced} to the shared workspace.`);
      }
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      setFailed(true);
      setMessage(code === "auth/operation-not-allowed" || code === "auth/admin-restricted-operation"
        ? "Enable Anonymous sign-in in Firebase Authentication to back up records without a login."
        : "Could not sync to Firebase. Your local records are still on this device.");
    } finally {
      active.current = false;
      setSyncing(false);
    }
  }, [isOnline, pendingKey]);

  useEffect(() => {
    if (!isOnline || !pendingKey) {
      lastAttempt.current = "";
    } else if (user !== undefined && lastAttempt.current !== pendingKey && !syncing) {
      void sync();
    }
  }, [isOnline, pendingKey, user, sync, syncing]);

  if (storageMode === "firebase" && !records.length && !message && !syncing) return null;

  return (
    <section aria-label="Local queue sync" className="mx-auto mb-4 max-w-3xl rounded-lg border border-blue-100 bg-blue-50 p-3 text-sm text-blue-900">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-semibold">
            {storageMode === "local" ? "Local workspace" : "Local queue"}
            {queued.length > 0 && ` · ${queued.length} waiting to sync`}
          </p>
          <p className="mt-0.5">
            {!isOnline
              ? "Records sync when you reconnect."
              : usePrivateBackup
                ? "Firebase backs up local records privately. Sign in to share them with your workspace."
                : "Local records sync to your shared Firebase workspace."}
          </p>
        </div>
        {(queued.length > 0 || syncing) && (
          <button
            type="button"
            disabled={!isOnline || syncing || user === undefined}
            onClick={() => void sync()}
            className="min-h-10 rounded-lg bg-blue-700 px-3 font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
          >
            {syncing ? "Syncing…" : "Sync to Firebase"}
          </button>
        )}
      </div>
      {message && <p role={failed ? "alert" : "status"} className="mt-2">{message}</p>}
    </section>
  );
}
