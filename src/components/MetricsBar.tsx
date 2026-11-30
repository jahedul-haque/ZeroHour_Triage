import type { TriageRecord } from "../types/triage";

interface MetricsBarProps {
  records: TriageRecord[];
}

export function MetricsBar({ records }: MetricsBarProps) {
  const counts = { RED: 0, YELLOW: 0, GREEN: 0 };
  for (const record of records) {
    counts[record.severity]++;
  }

  const metrics = [
    { label: "Total records", value: records.length, tone: "text-blue-950" },
    { label: "Immediate", value: counts.RED, tone: "text-rose-800" },
    { label: "Delayed", value: counts.YELLOW, tone: "text-amber-900" },
    { label: "Minimal", value: counts.GREEN, tone: "text-emerald-800" },
  ];

  return (
    <dl aria-label="Incident totals" className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
      {metrics.map(({ label, value, tone }) => (
        <div key={label} className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <dt className="text-sm text-slate-700">{label}</dt>
          <dd className={`mt-1 text-2xl font-semibold tabular-nums ${tone}`}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
