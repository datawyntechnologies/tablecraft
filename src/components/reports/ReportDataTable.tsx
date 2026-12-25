import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, FileSpreadsheet } from 'lucide-react';
import type { ReportColumn, ReportRow } from './reportTypes';

interface ServerTableState {
  /** Total matching rows on the server (not just the current page). */
  total: number;
  /** 0-based page index. */
  page: number;
  pageSize: number;
  onPage: (page: number) => void;
  sortKey: string | null;
  sortDir: SortDir;
  /** Column key clicked — parent maps it to an API sort field. */
  onSort: (key: string) => void;
  loading?: boolean;
}

interface Props {
  columns: ReportColumn[];
  rows: ReportRow[];
  title: string;
  pageSize?: number;
  /** When provided, sorting/pagination are server-driven: `rows` is only the
   *  current page and `total` is the full filtered count. */
  server?: ServerTableState;
}

type SortDir = 'asc' | 'desc';

export function ReportDataTable({ columns, rows, title, pageSize = 10, server }: Props) {
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [page, setPage] = useState(0);

  const sorted = useMemo(() => {
    if (server) return rows;
    if (!sortKey) return rows;
    const col = columns.find((c) => c.key === sortKey);
    if (!col) return rows;
    const accessor = col.sortValue || ((r: ReportRow) => r[sortKey]);
    const mul = sortDir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      const va = accessor(a);
      const vb = accessor(b);
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * mul;
      return String(va ?? '').localeCompare(String(vb ?? ''), 'en-IN') * mul;
    });
  }, [rows, sortKey, sortDir, columns, server]);

  const effectiveTotal = server ? server.total : sorted.length;
  const effectivePageSize = server ? server.pageSize : pageSize;
  const pageCount = Math.max(1, Math.ceil(effectiveTotal / effectivePageSize));
  const safePage = server ? Math.min(server.page, pageCount - 1) : Math.min(page, pageCount - 1);
  const pageRows = server ? sorted : sorted.slice(safePage * pageSize, safePage * pageSize + pageSize);

  const activeSortKey = server ? server.sortKey : sortKey;
  const activeSortDir = server ? server.sortDir : sortDir;

  const toggleSort = (key: string) => {
    if (server) {
      server.onSort(key);
      return;
    }
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
    setPage(0);
  };

  const goPage = (p: number) => {
    if (server) server.onPage(p);
    else setPage(p);
  };

  if (rows.length === 0 && !(server && server.total > 0)) {
    return (
      <div className="bg-white border border-slate-200/90 rounded-2xl px-5 py-14 text-center">
        <FileSpreadsheet className="w-8 h-8 text-slate-300 mx-auto" />
        <p className="text-sm font-medium text-slate-600 mt-3">No data for the selected filters</p>
        <p className="text-xs text-slate-400 mt-1">Try widening the date range or clearing filters.</p>
      </div>
    );
  }

  return (
    <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden">
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm min-w-[640px]">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] uppercase tracking-wide text-slate-500">
              {columns.map((c) => (
                <th
                  key={c.key}
                  className={`py-2.5 px-4 font-semibold whitespace-nowrap ${
                    c.align === 'right' ? 'text-right' : 'text-left'
                  } ${c.sortable ? 'cursor-pointer select-none hover:text-slate-900' : ''}`}
                  onClick={c.sortable ? () => toggleSort(c.key) : undefined}
                >
                  <span className="inline-flex items-center gap-1">
                    {c.label}
                    {c.sortable &&
                      (activeSortKey === c.key ? (
                        activeSortDir === 'asc' ? (
                          <ArrowUp className="w-3 h-3" />
                        ) : (
                          <ArrowDown className="w-3 h-3" />
                        )
                      ) : (
                        <ArrowUpDown className="w-3 h-3 opacity-40" />
                      ))}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className={`divide-y divide-slate-100 ${server?.loading ? 'opacity-50' : ''}`}>
            {pageRows.map((row, i) => (
              <tr key={i} className="hover:bg-slate-50/60 transition-colors">
                {columns.map((c) => (
                  <td
                    key={c.key}
                    className={`py-3 px-4 text-xs ${
                      c.align === 'right' ? 'text-right font-mono tabular-nums' : 'text-slate-700'
                    }`}
                  >
                    {c.render ? c.render(row) : String(row[c.key] ?? '—')}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile: compact cards */}
      <div className="md:hidden divide-y divide-slate-100">
        {pageRows.map((row, i) => (
          <div key={i} className="px-4 py-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                {columns.slice(0, 2).map((c) => (
                  <div key={c.key} className="text-xs">
                    {c.render ? (
                      c.render(row)
                    ) : (
                      <span className={c.align === 'right' ? 'font-mono tabular-nums' : 'font-medium text-slate-900'}>
                        {String(row[c.key] ?? '—')}
                      </span>
                    )}
                  </div>
                ))}
              </div>
              {columns.length > 2 && (
                <span className="font-mono text-sm font-bold text-slate-950 tabular-nums shrink-0">
                  {String(row[columns[columns.length - 1].key] ?? '')}
                </span>
              )}
            </div>
            <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
              {columns.slice(2, -1).map((c) => (
                <span key={c.key}>
                  {c.label}: {String(row[c.key] ?? '—')}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Pagination */}
      <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 text-xs text-slate-500">
        <span className="font-mono tabular-nums">
          {effectiveTotal === 0
            ? '0 rows'
            : server
              ? `${safePage * effectivePageSize + 1}–${Math.min(effectiveTotal, (safePage + 1) * effectivePageSize)} of ${effectiveTotal}`
              : `${safePage * pageSize + 1}–${Math.min(sorted.length, (safePage + 1) * pageSize)} of ${sorted.length}`}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={safePage === 0 || server?.loading}
            onClick={() => goPage(safePage - 1)}
            className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 hover:bg-slate-50 cursor-pointer"
            aria-label="Previous page"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="px-2 font-mono tabular-nums">
            {safePage + 1}/{pageCount}
          </span>
          <button
            type="button"
            disabled={safePage >= pageCount - 1 || server?.loading}
            onClick={() => goPage(safePage + 1)}
            className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 hover:bg-slate-50 cursor-pointer"
            aria-label="Next page"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

    </div>
  );
}
