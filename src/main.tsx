import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import "./index.css";
import { registerSW } from "virtual:pwa-register";

// Register offline-first service worker
const updateSW = registerSW({
  onNeedRefresh() {
    if (confirm("New update available for ZeroHour Triage. Reload to update?")) {
      updateSW(true);
    }
  },
  onOfflineReady() {
    console.log("[ZeroHour Triage] App cached and ready for offline operation.");
  },
});

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
