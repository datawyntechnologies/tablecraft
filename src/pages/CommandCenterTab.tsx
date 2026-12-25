import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle, ArrowRight, BarChart3, Bell, Clock, FileText, Inbox, Layers,
  Package, RefreshCw, TicketPercent, TrendingUp, UserCheck, Users, X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { TabKey } from './AdminSaasPage';

const cardCls = 'bg-white rounded-2xl border border-slate-200 shadow-sm';
const btnGhost =
  'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer disabled:opacity-50';
const inputCls =
  'px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10';

const inr = (paise?: number | null) =>
  paise === undefined || paise === null ? '—' : `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const num = (n?: number | null) => (n === undefined || n === null ? '—' : n.toLocaleString('en-IN'));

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

const SEVERITY_TONE: Record<string, 'red' | 'amber' | 'blue'> = { critical: 'red', warning: 'amber', info: 'blue' };
const ACTIVITY_TYPES = [
  ['lead', 'Leads'], ['demo', 'Demos'], ['subscription', 'Subscriptions'], ['quotation', 'Quotations'],
  ['payment', 'Payments'], ['coupon', 'Coupons'], ['job', 'Jobs'], ['system', 'System'],
] as const;
const TYPE_ICONS: Record<string, React.ReactNode> = {
  lead: <Inbox className="w-3.5 h-3.5" />, demo: <Clock className="w-3.5 h-3.5" />,
  subscription: <UserCheck className="w-3.5 h-3.5" />, quotation: <FileText className="w-3.5 h-3.5" />,
  payment: <TrendingUp className="w-3.5 h-3.5" />, coupon: <TicketPercent className="w-3.5 h-3.5" />,
  job: <RefreshCw className="w-3.5 h-3.5" />, system: <Bell className="w-3.5 h-3.5" />,
};

interface CommandCenter {
  kpis: {
    customers: { totalVendors: number; activeSubscribedVendors: number; activeDemoVendors: number; manualUnpaidSubscriptions: number };
    pipeline: {
      newLeads: number; followUpLeads: number; convertedLeads: number; totalLeads: number;
      expiringDemos: number; expiringSubscriptions: number; pendingQuotations: number; acceptedQuotations: number;
    };
    operations: { activeCoupons: number; activeUpgradeRecommendations: number; failedScheduledJobs: number; queuedNotifications: number; failedNotifications: number };
    financial: { contractedMrrPaise: number; contractedArrPaise: number; netCollectedPaise: number; projected30DaysPaise: number };
  };
  salesPipeline: { leads: number; demos: number; quotations: number; subscriptions: number; renewals: number };
  alerts: { severity: string; kind: string; count: number; title: string; detail: string; tab: string }[];
  jobHealth: { jobKey: string; status: string; lastRunAt?: string; lastFinishedAt?: string; lastError?: string; recentRuns: { at: string; status: string; error?: string }[] }[];
  limitAlerts: { vendorId: string; vendorName?: string; limitKey: string; used: number; limit: number }[];
}

interface ActivityEvent {
  id: string; type: string; at: string; approximate?: boolean; actorId?: string;
  vendorId?: string; vendorName?: string; label: string; detail?: string; tab: string;
}
interface ActivityFeed { events: ActivityEvent[]; total: number; page: number; pageSize: number }

export default function CommandCenterTab({ apiFetch, onNavigate, onOpenVendor }: {
  apiFetch: ReturnType<typeof useAuth>['apiFetch'];
  onNavigate: (tab: TabKey) => void;
  onOpenVendor: (vendorId: string) => void;
}) {
  const [data, setData] = useState<CommandCenter | null>(null);
  const [feed, setFeed] = useState<ActivityFeed | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedFilters, setFeedFilters] = useState({ type: '', from: '', to: '' });
  const [feedPage, setFeedPage] = useState(1);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [cc, af] = await Promise.all([
        apiFetch<CommandCenter>('/api/admin/saas/command-center'),
        apiFetch<ActivityFeed>(`/api/admin/saas/activity?page=${feedPage}&pageSize=15${feedFilters.type ? `&type=${feedFilters.type}` : ''}${feedFilters.from ? `&from=${feedFilters.from}` : ''}${feedFilters.to ? `&to=${feedFilters.to}` : ''}`),
      ]);
      setData(cc); setFeed(af); setError('');
    } catch (e) { setError((e as Error).message); }
    finally { setLoading(false); }
  }, [apiFetch, feedPage, feedFilters]);

  useEffect(() => { void load(); }, [load]);

  const k = data?.kpis;
  const pipelineStages = data ? [
    { label: 'Leads', value: data.salesPipeline.leads, icon: <Inbox className="w-4 h-4" />, tab: 'enquiries', hint: 'open enquiries' },
    { label: 'Demo', value: data.salesPipeline.demos, icon: <Clock className="w-4 h-4" />, tab: 'demos', hint: 'active demo accounts' },
    { label: 'Quotation', value: data.salesPipeline.quotations, icon: <FileText className="w-4 h-4" />, tab: 'quotations', hint: 'unique customers in open quotes' },
    { label: 'Subscription', value: data.salesPipeline.subscriptions, icon: <UserCheck className="w-4 h-4" />, tab: 'subscriptions', hint: 'active paid-plan vendors' },
    { label: 'Renewal', value: data.salesPipeline.renewals, icon: <RefreshCw className="w-4 h-4" />, tab: 'subscriptions', hint: 'renewals due ≤90d' },
  ] : [];
  const maxPipeline = Math.max(...pipelineStages.map((s) => s.value), 1);

  return (
    <div className="space-y-5">
      {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>}
      {loading && !data ? <div className="p-10 text-center text-slate-400 text-sm">Loading command center…</div> : null}

      {/* ---- KPI groups ---- */}
      {data && k && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
          className="space-y-5"
        >
          <KpiGroup title="Customers" icon={<Users className="w-4 h-4" />}>
            <Kpi label="Total vendors" value={num(k.customers.totalVendors)} />
            <Kpi label="Active subscribed" value={num(k.customers.activeSubscribedVendors)} tone="green" />
            <Kpi label="Active demos" value={num(k.customers.activeDemoVendors)} tone="blue" />
            <Kpi label="Manual / unpaid" value={num(k.customers.manualUnpaidSubscriptions)} tone="amber" />
          </KpiGroup>

          <KpiGroup title="Sales pipeline" icon={<TrendingUp className="w-4 h-4" />}>
            <Kpi label="New leads" value={num(k.pipeline.newLeads)} />
            <Kpi label="Follow-up leads" value={num(k.pipeline.followUpLeads)} />
            <Kpi label="Converted leads" value={num(k.pipeline.convertedLeads)} tone="green" />
            <Kpi label="Expiring demos ≤3d" value={num(k.pipeline.expiringDemos)} tone={k.pipeline.expiringDemos ? 'red' : 'slate'} />
            <Kpi label="Expiring subs ≤7d" value={num(k.pipeline.expiringSubscriptions)} tone={k.pipeline.expiringSubscriptions ? 'red' : 'slate'} />
            <Kpi label="Pending quotations" value={num(k.pipeline.pendingQuotations)} />
            <Kpi label="Accepted quotations" value={num(k.pipeline.acceptedQuotations)} tone="green" />
          </KpiGroup>

          <KpiGroup title="Platform operations" icon={<Layers className="w-4 h-4" />}>
            <Kpi label="Active coupons" value={num(k.operations.activeCoupons)} />
            <Kpi label="Upgrade recommendations" value={num(k.operations.activeUpgradeRecommendations)} />
            <Kpi label="Failed scheduled jobs" value={num(k.operations.failedScheduledJobs)} tone={k.operations.failedScheduledJobs ? 'red' : 'slate'} />
            <Kpi label="Queued notifications" value={num(k.operations.queuedNotifications)} />
            <Kpi label="Failed notifications" value={num(k.operations.failedNotifications)} tone={k.operations.failedNotifications ? 'amber' : 'slate'} />
          </KpiGroup>

          <KpiGroup title="Financial — collected vs contracted vs projected" icon={<BarChart3 className="w-4 h-4" />}>
            <Kpi label="Contracted MRR" value={inr(k.financial.contractedMrrPaise)} sub="contract value" tone="blue" />
            <Kpi label="Contracted ARR" value={inr(k.financial.contractedArrPaise)} sub="MRR × 12" tone="blue" />
            <Kpi label="Net collected" value={inr(k.financial.netCollectedPaise)} sub="verified payments" tone="green" />
            <Kpi label="Projected 30d" value={inr(k.financial.projected30DaysPaise)} sub="expected renewals" tone="amber" />
          </KpiGroup>

          {/* ---- Sales pipeline ---- */}
          <div className={cardCls + ' p-5'}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-base font-bold text-slate-950">Sales pipeline</h3>
              <p className="text-[11px] text-slate-400">Lead → Demo → Quotation → Subscription → Renewal · counts are unique customers per stage</p>
            </div>
            <div className="flex flex-col md:flex-row gap-3">
              {pipelineStages.map((s, i) => (
                <React.Fragment key={s.label}>
                  {i > 0 && <div className="hidden md:flex items-center text-slate-300"><ArrowRight className="w-4 h-4" /></div>}
                  <button
                    onClick={() => onNavigate(s.tab as never)}
                    className="flex-1 text-left rounded-xl border border-slate-200 bg-slate-50/60 hover:bg-slate-50 p-4 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2 text-slate-500 text-xs font-medium">{s.icon}{s.label}</div>
                    <div className="text-2xl font-bold text-slate-900 mt-1">{num(s.value)}</div>
                    <div className="h-1.5 bg-slate-200 rounded-full mt-2 overflow-hidden">
                      <div className="h-full bg-slate-700 rounded-full" style={{ width: `${(s.value / maxPipeline) * 100}%` }} />
                    </div>
                    <div className="text-[10px] text-slate-400 mt-1.5">{s.hint}</div>
                  </button>
                </React.Fragment>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
            {/* ---- Alerts ---- */}
            <div className={cardCls + ' p-5 lg:col-span-2'}>
              <h3 className="font-display text-base font-bold text-slate-950 mb-3 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-500" /> Operational alerts
              </h3>
              {data.alerts.length === 0 ? (
                <p className="text-sm text-slate-400 py-6 text-center">No active alerts — all clear.</p>
              ) : (
                <div className="space-y-2">
                  {data.alerts.map((a) => (
                    <button
                      key={a.kind}
                      onClick={() => onNavigate(a.tab as never)}
                      className="w-full text-left flex items-start gap-3 p-3 rounded-xl border border-slate-100 hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      <Badge tone={SEVERITY_TONE[a.severity] || 'slate'}>{a.severity}</Badge>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium text-slate-800">{a.title} <span className="text-slate-400 font-normal">({a.count})</span></div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{a.detail}</div>
                      </div>
                      <ArrowRight className="w-4 h-4 text-slate-300 shrink-0 mt-1" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* ---- Activity feed ---- */}
            <div className={cardCls + ' p-5 lg:col-span-3'}>
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-display text-base font-bold text-slate-950">Recent activity</h3>
                <button className={btnGhost} onClick={() => void load()}><RefreshCw className="w-3.5 h-3.5" /> Refresh</button>
              </div>
              <div className="flex flex-wrap gap-2 mb-3">
                <select className={inputCls} value={feedFilters.type} onChange={(e) => { setFeedFilters({ ...feedFilters, type: e.target.value }); setFeedPage(1); }}>
                  <option value="">All types</option>
                  {ACTIVITY_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
                <input type="date" className={inputCls} value={feedFilters.from} onChange={(e) => { setFeedFilters({ ...feedFilters, from: e.target.value }); setFeedPage(1); }} />
                <input type="date" className={inputCls} value={feedFilters.to} onChange={(e) => { setFeedFilters({ ...feedFilters, to: e.target.value }); setFeedPage(1); }} />
              </div>
              {!feed || feed.events.length === 0 ? (
                <p className="text-sm text-slate-400 py-8 text-center">No activity in this range.</p>
              ) : (
                <div className="space-y-1 max-h-[480px] overflow-y-auto pr-1">
                  {feed.events.map((ev) => (
                    <div key={ev.id} className="flex items-start gap-3 py-2 border-b border-slate-50 last:border-0">
                      <div className="w-7 h-7 rounded-lg bg-slate-100 text-slate-500 flex items-center justify-center shrink-0 mt-0.5">{TYPE_ICONS[ev.type] || <Bell className="w-3.5 h-3.5" />}</div>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm text-slate-800">
                          <span className="font-medium">{ev.label}</span>
                          {ev.detail && <span className="text-slate-500"> — {ev.detail}</span>}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5 flex flex-wrap gap-x-2">
                          <span>{new Date(ev.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                          {ev.approximate && <span className="text-amber-600">(approx.)</span>}
                          {ev.vendorId && (
                            <button className="text-sky-600 hover:underline" onClick={() => onOpenVendor(ev.vendorId!)}>
                              {ev.vendorName || ev.vendorId}
                            </button>
                          )}
                          {ev.actorId && <span>by {ev.actorId}</span>}
                        </div>
                      </div>
                      <button className="text-[11px] text-slate-400 hover:text-slate-600 shrink-0" onClick={() => onNavigate(ev.tab as never)}>open</button>
                    </div>
                  ))}
                </div>
              )}
              {feed && feed.total > feed.pageSize && (
                <div className="flex items-center justify-between mt-3 text-xs text-slate-500">
                  <span>{feed.total} events — page {feed.page} of {Math.ceil(feed.total / feed.pageSize)}</span>
                  <div className="flex gap-2">
                    <button className={btnGhost} disabled={feedPage <= 1} onClick={() => setFeedPage(feedPage - 1)}>Prev</button>
                    <button className={btnGhost} disabled={feedPage * feed.pageSize >= feed.total} onClick={() => setFeedPage(feedPage + 1)}>Next</button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* ---- Job health ---- */}
          <div className={cardCls + ' p-5'}>
            <h3 className="font-display text-base font-bold text-slate-950 mb-3">Scheduled job health</h3>
            {data.jobHealth.length === 0 ? (
              <p className="text-sm text-slate-400">No scheduled jobs recorded yet.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {data.jobHealth.map((j) => (
                  <div key={j.jobKey} className="rounded-xl border border-slate-100 p-4">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium text-slate-800 font-mono">{j.jobKey}</span>
                      <Badge tone={j.status === 'success' || j.status === 'idle' ? 'green' : j.status === 'failed' ? 'red' : 'amber'}>{j.status}</Badge>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1">
                      last run: {j.lastRunAt ? new Date(j.lastRunAt).toLocaleString('en-IN') : '—'}
                      {j.lastError && <span className="text-red-500"> · {j.lastError}</span>}
                    </div>
                    {(j.recentRuns || []).length > 0 && (
                      <div className="mt-2 space-y-1">
                        {j.recentRuns.slice(0, 3).map((r, i) => (
                          <div key={i} className="text-[10px] text-slate-400 flex justify-between">
                            <span>{new Date(r.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                            <span className={r.status === 'failed' ? 'text-red-500' : 'text-emerald-600'}>{r.status}{r.error ? ` — ${r.error}` : ''}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </motion.div>
      )}
    </div>
  );
}

function KpiGroup({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className={cardCls + ' p-5'}>
      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400 flex items-center gap-1.5 mb-3">{icon}{title}</h3>
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-3">{children}</div>
    </div>
  );
}

function Kpi({ label, value, sub, tone = 'slate' }: { label: string; value: string; sub?: string; tone?: 'slate' | 'green' | 'amber' | 'red' | 'blue' }) {
  const tones: Record<string, string> = {
    slate: 'text-slate-900', green: 'text-emerald-700', amber: 'text-amber-700', red: 'text-red-600', blue: 'text-sky-700',
  };
  return (
    <div className="rounded-xl bg-slate-50/70 border border-slate-100 px-3 py-2.5 transition-colors hover:bg-slate-50">
      <div className="text-[10px] font-medium uppercase tracking-wide text-slate-400 leading-tight">{label}</div>
      <div className={`text-lg font-bold mt-0.5 tabular-nums ${tones[tone]}`}>{value}</div>
      {sub && <div className="text-[10px] text-slate-400">{sub}</div>}
    </div>
  );
}

// =========================================================================
// Vendor 360 slide-over
// =========================================================================
export function Vendor360Drawer({ vendorId, apiFetch, onClose, onNavigate, onOpenQuotation }: {
  vendorId: string;
  apiFetch: ReturnType<typeof useAuth>['apiFetch'];
  onClose: () => void;
  onNavigate: (tab: TabKey) => void;
  onOpenQuotation?: (quotationId: string) => void;
}) {
  const [data, setData] = useState<Record<string, any> | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true); setError('');
    apiFetch<Record<string, any>>(`/api/admin/saas/vendors/${vendorId}/summary`)
      .then(setData)
      .catch((e) => setError((e as Error).message))
      .finally(() => setLoading(false));
  }, [apiFetch, vendorId]);

  const sub = data?.subscription;
  const effStatus = sub?.effectiveStatus || sub?.status;

  return (
    <motion.div
      className="fixed inset-0 z-50 flex justify-end"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      onClick={onClose}
    >
      <div className="absolute inset-0 bg-black/30" />
      <motion.div
        className="relative w-full max-w-xl h-full bg-white shadow-2xl overflow-y-auto"
        initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }}
        transition={{ type: 'tween', duration: 0.28, ease: [0.32, 0.72, 0, 1] }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 bg-white border-b border-slate-100 px-5 py-4 flex items-center justify-between z-10">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-950">{data?.vendor?.restaurantName || vendorId}</h2>
            <p className="text-xs text-slate-400 font-mono">{vendorId} · {data?.vendor?.slug}</p>
          </div>
          <button className={btnGhost} onClick={onClose}><X className="w-4 h-4" /></button>
        </div>

        {loading && <div className="p-10 text-center text-sm text-slate-400">Loading vendor summary…</div>}
        {error && <div className="p-6 text-sm text-red-600">{error}</div>}

        {data && (
          <div className="p-5 space-y-5">
            {/* Vendor + subscription */}
            <section className={cardCls + ' p-4'}>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-2">Account</h3>
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div><span className="text-slate-400">Status</span> <Badge tone={data.vendor.status === 'active' ? 'green' : 'red'}>{data.vendor.status}</Badge></div>
                <div><span className="text-slate-400">Subscription</span> <Badge tone={effStatus === 'active' ? 'green' : effStatus === 'expired' || effStatus === 'cancelled' ? 'red' : 'amber'}>{effStatus || 'none'}</Badge></div>
                {sub && <>
                  <div><span className="text-slate-400">Plan</span> {data.currentPlanName || sub.planName || 'Custom'}</div>
                  <div><span className="text-slate-400">Interval</span> {sub.billingInterval}</div>
                  <div><span className="text-slate-400">Payment</span> {sub.paymentStatus}</div>
                  <div><span className="text-slate-400">Renews/expires</span> {sub.currentPeriodEnd ? new Date(sub.currentPeriodEnd).toLocaleDateString('en-IN') : '—'}</div>
                  {sub.recurringAmountPaise ? <div className="col-span-2"><span className="text-slate-400">Recurring</span> {inr(sub.recurringAmountPaise)} / {sub.billingInterval}</div> : null}
                </>}
                {(data.enquiries?.length ?? 0) > 0 && (
                  <div className="col-span-2">
                    <span className="text-slate-400">Lead</span>{' '}
                    {data.enquiries[0].restaurantName || data.enquiries[0].name}
                    <span className="text-slate-400"> · {data.enquiries[0].status}</span>
                  </div>
                )}
              </div>
              <div className="flex flex-wrap gap-2 mt-3">
                <button className={btnGhost} onClick={() => onNavigate('subscriptions')}>Subscriptions</button>
                <button className={btnGhost} onClick={() => onNavigate('usage')}>Usage</button>
                <button className={btnGhost} onClick={() => onNavigate('suggestions')}>Recommendations</button>
                <button className={btnGhost} onClick={() => onNavigate('quotations')}>Quotations</button>
                <button className={btnGhost} onClick={() => onNavigate('revenue')}>Payments</button>
                <button className={btnGhost} onClick={() => onNavigate('coupons')}>Coupons</button>
                <button className={btnGhost} onClick={() => onNavigate('history')}>History</button>
              </div>
            </section>

            {/* Usage */}
            <section className={cardCls + ' p-4'}>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-2">Usage vs limits</h3>
              {data.entitlements?.limits ? (
                <div className="space-y-1.5">
                  {Object.entries(data.entitlements.limits as Record<string, number | 'unlimited'>).map(([k, lim]) => {
                    const used = Number((data.usage?.summary as Record<string, number>)?.[k] ?? 0);
                    const pct = lim === 'unlimited' ? null : lim > 0 ? Math.min(100, Math.round((used / lim) * 100)) : 0;
                    return (
                      <div key={k} className="flex items-center gap-2 text-xs">
                        <span className="w-28 text-slate-500">{k.replace(/_/g, ' ')}</span>
                        <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                          {pct !== null && <div className={`h-full rounded-full ${pct >= 90 ? 'bg-red-500' : pct >= 80 ? 'bg-amber-500' : 'bg-slate-600'}`} style={{ width: `${pct}%` }} />}
                        </div>
                        <span className="w-20 text-right text-slate-600">{used} / {lim === 'unlimited' ? '∞' : lim}</span>
                      </div>
                    );
                  })}
                </div>
              ) : <p className="text-xs text-slate-400">No entitlement data.</p>}
            </section>

            {/* Recommendations */}
            {(data.recommendations?.length ?? 0) > 0 && (
              <section className={cardCls + ' p-4'}>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-2">Upgrade recommendations</h3>
                <div className="space-y-1.5">
                  {data.recommendations.map((r: any) => (
                    <div key={r.id} className="text-xs text-slate-600 border-b border-slate-50 pb-1.5">
                      <Badge tone="violet">{r.triggerType?.replace(/_/g, ' ')}</Badge>{' '}
                      {r.message || `Suggests ${r.suggestedPlanName || r.suggestedPlanId}`}
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Payments */}
            <section className={cardCls + ' p-4'}>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-2">Recent SaaS payments</h3>
              {(data.payments?.length ?? 0) === 0 ? <p className="text-xs text-slate-400">No payments recorded.</p> : (
                <table className="w-full text-xs">
                  <tbody>
                    {data.payments.map((p: any) => (
                      <tr key={p.id} className="border-b border-slate-50">
                        <td className="py-1.5 text-slate-500">{new Date(p.effectiveDate).toLocaleDateString('en-IN')}</td>
                        <td className="py-1.5 text-right font-medium">{inr(p.amountPaise)}</td>
                        <td className="py-1.5 text-right"><Badge tone={p.status === 'paid' ? 'green' : p.status === 'pending' ? 'amber' : p.status === 'failed' ? 'red' : 'slate'}>{p.status}</Badge></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            {/* Quotations */}
            <section className={cardCls + ' p-4'}>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-2">Quotations</h3>
              {(data.quotations?.length ?? 0) === 0 ? <p className="text-xs text-slate-400">None.</p> : (
                <div className="space-y-1">
                  {data.quotations.slice(0, 8).map((q: any) => (
                    <button
                      key={q.id}
                      className="w-full flex justify-between text-xs border-b border-slate-50 py-1 hover:bg-slate-50 rounded px-1 -mx-1 cursor-pointer text-left"
                      onClick={() => onOpenQuotation ? onOpenQuotation(q.id) : onNavigate('quotations')}
                      title="Open quotation"
                    >
                      <span className="font-mono text-slate-600">{q.quotationNumber}</span>
                      <span className="text-slate-500">{inr(q.finalAmountPaise)}</span>
                      <Badge tone={q.status === 'accepted' || q.status === 'converted' ? 'green' : q.status === 'rejected' || q.status === 'expired' ? 'red' : 'blue'}>{q.status}</Badge>
                    </button>
                  ))}
                </div>
              )}
            </section>

            {/* History */}
            <section className={cardCls + ' p-4'}>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-2">Subscription history</h3>
              {(data.history?.length ?? 0) === 0 ? <p className="text-xs text-slate-400">No history.</p> : (
                <div className="space-y-1 max-h-48 overflow-y-auto">
                  {data.history.map((h: any) => (
                    <div key={h.id} className="flex justify-between text-[11px] border-b border-slate-50 py-1">
                      <span className="text-slate-600">{String(h.action).replace(/_/g, ' ')}{h.notes ? ` — ${h.notes}` : ''}</span>
                      <span className="text-slate-400">{new Date(h.createdAt).toLocaleDateString('en-IN')}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </motion.div>
    </motion.div>
  );
}
