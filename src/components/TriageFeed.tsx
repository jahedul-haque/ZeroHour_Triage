import React from "react";
import {
  Clock,
  CheckCircle2,
  Trash2,
  Ambulance,
  Package,
  Activity,
  Check,
  ChevronDown,
  ClipboardList,
} from "lucide-react";
import type { TriageRecord } from "../types/triage";
import { InferenceSourceBadge } from "./InferenceSourceBadge";
import { DEMO_RESPONDER_NAME, removeTriageRecord, type StorageMode } from "../services/triageStore";

interface TriageFeedProps {
  records: TriageRecord[];
  storageMode: StorageMode;
}

export const TriageFeed: React.FC<TriageFeedProps> = ({ records, storageMode }) => {
  if (records.length === 0) {
    return (
      <section className="rounded-2xl border border-slate-200 bg-slate-50 p-5">
        <h3 className="flex items-center gap-2 text-base font-semibold text-slate-800">
          <ClipboardList aria-hidden="true" className="h-4 w-4 text-slate-600" />
          Triage queue
        </h3>
        <p className="mt-1 text-sm text-slate-600">No records yet.</p>
      </section>
    );
  }

  const getSeverityBadge = (severity: "RED" | "YELLOW" | "GREEN") => {
    switch (severity) {
      case "RED":
        return (
          <span className="px-2.5 py-1 rounded-full text-xs font-black bg-rose-50 text-rose-800 border border-rose-200 flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-rose-500" />
            <span>RED • IMMEDIATE</span>
          </span>
        );
      case "YELLOW":
        return (
          <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-900 border border-amber-200 flex items-center gap-1.5">
            <Clock className="w-3 h-3 text-amber-800" />
            <span>YELLOW • DELAYED</span>
          </span>
        );
      case "GREEN":
        return (
          <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 flex items-center gap-1.5">
            <CheckCircle2 className="w-3 h-3 text-emerald-700" />
            <span>GREEN • MINIMAL</span>
          </span>
        );
    }
  };

  return (
    <div className="space-y-3.5">
      <h3 className="px-1 text-base font-semibold text-slate-800">
        Triage queue <span className="font-normal text-slate-600">({records.length})</span>
      </h3>

      {records.map((record) => (
        <div
          key={record.id}
          className={`relative rounded-2xl p-4 sm:p-5 transition-all border ${
            record.severity === "RED"
              ? "bg-white border-rose-200 shadow-lg shadow-rose-100/80"
              : record.severity === "YELLOW"
              ? "bg-white border-amber-200"
              : "bg-white border-slate-200"
          }`}
        >
          {/* Header Row: Severity + Category + Honest Telemetry Source */}
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
            <div className="flex flex-wrap items-center gap-2">
              {getSeverityBadge(record.severity)}
              <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-300">
                {record.category}
              </span>
              {record.needsEvacuation && (
                <span className="px-2 py-0.5 rounded-md text-[11px] font-black bg-rose-600 text-white flex items-center gap-1">
                  <Ambulance className="w-3 h-3" />
                  <span>MEDEVAC REQUIRED</span>
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {/* Honest AI Source Badge */}
              <InferenceSourceBadge source={record.responderName === DEMO_RESPONDER_NAME ? "demo" : record.inferenceSource} />

              {/* Offline Persistent Cache Sync State */}
              {storageMode === "local" ? (
                <span className="text-xs text-slate-600">
                  {record.anonymousBackupUid ? "Backed up privately" : "Local only"}
                </span>
              ) : record.hasPendingWrites ? (
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-50 text-amber-900 border border-amber-200">
                  ⏳ Pending Sync
                </span>
              ) : (
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-300 flex items-center gap-0.5">
                  <Check className="w-2.5 h-2.5 text-emerald-700" />
                  <span>Synced</span>
                </span>
              )}

              {/* Delete / Dismiss */}
              <button
                onClick={() => removeTriageRecord(storageMode, record.id)}
                className="text-slate-500 hover:text-rose-800 p-1 transition-colors"
                title="Dismiss triage record"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Clinical Patient Summary */}
          <div className="text-sm sm:text-base font-semibold text-slate-900 mb-2 leading-snug">
            {record.patientSummary}
          </div>

          <details className="group border-t border-slate-200 pt-1.5">
            <summary className="flex min-h-9 w-fit cursor-pointer list-none items-center gap-1.5 text-sm text-slate-700 hover:text-blue-800 [&::-webkit-details-marker]:hidden">
              Record details
              <ChevronDown aria-hidden="true" className="h-4 w-4 group-open:rotate-180" />
            </summary>
            {/* Raw Clinical Notes */}
            <div className="text-xs text-slate-600 mb-3 bg-slate-50 p-2.5 rounded-xl border border-slate-200 italic">
              "{record.rawNotes}"
            </div>

            {/* Photo attachment if available */}
            {record.photoUrl && (
              <div className="mb-3">
                <img
                  src={record.photoUrl}
                  alt="Injury Attachment"
                  className="w-24 h-24 object-cover rounded-xl border border-slate-300 cursor-pointer hover:scale-105 transition-transform"
                  onClick={() => window.open(record.photoUrl, "_blank")}
                />
              </div>
            )}

            {/* Tactical Immediate Actions Checklist */}
            {record.immediateActions && record.immediateActions.length > 0 && (
              <div className="mb-3">
                <div className="text-[11px] font-medium text-slate-600 uppercase tracking-wider mb-1.5 flex items-center gap-1">
                  <Activity className="w-3 h-3 text-emerald-700" />
                  <span>Immediate Field Actions:</span>
                </div>
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs text-slate-800">
                  {record.immediateActions.map((action, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-1.5 bg-slate-50 p-1.5 rounded-lg border border-slate-200"
                    >
                      <span className="text-emerald-700 font-bold shrink-0">›</span>
                      <span className="leading-tight">{action}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Suspected Needs / Supplies */}
            {record.suspectedNeeds && record.suspectedNeeds.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-200">
                <span className="text-[11px] font-medium text-slate-600 flex items-center gap-1">
                  <Package className="w-3 h-3 text-amber-800" />
                  <span>Supplies:</span>
                </span>
                {record.suspectedNeeds.map((need, idx) => (
                  <span
                    key={idx}
                    className="text-[11px] px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200"
                  >
                    {need}
                  </span>
                ))}
              </div>
            )}
          </details>

          {/* Timestamp footer */}
          <div className="mt-2 text-[10px] text-slate-500 flex items-center justify-between">
            <span>Logged by: {record.responderName || "Field Unit"}</span>
            <span>{new Date(record.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
          </div>
        </div>
      ))}
    </div>
  );
};
