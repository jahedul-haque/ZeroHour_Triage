import { CircleHelp, ClipboardList, Cloud, Cpu, Shield } from "lucide-react";
import type { InferenceSourceType } from "../types/triage";

const sources = {
  on_device: { label: "Chrome local model", icon: Cpu, tone: "border-blue-200 bg-blue-50 text-blue-800" },
  in_cloud: { label: "Firebase cloud", icon: Cloud, tone: "border-sky-200 bg-sky-50 text-sky-900" },
  local_fallback: { label: "Local rulebook", icon: Shield, tone: "border-slate-300 bg-slate-100 text-slate-700" },
  demo: { label: "Demo case", icon: ClipboardList, tone: "border-slate-300 bg-slate-100 text-slate-700" },
  unknown: { label: "Source unavailable", icon: CircleHelp, tone: "border-slate-300 bg-slate-100 text-slate-700" },
};

export function InferenceSourceBadge({ source }: { source: InferenceSourceType }) {
  const { label, icon: Icon, tone } = sources[source] ?? sources.unknown;
  return (
    <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium ${tone}`}>
      <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
      {label}
    </span>
  );
}
