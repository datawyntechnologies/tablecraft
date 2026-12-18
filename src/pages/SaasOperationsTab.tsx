import React, { useCallback, useEffect, useState } from 'react';
import { Activity, Bell, Play, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { SaasNotification } from '../shared/types';
import type { TabKey } from './AdminSaasPage';

const cardCls = 'bg-white rounded-2xl border border-slate-200 shadow-sm';
const btnGhost =
  'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer disabled:opacity-50';
const btnPrimary =
  'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-950 text-white text-xs font-medium cursor-pointer disabled:opacity-50 hover:bg-slate-800';
const inputCls =
  'px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10';

function Badge({ children, tone = 'slate' }: { children: React.ReactNode; tone?: 'slate' | 'green' | 'amber' | 'red' | 'blue' | 'violet' }) {
  const tones: Record<string, string> = {
    slate: 'bg-slate-100 text-slate-600 border-slate-200',
    green: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    amber: 'bg-amber-50 text-amber-800 border-amber-200',
    red: 'bg-red-50 text-red-700 border-red-200',
    blue: 'bg-sky-50 text-sky-700 border-sky-200',
    violet: 'bg-violet-50 text-violet-700 border-violet-200',
  };
  return <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border ${tones[tone]}`}>{children}</span>;
}

const fmtDateTime = (iso?: string) =>
  iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
const fmtDate = (iso?: string) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';

interface JobDoc {
  jobKey: string;
  status: string;
  locked: boolean;
  lockedBy?: string;
  lockedAt?: string;
  attempts: number;
  lastRunAt?: string;
  lastFinishedAt?: string;
  lastError?: string;
  lastResult?: Record<string, unknown>;
  recentRuns: { at: string; status: string; error?: string; stats?: Record<string, unknown> }[];
  createdAt?: string;
  updatedAt?: string;
}

interface OpsSummary {
  jobs: { total: number; byStatus: Record<string, number>; locked: number; failing: number; healthy: number };
  notifications: {
    byStatus: Record<string, number>;
    byChannel: Record<string, number>;
    providerNotConfigured: number;
    queued: number; failed: number; sent: number; skipped: number;
  };
}

const CHANNEL_LABELS: Record<string, string> = { in_app: 'In-app', email: 'Email', whatsapp: 'WhatsApp' };
const STATUS_TONE: Record<string, 'green' | 'amber' | 'red' | 'slate' | 'blue'> = {
  sent: 'green', queued: 'blue', failed: 'red', skipped: 'amber',
  success: 'green', idle: 'slate', running: 'blue',
};

export default function SaasOperationsTab({ apiFetch, onOpenVendor, onNavigate }: {
  apiFetch: ReturnType<typeof useAuth>['apiFetch'];
  onOpenVendor: (vendorId: string) => void;
  onNavigate: (tab: TabKey) => void;
}) {
  const [jobs, setJobs] = useState<JobDoc[]>([]);
  const [summary, setSummary] = useState<OpsSummary | null>(null);
  const [notifications, setNotifications] = useState<SaasNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [running, setRunning] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [filters, setFilters] = useState({ kind: '', channel: '', status: '', vendorId: '' });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ limit: '200' });
      if (filters.kind.trim()) qs.set('kind', filters.kind.trim());
      if (filters.channel) qs.set('channel', filters.channel);
      if (filters.status) qs.set('status', filters.status);
      if (filters.vendorId.trim()) qs.set('vendorId', filters.vendorId.trim());
      const [j, s, n] = await Promise.all([
        apiFetch<{ jobs: JobDoc[] }>('/api/admin/saas/jobs'),
        apiFetch<OpsSummary>('/api/admin/saas/operations/summary'),
        apiFetch<{ notifications: SaasNotification[] }>(`/api/admin/saas/notifications?${qs}`),
      ]);
      setJobs(j.jobs || []);
      setSummary(s);
      setNotifications(n.notifications || []);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [apiFetch, filters]);

  // Debounce filter changes — text inputs would otherwise fetch per keystroke.
  useEffect(() => {
    const t = setTimeout(() => void load(), 350);
    return () => clearTimeout(t);
  }, [load]);

  const runNow = async () => {
    setRunning(true);
    setError(''); setNotice('');
    try {
      const data = await apiFetch<{ result: Record<string, unknown> }>('/api/admin/saas/jobs/run', { method: 'POST' });
      const r = data.result || {};
      if (r.skipped) {
        setNotice('Skipped — another job invocation is already running (Mongo lock respected).');
      } else {
        setNotice('Maintenance run completed. Notifications and expiries processed.');
      }
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRunning(false);
    }
  };

  const js = summary?.jobs;
  const ns = summary?.notifications;

  return (
    <div className="space-y-5">
      {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>}
      {notice && <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-700">{notice}</div>}

      {/* ---- Operational health ---- */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <HealthCard label="Healthy jobs" value={js?.healthy ?? '—'} tone="green" />
        <HealthCard label="Failed jobs" value={js?.failing ?? '—'} tone={js?.failing ? 'red' : 'slate'} />
        <HealthCard label="Running / locked" value={js?.locked ?? '—'} tone={js?.locked ? 'blue' : 'slate'} />
        <HealthCard label="Pending notifications" value={ns?.queued ?? '—'} tone={ns?.queued ? 'amber' : 'slate'} />
        <HealthCard label="Failed notifications" value={ns?.failed ?? '—'} tone={ns?.failed ? 'red' : 'slate'} />
        <HealthCard label="Provider not configured" value={ns?.providerNotConfigured ?? '—'} tone={ns?.providerNotConfigured ? 'amber' : 'slate'} />
      </div>

      {/* ---- Scheduled jobs ---- */}
      <div className={cardCls + ' p-5'}>
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="font-display text-base font-bold text-slate-950 flex items-center gap-2"><Activity className="w-4 h-4 text-slate-500" /> Scheduled jobs</h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Single maintenance job runs hourly (Vercel Cron <code>0 * * * *</code> / local hourly timer). Next run is cron-driven; duration is not tracked.
            </p>
          </div>
          <div className="flex gap-2">
            <button className={btnGhost} onClick={() => void load()} disabled={loading}><RefreshCw className="w-3.5 h-3.5" /> Refresh</button>
            <button className={btnPrimary} onClick={() => void runNow()} disabled={running}>
              <Play className="w-3.5 h-3.5" /> {running ? 'Running…' : 'Run now'}
            </button>
          </div>
        </div>

        {loading && jobs.length === 0 ? (
          <p className="text-sm text-slate-400 py-6 text-center">Loading…</p>
        ) : jobs.length === 0 ? (
          <p className="text-sm text-slate-400 py-6 text-center">No scheduled jobs recorded yet — the hourly maintenance job creates its record on first run.</p>
        ) : (
          <div className="space-y-3">
            {jobs.map((j) => {
              const lastRun = j.recentRuns[0];
              const lastSuccess = [...j.recentRuns].reverse().find((r) => r.status === 'success');
              const lastFailure = [...j.recentRuns].reverse().find((r) => r.status === 'failed');
              const open = expanded === j.jobKey;
              return (
                <div key={j.jobKey} className="rounded-xl border border-slate-100 p-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-sm font-medium text-slate-800 font-mono">{j.jobKey}</span>
                    <Badge tone={STATUS_TONE[j.status] || 'slate'}>{j.status}</Badge>
                    {j.locked && <Badge tone="blue">locked{j.lockedBy ? ` · ${j.lockedBy}` : ''}</Badge>}
                    <span className="text-[11px] text-slate-400">attempts: {j.attempts}</span>
                    <button className={btnGhost + ' ml-auto'} onClick={() => setExpanded(open ? null : j.jobKey)}>
                      {open ? 'Hide history' : 'Run history'}
                    </button>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mt-3 text-[11px] text-slate-500">
                    <div>Last run<br /><span className="text-slate-700">{fmtDateTime(j.lastRunAt)}</span></div>
                    <div>Last success<br /><span className="text-emerald-700">{fmtDateTime(lastSuccess?.at || (j.status === 'success' ? j.lastRunAt : undefined))}</span></div>
                    <div>Last failure<br /><span className={lastFailure ? 'text-red-600' : 'text-slate-700'}>{fmtDateTime(lastFailure?.at)}</span></div>
                    <div>Finished<br /><span className="text-slate-700">{fmtDateTime(j.lastFinishedAt)}</span></div>
                  </div>
                  {j.lastError && <div className="mt-2 text-[11px] text-red-600">Last error: {j.lastError}</div>}
                  {lastRun?.stats && (
                    <div className="mt-2 text-[10px] text-slate-400 font-mono break-all">
                      last result: {JSON.stringify(lastRun.stats)}
                    </div>
                  )}
                  {open && (
                    <div className="mt-3 border-t border-slate-100 pt-2 space-y-1">
                      {(j.recentRuns || []).length === 0 && <p className="text-[11px] text-slate-400">No runs recorded.</p>}
                      {[...(j.recentRuns || [])].reverse().map((r, i) => (
                        <div key={i} className="flex justify-between text-[11px]">
                          <span className="text-slate-500">{fmtDateTime(r.at)}</span>
                          <span className={r.status === 'failed' ? 'text-red-600' : 'text-emerald-600'}>
                            {r.status}{r.error ? ` — ${r.error}` : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ---- Notifications ---- */}
      <div className={cardCls + ' p-5'}>
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="font-display text-base font-bold text-slate-950 flex items-center gap-2"><Bell className="w-4 h-4 text-slate-500" /> SaaS notifications</h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              In-app records are persisted as <b>sent</b> (the record itself is the delivery). Email/WhatsApp are recorded as <b>skipped</b> with
              provider-not-configured reasons — no external provider is integrated, so nothing is marked delivered without confirmation.
              There is no safe retry for skipped records (dedupe keys prevent duplicates); re-queueing happens automatically via the maintenance job.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 mb-3">
          <input className={inputCls + ' w-40'} placeholder="Kind contains…" value={filters.kind}
            onChange={(e) => setFilters({ ...filters, kind: e.target.value })} />
          <select className={inputCls} value={filters.channel} onChange={(e) => setFilters({ ...filters, channel: e.target.value })}>
            <option value="">All channels</option>
            <option value="in_app">In-app</option>
            <option value="email">Email</option>
            <option value="whatsapp">WhatsApp</option>
          </select>
          <select className={inputCls} value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
            <option value="">All statuses</option>
            <option value="queued">Queued</option>
            <option value="sent">Sent</option>
            <option value="failed">Failed</option>
            <option value="skipped">Skipped</option>
          </select>
          <input className={inputCls + ' w-44'} placeholder="Vendor ID…" value={filters.vendorId}
            onChange={(e) => setFilters({ ...filters, vendorId: e.target.value })} />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[10px] uppercase tracking-wide text-slate-400 border-b border-slate-100">
                <th className="py-2 pr-3">Kind</th>
                <th className="py-2 pr-3">Vendor</th>
                <th className="py-2 pr-3">Channel</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">Created</th>
                <th className="py-2 pr-3">Scheduled</th>
                <th className="py-2 pr-3">Sent</th>
                <th className="py-2">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {loading && notifications.length === 0 ? (
                <tr><td colSpan={8} className="py-6 text-center text-slate-400">Loading…</td></tr>
              ) : notifications.length === 0 ? (
                <tr><td colSpan={8} className="py-6 text-center text-slate-400">No notifications match these filters.</td></tr>
              ) : notifications.map((n) => (
                <tr key={n.id}>
                  <td className="py-2 pr-3"><Badge tone="blue">{n.kind.replace(/_/g, ' ')}</Badge></td>
                  <td className="py-2 pr-3">
                    {n.vendorId ? (
                      <button className="text-sky-600 hover:underline" onClick={() => onOpenVendor(n.vendorId!)}>
                        {String(n.payload?.restaurantName || n.vendorId)}
                      </button>
                    ) : <span className="text-slate-400">—</span>}
                  </td>
                  <td className="py-2 pr-3 text-slate-600">{CHANNEL_LABELS[n.channel] || n.channel}</td>
                  <td className="py-2 pr-3"><Badge tone={STATUS_TONE[n.status] || 'slate'}>{n.status}</Badge></td>
                  <td className="py-2 pr-3 text-slate-500 whitespace-nowrap">{fmtDate(n.createdAt)}</td>
                  <td className="py-2 pr-3 text-slate-500 whitespace-nowrap">{fmtDateTime(n.scheduledFor)}</td>
                  <td className="py-2 pr-3 text-slate-500 whitespace-nowrap">{fmtDateTime(n.sentAt)}</td>
                  <td className="py-2 text-slate-400 max-w-64 truncate" title={n.error || n.reason}>
                    {n.error || n.reason || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[10px] text-slate-400 mt-2">
          Showing latest {notifications.length} records. Channel counts:{' '}
          {Object.entries(ns?.byChannel || {}).map(([c, n]) => `${CHANNEL_LABELS[c] || c}: ${n}`).join(' · ') || '—'}
          {' '}· <button className="text-sky-600 hover:underline" onClick={() => onNavigate('history')}>Subscription history</button>
        </p>
      </div>
    </div>
  );
}

function HealthCard({ label, value, tone = 'slate' }: { label: string; value: number | string; tone?: 'slate' | 'green' | 'amber' | 'red' | 'blue' }) {
  const tones: Record<string, string> = {
    slate: 'text-slate-900', green: 'text-emerald-700', amber: 'text-amber-700', red: 'text-red-600', blue: 'text-sky-700',
  };
  return (
    <div className={cardCls + ' p-4'}>
      <div className="text-[11px] text-slate-500 font-medium">{label}</div>
      <div className={`text-2xl font-bold mt-1 ${tones[tone]}`}>{value}</div>
    </div>
  );
}
