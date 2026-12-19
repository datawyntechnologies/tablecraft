import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { Pencil, Plus, TicketPercent, Trash2, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ConfirmDeleteModal } from '../components/ConfirmDeleteModal';
import { Modal } from '../components/Modal';
import { useToast } from '../components/Toast';
import type { BillingInterval, SubscriptionPlan } from '../shared/types';

const inputCls =
  'w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400';
const labelCls = 'block text-xs font-medium text-slate-600 mb-1';
const btnPrimary =
  'inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-950 hover:bg-slate-800 text-white text-sm font-medium cursor-pointer disabled:opacity-50';
const btnGhost =
  'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer disabled:opacity-50';
const cardCls = 'bg-white rounded-2xl border border-slate-200 shadow-sm';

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

function fmtDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}
const inr = (paise?: number | null) => paise === undefined || paise === null ? '—' : `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

interface Coupon {
  id: string;
  code: string;
  name: string;
  description?: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  maximumDiscountPaise?: number;
  minimumAmountPaise: number;
  startsAt?: string;
  expiresAt?: string;
  totalUsageLimit?: number;
  perCustomerUsageLimit?: number;
  usageCount: number;
  applicablePlanIds: string[];
  applicableBillingIntervals: string[];
  firstSubscriptionOnly: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

interface Redemption {
  id: string;
  code: string;
  vendorId: string;
  vendorName?: string;
  couponName?: string;
  subscriptionId: string;
  quotationId?: string;
  originalAmountPaise: number;
  discountAmountPaise: number;
  finalAmountPaise: number;
  status: string;
  redeemedAt?: string;
  planName?: string;
  billingInterval?: string;
}

interface CouponStats { total: number; active: number; expired: number; redemptions: number }

function couponStatus(c: Coupon): 'active' | 'inactive' | 'expired' {
  if (!c.isActive) return 'inactive';
  if (c.expiresAt && Date.parse(c.expiresAt) < Date.now()) return 'expired';
  if (c.startsAt && Date.parse(c.startsAt) > Date.now()) return 'inactive';
  return 'active';
}

const INTERVAL_LABELS: Record<string, string> = {
  monthly: 'Monthly', quarterly: 'Quarterly', half_yearly: 'Half-yearly', annual: 'Annual', one_time: 'One-time',
};

export default function SaasCouponsTab({ apiFetch }: { apiFetch: ReturnType<typeof useAuth>['apiFetch'] }) {
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [stats, setStats] = useState<CouponStats | null>(null);
  const [redemptions, setRedemptions] = useState<Redemption[]>([]);
  const [showRedemptions, setShowRedemptions] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({ status: '', q: '' });
  const [editing, setEditing] = useState<Coupon | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Coupon | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [error, setError] = useState('');
  const toast = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (filters.status) qs.set('status', filters.status);
      if (filters.q.trim()) qs.set('q', filters.q.trim());
      const data = await apiFetch<{ coupons: Coupon[]; stats: CouponStats }>(`/api/admin/saas/coupons?${qs}`);
      setCoupons(data.coupons || []);
      setStats(data.stats);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [apiFetch, filters]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    void apiFetch<{ plans: SubscriptionPlan[] }>('/api/admin/saas/plans?includeArchived=1')
      .then((d) => setPlans(d.plans || [])).catch(() => {});
  }, [apiFetch]);

  const toggle = async (c: Coupon) => {
    try {
      await apiFetch(`/api/admin/saas/coupons/${c.id}/toggle`, { method: 'POST', body: JSON.stringify({ isActive: !c.isActive }) });
      await load();
    } catch (e) { setError((e as Error).message); }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      await apiFetch(`/api/admin/saas/coupons/${deleting.id}`, { method: 'DELETE' });
      toast.success(`Coupon ${deleting.code} deleted.`);
      setDeleting(null);
      await load();
    } catch (e) {
      toast.error((e as Error).message || 'Failed to delete coupon.');
    } finally {
      setDeleteBusy(false);
    }
  };

  const loadRedemptions = async (couponId: string) => {
    if (showRedemptions === couponId) { setShowRedemptions(null); return; }
    setShowRedemptions(couponId);
    try {
      const d = await apiFetch<{ redemptions: Redemption[] }>(`/api/admin/saas/coupons/redemptions?couponId=${couponId}`);
      setRedemptions(d.redemptions || []);
    } catch (e) { setError((e as Error).message); }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          ['Total coupons', stats?.total ?? '—'],
          ['Active', stats?.active ?? '—'],
          ['Expired/inactive', stats?.expired ?? '—'],
          ['Redemptions', stats?.redemptions ?? '—'],
        ].map(([label, val]) => (
          <div key={label as string} className={cardCls + ' p-4'}>
            <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{label}</div>
            <div className="text-2xl font-bold text-slate-900 mt-1">{val}</div>
          </div>
        ))}
      </div>

      <div className={cardCls + ' p-4'}>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className={labelCls}>Status</label>
            <select className={inputCls + ' w-36'} value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
              <option value="">All</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
              <option value="expired">Expired</option>
            </select>
          </div>
          <div className="flex-1 min-w-48">
            <label className={labelCls}>Search</label>
            <input className={inputCls} placeholder="Code or name…" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} />
          </div>
          <button className={btnPrimary} onClick={() => setEditing('new')}><Plus className="w-4 h-4" /> New Coupon</button>
        </div>
        <p className="text-[11px] text-slate-400 mt-2">
          SaaS subscription coupons only — completely separate from restaurant food/order coupons. Discounts apply to the plan price (or accepted quotation total) and are recorded as manual billing, never collected revenue.
        </p>
        {error && <p className="text-xs text-red-600 mt-2">{error}</p>}
      </div>

      <div className={cardCls + ' overflow-hidden'}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400 border-b border-slate-100">
                <th className="px-4 py-2.5 font-medium">Code</th>
                <th className="px-4 py-2.5 font-medium">Discount</th>
                <th className="px-4 py-2.5 font-medium">Restrictions</th>
                <th className="px-4 py-2.5 font-medium">Validity</th>
                <th className="px-4 py-2.5 font-medium">Usage</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">Loading…</td></tr>
              ) : coupons.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">No coupons yet.</td></tr>
              ) : coupons.map((c) => {
                const st = couponStatus(c);
                return (
                  <React.Fragment key={c.id}>
                    <tr className="border-b border-slate-50 align-top">
                      <td className="px-4 py-2.5">
                        <div className="font-mono font-semibold text-slate-800">{c.code}</div>
                        <div className="text-[11px] text-slate-400">{c.name}</div>
                      </td>
                      <td className="px-4 py-2.5 text-slate-700">
                        {c.discountType === 'percentage' ? `${c.discountValue}%` : inr(c.discountValue)}
                        {c.discountType === 'percentage' && c.maximumDiscountPaise ? <div className="text-[11px] text-slate-400">max {inr(c.maximumDiscountPaise)}</div> : null}
                        {c.minimumAmountPaise ? <div className="text-[11px] text-slate-400">min {inr(c.minimumAmountPaise)}</div> : null}
                      </td>
                      <td className="px-4 py-2.5 text-[11px] text-slate-500">
                        {c.applicablePlanIds?.length ? `${c.applicablePlanIds.length} plan(s)` : 'All plans'}
                        {' · '}
                        {c.applicableBillingIntervals?.length ? c.applicableBillingIntervals.map((i) => INTERVAL_LABELS[i] || i).join(', ') : 'All intervals'}
                        {c.firstSubscriptionOnly && <div className="text-violet-600">First subscription only</div>}
                        {c.perCustomerUsageLimit && <div>Per customer: {c.perCustomerUsageLimit}</div>}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-600">
                        {fmtDate(c.startsAt)} → {fmtDate(c.expiresAt)}
                      </td>
                      <td className="px-4 py-2.5 text-slate-700">
                        {c.usageCount}{c.totalUsageLimit ? ` / ${c.totalUsageLimit}` : ''}
                        <button className="block text-[11px] text-sky-600 hover:underline mt-0.5" onClick={() => void loadRedemptions(c.id)}>
                          {showRedemptions === c.id ? 'Hide' : 'History'}
                        </button>
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge tone={st === 'active' ? 'green' : st === 'expired' ? 'amber' : 'slate'}>{st}</Badge>
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <button className={btnGhost + ' mr-1'} onClick={() => setEditing(c)}><Pencil className="w-3.5 h-3.5" /> Edit</button>
                        <button className={btnGhost + ' mr-1'} onClick={() => void toggle(c)}>{c.isActive ? 'Deactivate' : 'Activate'}</button>
                        <button
                          className="inline-flex items-center justify-center p-1.5 rounded-lg border border-red-200 bg-white text-red-600 hover:bg-red-50 cursor-pointer disabled:opacity-50"
                          onClick={() => setDeleting(c)}
                          title={c.usageCount > 0 ? 'Coupons with redemptions cannot be deleted — deactivate instead' : 'Delete coupon'}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                    {showRedemptions === c.id && (
                      <tr className="bg-slate-50/60">
                        <td colSpan={7} className="px-4 py-3">
                          {redemptions.length === 0 ? (
                            <p className="text-xs text-slate-400">No redemptions yet.</p>
                          ) : (
                            <table className="w-full text-xs">
                              <thead>
                                <tr className="text-left text-slate-400 uppercase text-[10px]">
                                  <th className="py-1 pr-3">Customer</th>
                                  <th className="py-1 pr-3">Plan / Interval</th>
                                  <th className="py-1 pr-3">Original</th>
                                  <th className="py-1 pr-3">Discount</th>
                                  <th className="py-1 pr-3">Final</th>
                                  <th className="py-1 pr-3">Redeemed</th>
                                </tr>
                              </thead>
                              <tbody>
                                {redemptions.map((r) => (
                                  <tr key={r.id} className="border-t border-slate-100">
                                    <td className="py-1.5 pr-3 font-medium text-slate-700">{r.vendorName || r.vendorId}</td>
                                    <td className="py-1.5 pr-3 text-slate-500">{r.planName || '—'}{r.billingInterval ? ` · ${r.billingInterval}` : ''}</td>
                                    <td className="py-1.5 pr-3">{inr(r.originalAmountPaise)}</td>
                                    <td className="py-1.5 pr-3 text-red-600">−{inr(r.discountAmountPaise)}</td>
                                    <td className="py-1.5 pr-3 font-semibold">{inr(r.finalAmountPaise)}</td>
                                    <td className="py-1.5 pr-3 text-slate-500">{fmtDate(r.redeemedAt)}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          )}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmDeleteModal
        open={Boolean(deleting)}
        title="Delete Coupon"
        itemName={deleting ? `${deleting.code} — ${deleting.name}` : undefined}
        description={deleting?.usageCount
          ? 'This coupon has redemption history. Redemption records are financial audit data and cannot be removed — deactivate the coupon instead.'
          : 'This permanently deletes the coupon. This cannot be undone.'}
        confirmLabel="Delete Coupon"
        deleting={deleteBusy}
        onCancel={() => setDeleting(null)}
        onConfirm={confirmDelete}
      />

      <AnimatePresence>
        {editing && (
          <CouponFormModal
            key={editing === 'new' ? 'new' : editing.id}
            apiFetch={apiFetch}
            plans={plans}
            coupon={editing === 'new' ? null : editing}
            onClose={() => setEditing(null)}
            onSaved={async () => { setEditing(null); await load(); }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

// =========================================================================
// Create / edit modal — money entered in ₹, stored as integer paise
// =========================================================================
function CouponFormModal({ apiFetch, plans, coupon, onClose, onSaved }: {
  apiFetch: ReturnType<typeof useAuth>['apiFetch'];
  plans: SubscriptionPlan[];
  coupon: Coupon | null;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}) {
  const isEdit = Boolean(coupon);
  const [form, setForm] = useState({
    code: coupon?.code || '',
    name: coupon?.name || '',
    description: coupon?.description || '',
    discountType: (coupon?.discountType || 'percentage') as 'percentage' | 'fixed',
    discountValue: coupon ? (coupon.discountType === 'percentage' ? String(coupon.discountValue) : String(coupon.discountValue / 100)) : '',
    maximumDiscount: coupon?.maximumDiscountPaise !== undefined ? String(coupon.maximumDiscountPaise / 100) : '',
    minimumAmount: coupon?.minimumAmountPaise ? String(coupon.minimumAmountPaise / 100) : '',
    startsAt: coupon?.startsAt ? coupon.startsAt.slice(0, 10) : '',
    expiresAt: coupon?.expiresAt ? coupon.expiresAt.slice(0, 10) : '',
    totalUsageLimit: coupon?.totalUsageLimit !== undefined ? String(coupon.totalUsageLimit) : '',
    perCustomerUsageLimit: coupon?.perCustomerUsageLimit !== undefined ? String(coupon.perCustomerUsageLimit) : '',
    firstSubscriptionOnly: coupon?.firstSubscriptionOnly || false,
    isActive: coupon?.isActive ?? true,
    applicablePlanIds: coupon?.applicablePlanIds || [] as string[],
    applicableBillingIntervals: coupon?.applicableBillingIntervals || [] as string[],
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const set = (k: keyof typeof form, v: unknown) => setForm((f) => ({ ...f, [k]: v }));
  const toggleIn = (k: 'applicablePlanIds' | 'applicableBillingIntervals', v: string) =>
    set(k, form[k].includes(v) ? form[k].filter((x) => x !== v) : [...form[k], v]);

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const payload = {
        code: form.code.toUpperCase(),
        name: form.name,
        description: form.description || undefined,
        discountType: form.discountType,
        discountValue: form.discountType === 'percentage'
          ? Math.round(Number(form.discountValue) || 0)
          : Math.round(Number(form.discountValue) * 100),
        maximumDiscountPaise: form.maximumDiscount === '' ? undefined : Math.round(Number(form.maximumDiscount) * 100),
        minimumAmountPaise: form.minimumAmount === '' ? 0 : Math.round(Number(form.minimumAmount) * 100),
        startsAt: form.startsAt ? new Date(form.startsAt + 'T00:00:00Z').toISOString() : undefined,
        expiresAt: form.expiresAt ? new Date(form.expiresAt + 'T23:59:59Z').toISOString() : undefined,
        totalUsageLimit: form.totalUsageLimit === '' ? undefined : Math.floor(Number(form.totalUsageLimit)),
        perCustomerUsageLimit: form.perCustomerUsageLimit === '' ? undefined : Math.floor(Number(form.perCustomerUsageLimit)),
        applicablePlanIds: form.applicablePlanIds,
        applicableBillingIntervals: form.applicableBillingIntervals,
        firstSubscriptionOnly: form.firstSubscriptionOnly,
        isActive: form.isActive,
      };
      if (isEdit && coupon) {
        await apiFetch(`/api/admin/saas/coupons/${coupon.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
      } else {
        await apiFetch('/api/admin/saas/coupons', { method: 'POST', body: JSON.stringify(payload) });
      }
      await onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal onClose={onClose} panelClassName="max-w-2xl max-h-[92vh] overflow-y-auto p-6" ariaLabel={isEdit ? `Edit coupon ${coupon?.code}` : 'New SaaS coupon'}>
        <div className="flex items-start justify-between mb-4">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-950">{isEdit ? `Edit ${coupon?.code}` : 'New SaaS Coupon'}</h2>
            <p className="text-xs text-slate-500 mt-0.5">Applies to SaaS subscription billing only — never restaurant orders.</p>
          </div>
          <button className={btnGhost} onClick={onClose}><X className="w-4 h-4" /></button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div><label className={labelCls}>Code *</label><input className={inputCls + ' font-mono uppercase'} value={form.code} onChange={(e) => set('code', e.target.value.toUpperCase())} placeholder="LAUNCH20" disabled={isEdit} /></div>
          <div><label className={labelCls}>Name *</label><input className={inputCls} value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="Launch offer" /></div>
          <div className="md:col-span-2"><label className={labelCls}>Description</label><input className={inputCls} value={form.description} onChange={(e) => set('description', e.target.value)} /></div>
          <div>
            <label className={labelCls}>Discount type</label>
            <select className={inputCls} value={form.discountType} onChange={(e) => set('discountType', e.target.value as 'percentage' | 'fixed')}>
              <option value="percentage">Percentage (%)</option>
              <option value="fixed">Fixed amount (₹)</option>
            </select>
          </div>
          <div>
            <label className={labelCls}>{form.discountType === 'percentage' ? 'Percent off (1-100)' : 'Amount off (₹)'}</label>
            <input className={inputCls} type="number" min={0} value={form.discountValue} onChange={(e) => set('discountValue', e.target.value)} />
          </div>
          {form.discountType === 'percentage' && (
            <div><label className={labelCls}>Max discount (₹, optional)</label><input className={inputCls} type="number" min={0} value={form.maximumDiscount} onChange={(e) => set('maximumDiscount', e.target.value)} placeholder="No cap" /></div>
          )}
          <div><label className={labelCls}>Minimum amount (₹)</label><input className={inputCls} type="number" min={0} value={form.minimumAmount} onChange={(e) => set('minimumAmount', e.target.value)} placeholder="0" /></div>
          <div><label className={labelCls}>Starts at</label><input className={inputCls} type="date" value={form.startsAt} onChange={(e) => set('startsAt', e.target.value)} /></div>
          <div><label className={labelCls}>Expires at</label><input className={inputCls} type="date" value={form.expiresAt} onChange={(e) => set('expiresAt', e.target.value)} /></div>
          <div><label className={labelCls}>Total usage limit</label><input className={inputCls} type="number" min={0} value={form.totalUsageLimit} onChange={(e) => set('totalUsageLimit', e.target.value)} placeholder="Unlimited" /></div>
          <div><label className={labelCls}>Per-customer limit</label><input className={inputCls} type="number" min={0} value={form.perCustomerUsageLimit} onChange={(e) => set('perCustomerUsageLimit', e.target.value)} placeholder="Unlimited" /></div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
          <div className={cardCls + ' p-4'}>
            <h3 className="text-sm font-semibold text-slate-900 mb-2">Applicable plans</h3>
            <p className="text-[11px] text-slate-400 mb-2">None selected = all plans.</p>
            <div className="space-y-1.5 max-h-40 overflow-y-auto">
              {plans.filter((p) => !p.archived).map((p) => (
                <label key={p.id} className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input type="checkbox" checked={form.applicablePlanIds.includes(p.id)} onChange={() => toggleIn('applicablePlanIds', p.id)} className="rounded" />
                  {p.name}
                </label>
              ))}
            </div>
          </div>
          <div className={cardCls + ' p-4'}>
            <h3 className="text-sm font-semibold text-slate-900 mb-2">Billing intervals</h3>
            <p className="text-[11px] text-slate-400 mb-2">None selected = all intervals.</p>
            <div className="space-y-1.5">
              {(['monthly', 'quarterly', 'half_yearly', 'annual'] as BillingInterval[]).map((i) => (
                <label key={i} className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input type="checkbox" checked={form.applicableBillingIntervals.includes(i)} onChange={() => toggleIn('applicableBillingIntervals', i)} className="rounded" />
                  {INTERVAL_LABELS[i]}
                </label>
              ))}
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer mt-3">
              <input type="checkbox" checked={form.firstSubscriptionOnly} onChange={(e) => set('firstSubscriptionOnly', e.target.checked)} className="rounded" />
              First subscription only
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer mt-2">
              <input type="checkbox" checked={form.isActive} onChange={(e) => set('isActive', e.target.checked)} className="rounded" />
              Active
            </label>
          </div>
        </div>

        {error && <p className="text-xs text-red-600 mt-3">{error}</p>}
        <div className="flex justify-end gap-2 mt-5">
          <button className={btnGhost} onClick={onClose}>Cancel</button>
          <button className={btnPrimary} onClick={() => void save()} disabled={saving || !form.code.trim() || !form.name.trim()}>
            {saving ? 'Saving…' : isEdit ? 'Save changes' : 'Create coupon'}
          </button>
        </div>
    </Modal>
  );
}
