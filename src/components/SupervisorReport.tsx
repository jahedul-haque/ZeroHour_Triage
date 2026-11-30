import React, { useState } from "react";
import {
  Cloud,
  FileCheck,
  Printer,
  Copy,
  AlertTriangle,
  Users,
  CheckCircle2,
  Ambulance,
  Sparkles,
  Database,
  Trash2,
  Loader2,
  Layers,
  ArrowRight,
} from "lucide-react";
import type { SituationReport, TriageRecord } from "../types/triage";
import { InferenceSourceBadge } from "./InferenceSourceBadge";
import { generateSituationReport } from "../services/triageAI";
import {
  seedRealisticDemoCases,
  clearAllTriageRecords,
  type StorageMode,
} from "../services/triageStore";

interface SupervisorReportProps {
  records: TriageRecord[];
  cloudAvailable: boolean;
  storageMode: StorageMode;
}

export const SupervisorReport: React.FC<SupervisorReportProps> = ({
  records,
  cloudAvailable,
  storageMode,
}) => {
  const [report, setReport] = useState<SituationReport | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSeeding, setIsSeeding] = useState(false);
  const [copied, setCopied] = useState(false);
  const [supervisorName, setSupervisorName] = useState("Dr. M. Vance, MD");

  const handleGenerateReport = async () => {
    if (records.length === 0) {
      alert("No patient logs to synthesize. Please intake patients or load demo cases first.");
      return;
    }

    setIsGenerating(true);
    try {
      const generated = await generateSituationReport(records, supervisorName, cloudAvailable);
      setReport(generated);
    } catch (err) {
      console.error("Report generation failed:", err);
      alert("Failed to synthesize report. Please check your connection.");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSeedDemo = async () => {
    setIsSeeding(true);
    try {
      await seedRealisticDemoCases(storageMode);
    } catch (error) {
      console.warn("Could not save demo cases:", error);
      alert("Could not save the demo cases. Check that storage is available.");
    } finally {
      setIsSeeding(false);
    }
  };

  const handleClear = async () => {
    if (window.confirm("Clear all triage records from persistent cache?")) {
      await clearAllTriageRecords(storageMode, records);
      setReport(null);
    }
  };

  const handleCopyMarkdown = () => {
    if (!report) return;
    navigator.clipboard.writeText(report.rawMarkdown);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handlePrint = () => {
    window.print();
  };

  const redCount = records.filter((r) => r.severity === "RED").length;
  const yellowCount = records.filter((r) => r.severity === "YELLOW").length;
  const greenCount = records.filter((r) => r.severity === "GREEN").length;

  return (
    <div className="space-y-6">
      {/* Top Action Header */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="w-2.5 h-2.5 rounded-full bg-blue-600" />
              <h2 className="text-base sm:text-lg font-bold text-blue-950 tracking-tight">
                Basecamp Shift Handoff & Cloud Escalation
              </h2>
            </div>
            <p className="text-xs text-slate-600">
              Summarizes field logs for the next shift.
            </p>
          </div>

          {/* Quick Seeder & Reset Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleSeedDemo}
              disabled={isSeeding}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-blue-100 text-slate-800 border border-slate-300 transition-colors disabled:opacity-50"
              title="Add six synthetic disaster cases"
            >
              <Database className="w-3.5 h-3.5 text-emerald-700" />
              <span>{isSeeding ? "Seeding..." : "Load 6 Demo Cases"}</span>
            </button>

            {records.length > 0 && (
              <button
                onClick={handleClear}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:text-rose-800 hover:bg-rose-50 transition-colors"
                title="Reset cache"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Clear</span>
              </button>
            )}
          </div>
        </div>

        {/* Generate Report Button Section */}
        <div className="mt-5 pt-4 border-t border-slate-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-700">
            <span className="text-slate-600">Shift Officer:</span>
            <input
              type="text"
              value={supervisorName}
              onChange={(e) => setSupervisorName(e.target.value)}
              className="bg-slate-50 border border-slate-300 px-2 py-1 rounded-md text-xs text-slate-900 focus:outline-none focus:border-blue-600 font-medium"
            />
          </div>

          <div className="w-full sm:w-auto">
            <button
              onClick={handleGenerateReport}
              disabled={isGenerating || records.length === 0}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-50 sm:w-auto"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Synthesizing Shift Report...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>Generate situation report</span>
                </>
              )}
            </button>
            {!cloudAvailable && (
              <div className="text-[10px] text-amber-800 text-right mt-1">
                This report will use the local rulebook.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Generated Report Display */}
      {report && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-sm print:bg-white print:text-black print:border-none print:shadow-none">
          {/* Action toolbar for report */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 mb-4 border-b border-slate-200 print:hidden">
            <div className="flex items-center gap-2">
              <InferenceSourceBadge source={report.inferenceSource} />
              <span className="text-xs text-slate-600">
                {new Date(report.generatedAt).toLocaleTimeString()}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={handleCopyMarkdown}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 hover:bg-blue-100 text-slate-800 border border-slate-300 transition-colors"
              >
                {copied ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? "Copied" : "Copy Brief"}</span>
              </button>
              <button
                onClick={handlePrint}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 hover:bg-blue-100 text-slate-800 border border-slate-300 transition-colors"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print</span>
              </button>
            </div>
          </div>

          {/* Printable Report Header */}
          <div className="mb-6">
            <h1 className="text-xl sm:text-2xl font-black text-blue-950 tracking-tight mb-1 print:text-black">
              {report.title}
            </h1>
            <div className="text-xs text-slate-600 print:text-gray-600 flex flex-wrap items-center gap-x-4 gap-y-1">
              <span>Medical Operations: <strong>Forward Basecamp Alpha</strong></span>
              <span>Officer: <strong>{supervisorName}</strong></span>
              <span>Total Synced Patients: <strong>{report.totalPatients}</strong></span>
            </div>
          </div>

          {/* Triage Overview Pill Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-3 mb-6">
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 print:bg-gray-100 print:border-gray-300">
              <div className="text-[11px] font-bold text-rose-800 print:text-red-700 uppercase">Immediate (RED)</div>
              <div className="text-xl font-black text-rose-700 print:text-red-800">{report.redCount}</div>
            </div>
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 print:bg-gray-100 print:border-gray-300">
              <div className="text-[11px] font-bold text-amber-900 print:text-yellow-700 uppercase">Delayed (YELLOW)</div>
              <div className="text-xl font-black text-amber-800 print:text-yellow-800">{report.yellowCount}</div>
            </div>
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 print:bg-gray-100 print:border-gray-300">
              <div className="text-[11px] font-bold text-emerald-800 print:text-green-700 uppercase">Minimal (GREEN)</div>
              <div className="text-xl font-black text-emerald-700 print:text-green-800">{report.greenCount}</div>
            </div>
          </div>

          {/* Priority Evacuation Manifest Table */}
          {report.evacuationQueue && report.evacuationQueue.length > 0 && (
            <div className="mb-6">
              <div className="flex items-center gap-2 text-xs font-bold text-rose-700 uppercase tracking-wider mb-2">
                <Ambulance className="w-4 h-4" />
                <span>Priority Medical Evacuation Manifest ({report.evacuationQueue.length} Flagged)</span>
              </div>
              <div className="overflow-x-auto rounded-xl border border-slate-200 print:border-gray-300">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600 font-semibold uppercase print:bg-gray-100 print:text-black">
                    <tr>
                      <th className="p-2.5">Priority</th>
                      <th className="p-2.5">Patient Summary</th>
                      <th className="p-2.5">Category</th>
                      <th className="p-2.5">Clinical Rationale</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-slate-800 print:divide-gray-300 print:text-black">
                    {report.evacuationQueue.map((item, idx) => (
                      <tr key={idx} className="hover:bg-blue-50">
                        <td className="p-2.5 font-bold text-rose-700 print:text-red-600">
                          EVAC #{idx + 1}
                        </td>
                        <td className="p-2.5 font-medium">{item.patientSummary}</td>
                        <td className="p-2.5">
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-300 print:bg-transparent print:border-none">
                            {item.category}
                          </span>
                        </td>
                        <td className="p-2.5 text-slate-600 print:text-black">{item.priorityReason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Raw Executive Markdown Synthesis */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 print:bg-transparent print:border-none print:p-0">
            <div className="prose prose-xs max-w-none text-slate-700 leading-relaxed print:text-black whitespace-pre-wrap font-sans">
              {report.rawMarkdown}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
