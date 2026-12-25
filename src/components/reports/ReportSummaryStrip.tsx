import { useMemo } from 'react';
import type { ReportSummaryItem } from './reportTypes';

export function ReportSummaryStrip({ items }: { items: ReportSummaryItem[] }) {
  const visible = useMemo(() => items.filter((i) => i.value !== ''), [items]);
  if (visible.length === 0) return null;
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
      {visible.map((item) => (
        <div
          key={item.label}
          className="rounded-xl border border-slate-200/90 bg-slate-50/60 px-3.5 py-3"
        >
          <p className="text-[11px] font-medium text-slate-500 truncate">{item.label}</p>
          <p className="font-mono text-base sm:text-lg font-bold text-slate-950 mt-0.5 tabular-nums truncate">
            {item.value}
          </p>
        </div>
      ))}
    </div>
  );
}
