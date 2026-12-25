import { useState } from 'react';
import { Download, FileDown } from 'lucide-react';
import { downloadCsv, downloadPdf, buildPdfDocument, type PdfColumn } from '../../shared/analytics';
import type { ReportColumn, ReportRow } from './reportTypes';

interface Props {
  reportName: string;
  rangeLabel: string;
  restaurantName: string;
  columns: ReportColumn[];
  rows: ReportRow[];
  summary?: { label: string; value: string | number }[];
  canExport: boolean;
  /**
   * When provided, exports fetch ALL filtered matching records from the
   * server instead of only the currently loaded page. Should resolve to the
   * same ReportRow shape as `rows`, or to `{ rows, truncated, total }` when
   * the server capped the result set — a truncated export is always flagged
   * to the user and never presented as complete.
   */
  onLoadAll?: () => Promise<ReportRow[] | { rows: ReportRow[]; truncated?: boolean; total?: number }>;
}

export function ReportExportActions({
  reportName,
  rangeLabel,
  restaurantName,
  columns,
  rows,
  summary,
  canExport,
  onLoadAll,
}: Props) {
  const [busy, setBusy] = useState<'csv' | 'pdf' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!canExport) return null;

  const slug = reportName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const meta = [restaurantName, `${reportName} · ${rangeLabel}`, `Generated ${new Date().toLocaleString('en-IN')}`];

  const loadRows = async (): Promise<{ rows: ReportRow[]; truncated?: boolean; total?: number } | null> => {
    if (!onLoadAll) return { rows };
    try {
      setError(null);
      const res = await onLoadAll();
      if (Array.isArray(res)) return { rows: res };
      return res;
    } catch {
      setError('Export failed — please try again.');
      return null;
    }
  };

  const flagTruncation = (res: { rows: ReportRow[]; truncated?: boolean; total?: number }) => {
    if (res.truncated) {
      const total = typeof res.total === 'number' ? res.total : res.rows.length;
      setNotice(`Export truncated — file contains the first ${res.rows.length.toLocaleString('en-IN')} of ${total.toLocaleString('en-IN')} matching records.`);
    } else {
      setNotice(null);
    }
  };

  const doCsv = async () => {
    setBusy('csv');
    try {
      const res = await loadRows();
      if (!res) return;
      const all = res.rows;
      const headers = columns.map((c) => c.label);
      const data = all.map((r) => columns.map((c) => (c.csv ? c.csv(r) : r[c.key])));
      downloadCsv(`${slug}-${Date.now()}.csv`, headers, data);
      flagTruncation(res);
    } finally {
      setBusy(null);
    }
  };

  const doPdf = async () => {
    setBusy('pdf');
    try {
      const res = await loadRows();
      if (!res) return;
      const all = res.rows;
      const pdfCols: PdfColumn[] = columns.map((c) => ({
        header: c.label,
        width: c.key === 'name' || c.key === 'product' || c.key === 'customer' ? 0.26 : 0.12,
        align: c.align === 'right' ? 'right' : 'left',
      }));
      // normalize widths to sum ~1
      const total = pdfCols.reduce((s, c) => s + c.width, 0);
      for (const c of pdfCols) c.width = c.width / total;
      const data = all.map((r) => columns.map((c) => (c.csv ? c.csv(r) : r[c.key])));
      const bytes = buildPdfDocument({
        title: reportName,
        meta,
        summary: summary?.map((s) => ({ label: s.label, value: String(s.value) })),
        columns: pdfCols,
        rows: data,
      });
      downloadPdf(`${slug}-${Date.now()}.pdf`, bytes);
      flagTruncation(res);
    } finally {
      setBusy(null);
    }
  };

  const btn =
    'inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50';

  return (
    <div className="flex items-center gap-2">
      {error && <span className="text-[11px] text-red-600">{error}</span>}
      {notice && <span className="text-[11px] text-amber-600">{notice}</span>}
      <button type="button" onClick={() => void doCsv()} disabled={busy !== null || rows.length === 0} className={btn}>
        <Download className="w-3.5 h-3.5" />
        {busy === 'csv' ? 'Exporting…' : 'CSV'}
      </button>
      <button type="button" onClick={() => void doPdf()} disabled={busy !== null || rows.length === 0} className={btn}>
        <FileDown className="w-3.5 h-3.5" />
        {busy === 'pdf' ? 'Exporting…' : 'PDF'}
      </button>
    </div>
  );
}
