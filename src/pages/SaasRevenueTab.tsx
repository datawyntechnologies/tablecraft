import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { Plus, RefreshCw, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Modal } from '../components/Modal';
import { useToast } from '../components/Toast';
import type { BillingInterval } from '../shared/types';

const inputCls =
  'w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400';
const labelCls = 'block text-xs font-medium text-slate-600 mb-1';
const btnPrimary =
  'inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-950 hover:bg-slate-800 text-white text-sm font-medium cursor-pointer disabled:opacity-50';
const btnGhost =
  'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer disabled:opacity-50';
const cardCls = 'bg-white rounded-2xl border border-slate-200 shadow-sm';

const inr = (paise?: number | null) =>
  paise === undefined || paise === null ? '—' : `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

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

const METHOD_LABELS: Record<string, string> = {
  cash: 'Cash', upi: 'UPI', bank_transfer: 'Bank transfer', card: 'Card', other: 'Other',
};
const INTERVAL_LABELS: Record<string, string> = {
  monthly: 'Monthly', quarterly: 'Quarterly', half_yearly: 'Half-yearly', annual: 'Annual', one_time: 'One-time',
};
const STATUS_TONES: Record<string, 'green' | 'amber' | 'red' | 'slate' | 'blue' | 'violet'> = {
  paid: 'green', pending: 'amber', failed: 'red', refunded: 'violet', voided: 'slate',
};

interface Overview {
  collected: {
    totalCollectedPaise: number; currentMonthPaise: number; previousMonthPaise: number;
    todayPaise: number; refundsPaise: number; refundsThisMonthPaise: number;
    netCollectedPaise: number; paidCount: number; refundedCount: number;
  };
  mrr: {
    totalMrrPaise: number; arrPaise: number;
    activePaidSubscriptions: number; activeManualSubscriptions: number; contributingCount: number;
  };
  projected30DaysPaise: number;
}

interface TrendPoint { month: string; collectedPaise: number; mrrPaise: number }
interface MrrData {
  totalMrrPaise: number; arrPaise: number;
  activePaidSubscriptions: number; activeManualSubscriptions: number; contributingCount: number;
  byPlan: { planId: string; name: string; mrrPaise: number; count: number }[];
  byInterval: { interval: string; mrrPaise: number; count: number; amountPaise: number }[];
  subscriptions: {
    subscriptionId: string; vendorId: string; vendorName: string; planId?: string; planName: string;
    billingInterval: string; recurringAmountPaise: number; mrrPaise: number;
    paymentStatus: string; couponCode?: string; currentPeriodEnd?: string;
  }[];
}
interface Payment {
  id: string; vendorId: string; vendorName: string; subscriptionId: string;
  planId?: string; planName: string; quotationId?: string;
  amountPaise: number; currency: string; paymentMethod: string; paymentReference?: string;
  status: string; effectiveDate: string; paymentDate?: string; confirmedAt?: string;
  confirmedBy?: string; refundedAt?: string; refundedBy?: string; notes?: string; idempotencyKey: string; createdBy?: string;
  events: { action: string; actorId?: string; at: string; note?: string }[];
  createdAt: string; updatedAt: string;
}
interface PaymentList { payments: Payment[]; total: number; page: number; pageSize: number }

function BarChart({ data, format }: { data: { label: string; value: number }[]; format: (n: number) => string }) {
  const max = Math.max(...data.map((d) => d.value), 1);
  return (
    <div className="space-y-2">
      {data.map((d) => (
        <div key={d.label} className="flex items-center gap-3">
          <div className="w-16 text-[11px] text-slate-500 text-right shrink-0">{d.label}</div>
          <div className="flex-1 h-4 bg-slate-100 rounded overflow-hidden">
            <div className="h-full bg-slate-800 rounded" style={{ width: `${Math.max(1.5, (d.value / max) * 100)}%` }} />
          </div>
          <div className="w-24 text-[11px] font-medium text-slate-700 text-right shrink-0">{format(d.value)}</div>
        </div>
      ))}
      {data.every((d) => d.value === 0) && <p className="text-xs text-slate-400">No data yet.</p>}
    </div>
  );
}

export default function SaasRevenueTab({ apiFetch }: { apiFetch: ReturnType<typeof useAuth>['apiFetch'] }) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [trends, setTrends] = useState<TrendPoint[]>([]);
  const [mrr, setMrr] = useState<MrrData | null>(null);
  const [payments, setPayments] = useState<PaymentList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [payFilters, setPayFilters] = useState({ status: '', q: '', from: '', to: '' });
  const [payPage, setPayPage] = useState(1);
  const [showAdd, setShowAdd] = useState(false);
  const [detail, setDetail] = useState<Payment | null>(null);
  const [pending, setPending] = useState<{ id: string; action: string; payment?: Payment } | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionNote, setActionNote] = useState('');
  const [actionError, setActionError] = useState('');
  const toast = useToast();

  const loadOverview = useCallback(async () => {
    try {
      const [o, t, m] = await Promise.all([
        apiFetch<Overview>('/api/admin/saas/revenue/overview'),
        apiFetch<{ months: TrendPoint[] }>('/api/admin/saas/revenue/trends?months=12'),
        apiFetch<MrrData>('/api/admin/saas/revenue/mrr'),
      ]);
      setOverview(o); setTrends(t.months || []); setMrr(m);
    } catch (e) { setError((e as Error).message); }
  }, [apiFetch]);

  const loadPayments = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (payFilters.status) qs.set('status', payFilters.status);
      if (payFilters.q.trim()) qs.set('q', payFilters.q.trim());
      if (payFilters.from) qs.set('from', payFilters.from);
      if (payFilters.to) qs.set('to', payFilters.to);
      qs.set('page', String(payPage));
      qs.set('pageSize', '20');
      setPayments(await apiFetch<PaymentList>(`/api/admin/saas/payments?${qs}`));
    } catch (e) { setError((e as Error).message); }
  }, [apiFetch, payFilters, payPage]);

  useEffect(() => { setLoading(true); void Promise.all([loadOverview(), loadPayments()]).finally(() => setLoading(false)); }, [loadOverview, loadPayments]);

  const requestAction = (id: string, action: string, payment?: Payment) => {
    setActionNote('');
    setActionError('');
    setPending({ id, action, payment });
  };

  const act = async () => {
    if (!pending) return;
    const note = actionNote.trim() || undefined;
    if (pending.action === 'refund' && !note) {
      setActionError('A refund reason is required for the audit trail.');
      return;
    }
    setActionBusy(true);
    setActionError('');
    try {
      await apiFetch(`/api/admin/saas/payments/${pending.id}`, { method: 'PATCH', body: JSON.stringify({ action: pending.action, note }) });
      toast.success(`Payment ${pending.action} recorded.`);
      setPending(null);
      setDetail(null);
      await Promise.all([loadPayments(), loadOverview()]);
    } catch (e) {
      setActionError((e as Error).message || 'Action failed.');
    } finally {
      setActionBusy(false);
    }
  };

  const c = overview?.collected;
  const m = overview?.mrr;

  return (
    <div className="space-y-4">
      {/* Revenue Overview — three distinct concepts */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <div className={cardCls + ' p-4 border-l-4 border-l-emerald-500'}>
          <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Collected (all time)</div>
          <div className="text-xl font-bold text-slate-900 mt-1">{inr(c?.totalCollectedPaise)}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">verified payments only</div>
        </div>
        <div className={cardCls + ' p-4'}>
          <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Net collected</div>
          <div className="text-xl font-bold text-slate-900 mt-1">{inr(c?.netCollectedPaise)}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">after {inr(c?.refundsPaise)} refunds</div>
        </div>
        <div className={cardCls + ' p-4 border-l-4 border-l-sky-500'}>
          <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Contracted MRR</div>
          <div className="text-xl font-bold text-slate-900 mt-1">{inr(m?.totalMrrPaise)}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">contract value, not cash</div>
        </div>
        <div className={cardCls + ' p-4'}>
          <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Contracted ARR</div>
          <div className="text-xl font-bold text-slate-900 mt-1">{inr(m?.arrPaise)}</div>
        </div>
        <div className={cardCls + ' p-4 border-l-4 border-l-amber-500'}>
          <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Projected 30d</div>
          <div className="text-xl font-bold text-slate-900 mt-1">{inr(overview?.projected30DaysPaise)}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">expected renewals</div>
        </div>
        <div className={cardCls + ' p-4'}>
          <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Net collected this month</div>
          <div className="text-xl font-bold text-slate-900 mt-1">{inr(c ? c.currentMonthPaise - c.refundsThisMonthPaise : undefined)}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">gross {inr(c?.currentMonthPaise)} · refunds {inr(c?.refundsThisMonthPaise)} · prev gross {inr(c?.previousMonthPaise)}</div>
        </div>
      </div>

      <p className="text-[11px] text-slate-400 -mt-1">
        <span className="text-emerald-600 font-medium">Collected</span> = verified payment records ·{' '}
        <span className="text-sky-600 font-medium">Contracted MRR</span> = recurring contract value of active subscriptions ·{' '}
        <span className="text-amber-600 font-medium">Projected</span> = expected renewal charges. These are never combined.
      </p>

      {/* Analytics */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className={cardCls + ' p-4'}>
          <h3 className="text-sm font-semibold text-slate-900 mb-3">Collected revenue — monthly</h3>
          <BarChart data={trends.map((t) => ({ label: t.month.slice(5), value: t.collectedPaise }))} format={(n) => inr(n)} />
        </div>
        <div className={cardCls + ' p-4'}>
          <h3 className="text-sm font-semibold text-slate-900 mb-3">Contracted MRR — month-end (approx.)</h3>
          <BarChart data={trends.map((t) => ({ label: t.month.slice(5), value: t.mrrPaise }))} format={(n) => inr(n)} />
          <p className="text-[10px] text-slate-400 mt-2">Historical MRR is approximated from current subscription records.</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className={cardCls + ' p-4'}>
          <h3 className="text-sm font-semibold text-slate-900 mb-3">MRR by plan</h3>
          {(mrr?.byPlan.length ?? 0) === 0 ? <p className="text-xs text-slate-400">No active subscriptions.</p> : (
            <table className="w-full text-xs">
              <tbody>
                {mrr!.byPlan.map((p) => (
                  <tr key={p.planId} className="border-b border-slate-50">
                    <td className="py-1.5 text-slate-700">{p.name}</td>
                    <td className="py-1.5 text-right text-slate-500">{p.count} sub(s)</td>
                    <td className="py-1.5 text-right font-semibold">{inr(p.mrrPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className={cardCls + ' p-4'}>
          <h3 className="text-sm font-semibold text-slate-900 mb-3">MRR by billing interval</h3>
          {(mrr?.byInterval.length ?? 0) === 0 ? <p className="text-xs text-slate-400">—</p> : (
            <table className="w-full text-xs">
              <tbody>
                {mrr!.byInterval.map((i) => (
                  <tr key={i.interval} className="border-b border-slate-50">
                    <td className="py-1.5 text-slate-700">{INTERVAL_LABELS[i.interval] || i.interval}</td>
                    <td className="py-1.5 text-right text-slate-500">{i.count} · {inr(i.amountPaise)} / cycle</td>
                    <td className="py-1.5 text-right font-semibold">{inr(i.mrrPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className={cardCls + ' p-4'}>
          <h3 className="text-sm font-semibold text-slate-900 mb-3">Subscription financial status</h3>
          <div className="space-y-2 text-sm">
            <div className="flex justify-between"><span className="text-slate-600">Paid subscriptions</span><Badge tone="green">{m?.activePaidSubscriptions ?? 0}</Badge></div>
            <div className="flex justify-between"><span className="text-slate-600">Manual / unpaid</span><Badge tone="amber">{m?.activeManualSubscriptions ?? 0}</Badge></div>
            <div className="flex justify-between"><span className="text-slate-600">Pending payments</span><Badge tone="blue">{payments?.payments.filter((p) => p.status === 'pending').length ?? '—'} (page)</Badge></div>
            <div className="flex justify-between"><span className="text-slate-600">Failed payments</span><Badge tone="red">{payments?.payments.filter((p) => p.status === 'failed').length ?? '—'} (page)</Badge></div>
          </div>
          <p className="text-[10px] text-slate-400 mt-3">Manual/unpaid subscriptions still contribute contracted MRR — they are contract value, not collected cash.</p>
        </div>
      </div>

      {/* Payment management */}
      <div className={cardCls + ' p-4'}>
        <div className="flex flex-wrap items-end gap-3 mb-3">
          <div>
            <label className={labelCls}>Status</label>
            <select className={inputCls + ' w-32'} value={payFilters.status} onChange={(e) => { setPayFilters({ ...payFilters, status: e.target.value }); setPayPage(1); }}>
              <option value="">All</option>
              {['pending', 'paid', 'failed', 'refunded', 'voided'].map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div className="flex-1 min-w-48">
            <label className={labelCls}>Search</label>
            <input className={inputCls} placeholder="Vendor, reference or idempotency key…" value={payFilters.q} onChange={(e) => { setPayFilters({ ...payFilters, q: e.target.value }); setPayPage(1); }} />
          </div>
          <div><label className={labelCls}>From</label><input type="date" className={inputCls + ' w-36'} value={payFilters.from} onChange={(e) => { setPayFilters({ ...payFilters, from: e.target.value }); setPayPage(1); }} /></div>
          <div><label className={labelCls}>To</label><input type="date" className={inputCls + ' w-36'} value={payFilters.to} onChange={(e) => { setPayFilters({ ...payFilters, to: e.target.value }); setPayPage(1); }} /></div>
          <button className={btnGhost} onClick={() => void loadPayments()}><RefreshCw className="w-3.5 h-3.5" /></button>
          <button className={btnPrimary} onClick={() => setShowAdd(true)}><Plus className="w-4 h-4" /> Record payment</button>
        </div>
        {error && <p className="text-xs text-red-600 mb-2">{error}</p>}

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400 border-b border-slate-100">
                <th className="px-3 py-2 font-medium">Date</th>
                <th className="px-3 py-2 font-medium">Vendor</th>
                <th className="px-3 py-2 font-medium">Plan</th>
                <th className="px-3 py-2 font-medium">Method</th>
                <th className="px-3 py-2 font-medium">Reference</th>
                <th className="px-3 py-2 font-medium text-right">Amount</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={8} className="px-3 py-8 text-center text-slate-400">Loading…</td></tr>
              ) : !payments || payments.payments.length === 0 ? (
                <tr><td colSpan={8} className="px-3 py-10 text-center">
                  <p className="text-sm text-slate-500">No SaaS payments recorded yet.</p>
                  <p className="text-xs text-slate-400 mt-1">Collected revenue appears here only when a payment is verified — subscription assignments and coupon redemptions never create payments automatically.</p>
                </td></tr>
              ) : payments.payments.map((p) => (
                <tr key={p.id} className="border-b border-slate-50 hover:bg-slate-50/60">
                  <td className="px-3 py-2 text-xs text-slate-600 whitespace-nowrap">{new Date(p.effectiveDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</td>
                  <td className="px-3 py-2 font-medium text-slate-800">{p.vendorName}</td>
                  <td className="px-3 py-2 text-xs text-slate-500">{p.planName}</td>
                  <td className="px-3 py-2 text-xs text-slate-500">{METHOD_LABELS[p.paymentMethod] || p.paymentMethod}</td>
                  <td className="px-3 py-2 text-xs text-slate-500 font-mono">{p.paymentReference || '—'}</td>
                  <td className="px-3 py-2 text-right font-semibold text-slate-800">{inr(p.amountPaise)}</td>
                  <td className="px-3 py-2"><Badge tone={STATUS_TONES[p.status] || 'slate'}>{p.status}</Badge></td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    <button className="text-xs text-sky-600 hover:underline mr-2" onClick={() => setDetail(p)}>Details</button>
                    {p.status === 'pending' && <>
                      <button className="text-xs text-emerald-600 hover:underline mr-2" onClick={() => requestAction(p.id, 'confirm', p)}>Confirm</button>
                      <button className="text-xs text-red-500 hover:underline mr-2" onClick={() => requestAction(p.id, 'fail', p)}>Fail</button>
                      <button className="text-xs text-slate-400 hover:underline" onClick={() => requestAction(p.id, 'void', p)}>Void</button>
                    </>}
                    {p.status === 'paid' && <button className="text-xs text-violet-600 hover:underline" onClick={() => requestAction(p.id, 'refund', p)}>Refund</button>}
                    {p.status === 'failed' && <button className="text-xs text-slate-400 hover:underline" onClick={() => requestAction(p.id, 'void', p)}>Void</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {payments && payments.total > payments.pageSize && (
          <div className="flex items-center justify-between mt-3 text-xs text-slate-500">
            <span>{payments.total} payment(s) — page {payments.page} of {Math.ceil(payments.total / payments.pageSize)}</span>
            <div className="flex gap-2">
              <button className={btnGhost} disabled={payPage <= 1} onClick={() => setPayPage(payPage - 1)}>Prev</button>
              <button className={btnGhost} disabled={payPage * payments.pageSize >= payments.total} onClick={() => setPayPage(payPage + 1)}>Next</button>
            </div>
          </div>
        )}
      </div>

      {/* Contributing subscriptions (MRR detail) */}
      <div className={cardCls + ' p-4'}>
        <h3 className="text-sm font-semibold text-slate-900 mb-1">Subscriptions contributing to contracted MRR</h3>
        <p className="text-[11px] text-slate-400 mb-3">Latest subscription per vendor · active, non-demo, non-trial, recurring interval only.</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400 border-b border-slate-100">
                <th className="px-3 py-2 font-medium">Vendor</th>
                <th className="px-3 py-2 font-medium">Plan</th>
                <th className="px-3 py-2 font-medium">Interval</th>
                <th className="px-3 py-2 font-medium text-right">Recurring / cycle</th>
                <th className="px-3 py-2 font-medium text-right">MRR</th>
                <th className="px-3 py-2 font-medium">Payment status</th>
                <th className="px-3 py-2 font-medium">Renews</th>
              </tr>
            </thead>
            <tbody>
              {(mrr?.subscriptions.length ?? 0) === 0 ? (
                <tr><td colSpan={7} className="px-3 py-8 text-center text-slate-400">No MRR-contributing subscriptions.</td></tr>
              ) : mrr!.subscriptions.map((s) => (
                <tr key={s.subscriptionId} className="border-b border-slate-50">
                  <td className="px-3 py-2 font-medium text-slate-800">{s.vendorName}</td>
                  <td className="px-3 py-2 text-xs text-slate-500">{s.planName}{s.couponCode ? ` · ${s.couponCode}` : ''}</td>
                  <td className="px-3 py-2 text-xs text-slate-500">{INTERVAL_LABELS[s.billingInterval] || s.billingInterval}</td>
                  <td className="px-3 py-2 text-right">{inr(s.recurringAmountPaise)}</td>
                  <td className="px-3 py-2 text-right font-semibold">{inr(s.mrrPaise)}</td>
                  <td className="px-3 py-2"><Badge tone={s.paymentStatus === 'paid' ? 'green' : 'amber'}>{s.paymentStatus}</Badge></td>
                  <td className="px-3 py-2 text-xs text-slate-500">{s.currentPeriodEnd ? new Date(s.currentPeriodEnd).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <AnimatePresence>
        {showAdd && <AddPaymentModal key="add-payment" apiFetch={apiFetch} onClose={() => setShowAdd(false)} onSaved={async () => { setShowAdd(false); await Promise.all([loadPayments(), loadOverview()]); }} />}
        {detail && <PaymentDetailModal key={detail.id} payment={detail} onClose={() => setDetail(null)} onAction={(a) => requestAction(detail.id, a, detail)} />}
        {pending && (
          <PaymentActionModal
            key={`${pending.id}-${pending.action}`}
            pending={pending}
            busy={actionBusy}
            note={actionNote}
            error={actionError}
            onNoteChange={setActionNote}
            onCancel={() => { if (!actionBusy) setPending(null); }}
            onConfirm={() => void act()}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

// =========================================================================
// Payment action confirmation modal (replaces window.prompt / alert)
// =========================================================================
const ACTION_META: Record<string, { title: string; description: string; confirmLabel: string; destructive?: boolean; needsNote?: boolean }> = {
  confirm: { title: 'Confirm Payment', description: 'Mark this payment as verified/collected. It will count toward collected revenue and MRR reporting.', confirmLabel: 'Confirm Payment' },
  fail: { title: 'Mark Payment Failed', description: 'Mark this pending payment as failed. It will not count as collected revenue.', confirmLabel: 'Mark Failed', destructive: true },
  void: { title: 'Void Payment', description: 'Void this payment record. Voided payments are excluded from revenue reporting. This is recorded in the audit trail.', confirmLabel: 'Void Payment', destructive: true },
  refund: { title: 'Record Refund', description: 'Record a refund against this paid payment. The refunded amount is subtracted from net collected revenue.', confirmLabel: 'Record Refund', destructive: true, needsNote: true },
};

function PaymentActionModal({ pending, busy, note, error, onNoteChange, onCancel, onConfirm }: {
  pending: { id: string; action: string; payment?: Payment };
  busy: boolean;
  note: string;
  error: string;
  onNoteChange: (v: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const meta = ACTION_META[pending.action] || { title: 'Update Payment', description: '', confirmLabel: 'Confirm' };
  const p = pending.payment;
  return (
    <Modal onClose={onCancel} panelClassName="max-w-md p-6" ariaLabel={meta.title}>
        <h2 className="font-display text-lg font-bold text-slate-950">{meta.title}</h2>
        {p && (
          <p className="text-xs text-slate-500 mt-1">
            {p.vendorName} · {p.planName} · {inr(p.amountPaise)}
          </p>
        )}
        <p className="text-sm text-slate-600 mt-3 leading-relaxed">{meta.description}</p>
        {meta.needsNote !== false && (
          <div className="mt-4">
            <label className={labelCls}>{meta.needsNote ? 'Refund reason (required)' : 'Note (optional)'}</label>
            <textarea
              className={inputCls + ' min-h-20 resize-y'}
              value={note}
              onChange={(e) => onNoteChange(e.target.value)}
              placeholder={meta.needsNote ? 'e.g. Duplicate collection, customer requested refund…' : 'Audit note…'}
            />
          </div>
        )}
        {error && <p className="text-xs text-red-600 mt-2">{error}</p>}
        <div className="flex justify-end gap-2 mt-5">
          <button className={btnGhost} disabled={busy} onClick={onCancel}>Cancel</button>
          <button
            className={meta.destructive
              ? 'inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-medium cursor-pointer disabled:opacity-50'
              : btnPrimary}
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? 'Processing…' : meta.confirmLabel}
          </button>
        </div>
    </Modal>
  );
}

// =========================================================================
// Record payment modal
// =========================================================================
function AddPaymentModal({ apiFetch, onClose, onSaved }: {
  apiFetch: ReturnType<typeof useAuth>['apiFetch'];
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}) {
  const [vendors, setVendors] = useState<{ id: string; name: string }[]>([]);
  const [subs, setSubs] = useState<{ id: string; vendorId: string; label: string }[]>([]);
  const [form, setForm] = useState({
    vendorId: '', subscriptionId: '', amountRupees: '', paymentMethod: 'bank_transfer',
    paymentReference: '', paymentDate: new Date().toISOString().slice(0, 10),
    idempotencyKey: '', notes: '', confirm: true,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    void (async () => {
      try {
        const [v, s] = await Promise.all([
          apiFetch<{ vendors: { id: string; settings?: { restaurantName?: string } }[] }>('/api/admin/vendors'),
          apiFetch<{ subscriptions: { id: string; vendorId: string; planName?: string; billingInterval?: string; status?: string }[] }>('/api/admin/saas/subscriptions'),
        ]);
        setVendors((v.vendors || []).map((x) => ({ id: x.id, name: x.settings?.restaurantName || x.id })));
        setSubs((s.subscriptions || []).map((x) => ({
          id: x.id, vendorId: x.vendorId,
          label: `${x.planName || 'Custom'} · ${INTERVAL_LABELS[x.billingInterval || 'monthly'] || x.billingInterval} · ${x.status}`,
        })));
      } catch { /* optional */ }
    })();
  }, [apiFetch]);

  const vendorSubs = subs.filter((s) => s.vendorId === form.vendorId);
  const save = async () => {
    setSaving(true); setError('');
    try {
      const amountPaise = Math.round(Number(form.amountRupees) * 100);
      await apiFetch('/api/admin/saas/payments', {
        method: 'POST',
        body: JSON.stringify({
          vendorId: form.vendorId,
          subscriptionId: form.subscriptionId,
          amountPaise,
          paymentMethod: form.paymentMethod,
          paymentReference: form.paymentReference || undefined,
          paymentDate: form.paymentDate ? new Date(form.paymentDate + 'T12:00:00Z').toISOString() : undefined,
          idempotencyKey: form.idempotencyKey.trim() || `manual-${Date.now()}`,
          notes: form.notes || undefined,
          confirm: form.confirm,
        }),
      });
      await onSaved();
    } catch (e) { setError((e as Error).message); }
    finally { setSaving(false); }
  };

  return (
    <Modal onClose={onClose} panelClassName="max-w-lg p-6" ariaLabel="Record SaaS payment">
        <div className="flex items-start justify-between mb-4">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-950">Record SaaS payment</h2>
            <p className="text-xs text-slate-500 mt-0.5">Manually confirmed payments only — no payment gateway. Only 'paid' records count as collected revenue.</p>
          </div>
          <button className={btnGhost} onClick={onClose}><X className="w-4 h-4" /></button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>Vendor *</label>
            <select className={inputCls} value={form.vendorId} onChange={(e) => setForm({ ...form, vendorId: e.target.value, subscriptionId: '' })}>
              <option value="">Select…</option>
              {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Subscription *</label>
            <select className={inputCls} value={form.subscriptionId} onChange={(e) => setForm({ ...form, subscriptionId: e.target.value })} disabled={!form.vendorId}>
              <option value="">{form.vendorId ? 'Select…' : 'Pick vendor first'}</option>
              {vendorSubs.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </div>
          <div><label className={labelCls}>Amount (₹) *</label><input className={inputCls} type="number" min={0} step="0.01" value={form.amountRupees} onChange={(e) => setForm({ ...form, amountRupees: e.target.value })} placeholder="e.g. 2499" /></div>
          <div>
            <label className={labelCls}>Method</label>
            <select className={inputCls} value={form.paymentMethod} onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}>
              {Object.entries(METHOD_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </div>
          <div><label className={labelCls}>Payment reference</label><input className={inputCls} value={form.paymentReference} onChange={(e) => setForm({ ...form, paymentReference: e.target.value })} placeholder="UTR / receipt no." /></div>
          <div><label className={labelCls}>Payment date</label><input type="date" className={inputCls} value={form.paymentDate} onChange={(e) => setForm({ ...form, paymentDate: e.target.value })} /></div>
          <div className="md:col-span-2"><label className={labelCls}>Idempotency key</label><input className={inputCls + ' font-mono text-xs'} value={form.idempotencyKey} onChange={(e) => setForm({ ...form, idempotencyKey: e.target.value })} placeholder="Auto-generated if empty — used to prevent duplicate entries" /></div>
          <div className="md:col-span-2"><label className={labelCls}>Notes</label><input className={inputCls} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
          <label className="md:col-span-2 flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
            <input type="checkbox" checked={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.checked })} className="rounded" />
            Money received — record as verified paid immediately
          </label>
        </div>
        {error && <p className="text-xs text-red-600 mt-3">{error}</p>}
        <div className="flex justify-end gap-2 mt-5">
          <button className={btnGhost} onClick={onClose}>Cancel</button>
          <button className={btnPrimary} onClick={() => void save()} disabled={saving || !form.vendorId || !form.subscriptionId || !form.amountRupees}>
            {saving ? 'Saving…' : form.confirm ? 'Record paid payment' : 'Record pending payment'}
          </button>
        </div>
    </Modal>
  );
}

// =========================================================================
// Payment detail modal — audit events
// =========================================================================
function PaymentDetailModal({ payment, onClose, onAction }: {
  payment: Payment;
  onClose: () => void;
  onAction: (action: string) => void;
}) {
  return (
    <Modal onClose={onClose} panelClassName="max-w-lg p-6" ariaLabel={`Payment ${payment.id}`}>
        <div className="flex items-start justify-between mb-4">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-950">Payment {payment.id}</h2>
            <p className="text-xs text-slate-500 mt-0.5">{payment.vendorName} · {payment.planName}</p>
          </div>
          <button className={btnGhost} onClick={onClose}><X className="w-4 h-4" /></button>
        </div>
        <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
          <div className="text-slate-500">Amount</div><div className="font-semibold text-right">{inr(payment.amountPaise)} {payment.currency}</div>
          <div className="text-slate-500">Status</div><div className="text-right"><Badge tone={STATUS_TONES[payment.status] || 'slate'}>{payment.status}</Badge></div>
          <div className="text-slate-500">Method</div><div className="text-right">{METHOD_LABELS[payment.paymentMethod] || payment.paymentMethod}</div>
          <div className="text-slate-500">Reference</div><div className="text-right font-mono text-xs">{payment.paymentReference || '—'}</div>
          <div className="text-slate-500">Effective date</div><div className="text-right">{new Date(payment.effectiveDate).toLocaleString('en-IN')}</div>
          <div className="text-slate-500">Confirmed</div><div className="text-right">{payment.confirmedAt ? `${new Date(payment.confirmedAt).toLocaleString('en-IN')} by ${payment.confirmedBy || 'admin'}` : '—'}</div>
          {payment.refundedAt && <><div className="text-slate-500">Refunded</div><div className="text-right">{new Date(payment.refundedAt).toLocaleString('en-IN')} by {payment.refundedBy || 'admin'}</div></>}
          <div className="text-slate-500">Idempotency key</div><div className="text-right font-mono text-[10px] break-all">{payment.idempotencyKey}</div>
          <div className="text-slate-500">Subscription</div><div className="text-right font-mono text-[10px]">{payment.subscriptionId}</div>
          {payment.notes && <><div className="text-slate-500">Notes</div><div className="text-right">{payment.notes}</div></>}
        </div>
        <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wide mt-5 mb-2">Audit history</h3>
        <div className="space-y-1.5 max-h-40 overflow-y-auto">
          {(payment.events || []).map((e, i) => (
            <div key={i} className="flex justify-between text-xs border-b border-slate-50 pb-1">
              <span className="text-slate-600">{e.action}{e.note ? ` — ${e.note}` : ''}</span>
              <span className="text-slate-400">{new Date(e.at).toLocaleString('en-IN')} · {e.actorId || 'system'}</span>
            </div>
          ))}
        </div>
        <div className="flex justify-end gap-2 mt-5">
          {payment.status === 'pending' && <>
            <button className={btnGhost} onClick={() => onAction('fail')}>Mark failed</button>
            <button className={btnGhost} onClick={() => onAction('void')}>Void</button>
            <button className={btnPrimary} onClick={() => onAction('confirm')}>Confirm payment</button>
          </>}
          {payment.status === 'paid' && <button className={btnGhost} onClick={() => onAction('refund')}>Record refund</button>}
          {payment.status === 'failed' && <button className={btnGhost} onClick={() => onAction('void')}>Void</button>}
        </div>
    </Modal>
  );
}
