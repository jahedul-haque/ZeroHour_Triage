import { useEffect, useState } from "react";

const INTERNET_CHECK_URL = "https://www.gstatic.com/generate_204";
const CHECK_INTERVAL_MS = 5_000;
const CHECK_TIMEOUT_MS = 4_000;

export function useNetworkStatus(firebaseProjectId?: string) {
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);

  useEffect(() => {
    let pending: AbortController | null = null;
    // Check Firebase without sending credentials or reading a triage document.
    const firestoreUrl = firebaseProjectId
      ? `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/(default)`
      : undefined;

    async function checkConnection() {
      if (!navigator.onLine) {
        pending?.abort();
        pending = null;
        setIsOnline(false);
        return;
      }
      if (pending) return;

      // A live network adapter can report online even when internet access is down.
      const request = new AbortController();
      pending = request;
      const timeout = window.setTimeout(() => request.abort(), CHECK_TIMEOUT_MS);
      try {
        const response = await fetch(firestoreUrl ?? INTERNET_CHECK_URL, {
          mode: firestoreUrl ? "cors" : "no-cors",
          cache: "no-store",
          credentials: "omit",
          referrerPolicy: "no-referrer",
          signal: request.signal,
        });
        // Firebase requires credentials for database metadata. That reply still confirms reachability.
        const reachable = !firestoreUrl || response.ok || response.status === 401 || response.status === 403;
        if (pending === request) setIsOnline(navigator.onLine && reachable);
      } catch {
        if (pending === request) setIsOnline(false);
      } finally {
        window.clearTimeout(timeout);
        if (pending === request) pending = null;
      }
    }

    function checkWhenVisible() {
      if (document.visibilityState === "visible") void checkConnection();
    }

    void checkConnection();
    const timer = window.setInterval(checkWhenVisible, CHECK_INTERVAL_MS);
    window.addEventListener("online", checkConnection);
    window.addEventListener("offline", checkConnection);
    document.addEventListener("visibilitychange", checkWhenVisible);

    return () => {
      const request = pending;
      pending = null;
      request?.abort();
      window.clearInterval(timer);
      window.removeEventListener("online", checkConnection);
      window.removeEventListener("offline", checkConnection);
      document.removeEventListener("visibilitychange", checkWhenVisible);
    };
  }, [firebaseProjectId]);

  return isOnline;
}
