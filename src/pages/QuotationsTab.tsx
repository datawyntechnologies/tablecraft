import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { Check, Copy, FileText, Printer, Send, Trash2, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ConfirmDeleteModal } from '../components/ConfirmDeleteModal';
import { Modal } from '../components/Modal';
import { useToast } from '../components/Toast';
import type { NavigateFn } from './AdminSaasPage';
import type {
  BillingInterval,
  DemoEnquiry,
  FeatureDefinition,
  Quotation,
  QuotationInput,
  QuotationRow,
  SubscriptionPlan,
} from '../shared/types';

// ---------------------------------------------------------------------------
// Shared styles (match AdminSaasPage)
// ---------------------------------------------------------------------------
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

/** Integer paise -> "₹1,23,456" display. */
export function inr(paise?: number | null): string {
  if (paise === undefined || paise === null) return '—';
  return `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

const STATUS_TONE: Record<string, 'slate' | 'green' | 'amber' | 'red' | 'blue' | 'violet'> = {
  draft: 'slate', sent: 'blue', accepted: 'green', rejected: 'red', expired: 'amber', converted: 'violet',
};
const INTERVAL_LABELS: Record<string, string> = {
  monthly: 'Monthly', quarterly: 'Quarterly', half_yearly: 'Half-yearly', annual: 'Annual', one_time: 'One-time',
};

// Client-side mirror of the server formula — DISPLAY ONLY. Server recomputes.
function previewTotals(input: QuotationInput, planPriceRupees?: number) {
  const base = input.customBaseAmountPaise !== undefined
    ? input.customBaseAmountPaise
    : Math.round((planPriceRupees || 0) * 100);
  let discount = 0;
  if (input.discountType === 'fixed') discount = Math.min(input.discountValue || 0, base);
  else if (input.discountType === 'percent') discount = Math.min(Math.round((base * Math.min(input.discountValue || 0, 100)) / 100), base);
  const setup = input.setupFeePaise || 0;
  const serviceBase = base - discount + setup;
  const service = Math.round((serviceBase * (input.serviceChargePercent || 0)) / 100);
  const tax = Math.round(((serviceBase + service) * (input.taxRatePercent || 0)) / 100);
  return { base, discount, setup, service, tax, final: serviceBase + service + tax };
}

// =========================================================================
// Main tab
// =========================================================================
export default function QuotationsTab({ apiFetch, prefill, onPrefillConsumed, onOpenVendor, onOpenEnquiry, onNavigate, focusQuotationId, leadFilter }: {
  apiFetch: ReturnType<typeof useAuth>['apiFetch'];
  prefill?: QuotationInput | null;
  onPrefillConsumed?: () => void;
  onOpenVendor?: (vendorId: string) => void;
  onOpenEnquiry?: (enquiryId: string) => void;
  onNavigate?: NavigateFn;
  /** ?quotation=<id> — open this record's detail modal directly. */
  focusQuotationId?: string | null;
  /** ?lead=<enquiryId> — restrict the list to quotations linked to this lead. */
  leadFilter?: string | null;
}) {
  const [rows, setRows] = useState<QuotationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({ status: '', q: '', planId: '', enquiryId: '' });
  const [detail, setDetail] = useState<QuotationRow | null>(null);
  const [editing, setEditing] = useState<Quotation | 'new' | null>(null);
  const [deleting, setDeleting] = useState<QuotationRow | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [features, setFeatures] = useState<FeatureDefinition[]>([]);
  const [error, setError] = useState('');
  const toast = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (filters.status) qs.set('status', filters.status);
      if (filters.q.trim()) qs.set('q', filters.q.trim());
      if (filters.planId) qs.set('planId', filters.planId);
      if (filters.enquiryId) qs.set('enquiryId', filters.enquiryId);
      const data = await apiFetch<{ quotations: QuotationRow[] }>(`/api/admin/saas/quotations?${qs}`);
      setRows(data.quotations || []);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [apiFetch, filters]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    void (async () => {
      try {
        const [p, f] = await Promise.all([
          apiFetch<{ plans: SubscriptionPlan[] }>('/api/admin/saas/plans?includeArchived=1'),
          apiFetch<{ features: FeatureDefinition[] }>('/api/admin/saas/features'),
        ]);
        setPlans(p.plans || []);
        setFeatures((f.features || []).filter((x) => x.active !== false));
      } catch { /* selects degrade gracefully */ }
    })();
  }, [apiFetch]);

  // Open the create modal when the Leads view hands us a prefill.
  useEffect(() => {
    if (prefill) {
      setEditing('new');
      onPrefillConsumed?.();
    }
  }, [prefill, onPrefillConsumed]);

  // ?lead=<enquiryId> deep link — scope the list to that lead's quotations.
  useEffect(() => {
    setFilters((f) => ({ ...f, enquiryId: leadFilter || '' }));
  }, [leadFilter]);

  // ?quotation=<id> deep link — open the record directly.
  useEffect(() => {
    if (focusQuotationId) void openDetail(focusQuotationId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusQuotationId]);

  const act = async (id: string, action: string, extra?: Record<string, unknown>) => {
    setError('');
    try {
      if (action === 'convert') {
        const data = await apiFetch<{ subscriptionId: string }>(`/api/admin/saas/quotations/${id}/convert`, {
          method: 'POST',
          body: JSON.stringify(extra || {}),
        });
        toast.success(`Converted to subscription ${data.subscriptionId}`);
      } else {
        await apiFetch(`/api/admin/saas/quotations/${id}/status`, {
          method: 'POST',
          body: JSON.stringify({ action }),
        });
      }
      await load();
      if (detail?.id === id) {
        const d = await apiFetch<{ quotation: QuotationRow }>(`/api/admin/saas/quotations/${id}`);
        setDetail(d.quotation);
      }
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const duplicate = async (id: string) => {
    try {
      await apiFetch(`/api/admin/saas/quotations/${id}/duplicate`, { method: 'POST' });
      toast.success('Quotation duplicated as a new draft.');
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      await apiFetch(`/api/admin/saas/quotations/${deleting.id}`, { method: 'DELETE' });
      toast.success(`Quotation ${deleting.quotationNumber} deleted.`);
      setDeleting(null);
      if (detail?.id === deleting.id) setDetail(null);
      await load();
    } catch (e) {
      toast.error((e as Error).message || 'Failed to delete quotation.');
    } finally {
      setDeleteBusy(false);
    }
  };

  const summary = useMemo(() => {
    const s = { draft: 0, sent: 0, accepted: 0, converted: 0 };
    for (const r of rows) {
      if (r.status in s) (s as Record<string, number>)[r.status]++;
    }
    return s;
  }, [rows]);

  const openDetail = async (id: string) => {
    try {
      const d = await apiFetch<{ quotation: QuotationRow }>(`/api/admin/saas/quotations/${id}`);
      setDetail(d.quotation);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          ['Draft', summary.draft],
          ['Sent', summary.sent],
          ['Accepted', summary.accepted],
          ['Converted', summary.converted],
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
              {['draft', 'sent', 'accepted', 'rejected', 'expired', 'converted'].map((s) => (
                <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelCls}>Plan</label>
            <select className={inputCls + ' w-40'} value={filters.planId} onChange={(e) => setFilters({ ...filters, planId: e.target.value })}>
              <option value="">All plans</option>
              {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <div className="flex-1 min-w-48">
            <label className={labelCls}>Search</label>
            <input
              className={inputCls}
              placeholder="Quotation #, client, company, email, phone…"
              value={filters.q}
              onChange={(e) => setFilters({ ...filters, q: e.target.value })}
            />
          </div>
          <button className={btnPrimary} onClick={() => setEditing('new')}>
            <FileText className="w-4 h-4" /> New Quotation
          </button>
        </div>
        {filters.enquiryId && (
          <p className="text-xs text-slate-500 mt-2">
            Filtered by linked lead <span className="font-mono">{filters.enquiryId}</span>{' '}
            <button className="text-sky-600 hover:underline" onClick={() => setFilters({ ...filters, enquiryId: '' })}>clear</button>
          </p>
        )}
        {error && <p className="text-xs text-red-600 mt-2">{error}</p>}
      </div>

      <div className={cardCls + ' overflow-hidden'}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400 border-b border-slate-100">
                <th className="px-4 py-2.5 font-medium">Quotation</th>
                <th className="px-4 py-2.5 font-medium">Client</th>
                <th className="px-4 py-2.5 font-medium">Plan</th>
                <th className="px-4 py-2.5 font-medium">Final Amount</th>
                <th className="px-4 py-2.5 font-medium">Valid Until</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">Loading…</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">No quotations yet. Create one to quote a custom plan.</td></tr>
              ) : rows.map((r) => (
                <tr key={r.id} className="border-b border-slate-50 last:border-0 hover:bg-slate-50/50 cursor-pointer" onClick={() => void openDetail(r.id)}>
                  <td className="px-4 py-2.5 font-mono text-xs font-semibold text-slate-800">{r.quotationNumber}</td>
                  <td className="px-4 py-2.5">
                    <div className="font-medium text-slate-800">{r.clientName}</div>
                    <div className="text-[11px] text-slate-400">{r.companyName || r.email || r.phone || '—'}</div>
                  </td>
                  <td className="px-4 py-2.5 text-slate-700">
                    {r.planName || 'Custom'}
                    <span className="text-slate-400 text-xs"> · {INTERVAL_LABELS[r.billingInterval || 'monthly']}</span>
                  </td>
                  <td className="px-4 py-2.5 font-semibold text-slate-800">{inr(r.totals?.finalAmountPaise)}</td>
                  <td className="px-4 py-2.5 text-slate-600 text-xs">{fmtDate(r.validUntil)}</td>
                  <td className="px-4 py-2.5"><Badge tone={STATUS_TONE[r.status] || 'slate'}>{r.status}</Badge></td>
                  <td className="px-4 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                    <div className="flex justify-end gap-1.5">
                      {r.status === 'draft' && <button className={btnGhost} onClick={() => setEditing(r)}>Edit</button>}
                      <button className={btnGhost} onClick={() => void duplicate(r.id)} title="Duplicate"><Copy className="w-3.5 h-3.5" /></button>
                      {r.status === 'draft' && (
                        <button
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 bg-white text-xs font-medium text-red-600 hover:bg-red-50 cursor-pointer disabled:opacity-50"
                          onClick={() => setDeleting(r)}
                          title="Delete draft quotation"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <AnimatePresence>
        {editing && (
          <QuotationFormModal
            key={editing === 'new' ? 'new' : editing.id}
            apiFetch={apiFetch}
            plans={plans}
            features={features}
            quotation={editing === 'new' ? null : editing}
            prefill={editing === 'new' ? prefill || undefined : undefined}
            onClose={() => setEditing(null)}
            onSaved={async () => { setEditing(null); await load(); }}
          />
        )}
      </AnimatePresence>

      <ConfirmDeleteModal
        open={Boolean(deleting)}
        title="Delete Quotation"
        itemName={deleting ? `${deleting.quotationNumber} — ${deleting.clientName}` : undefined}
        description="This permanently deletes the draft quotation. Only draft quotations can be deleted — sent, accepted, or converted quotations are preserved as business records. This cannot be undone."
        confirmLabel="Delete Quotation"
        deleting={deleteBusy}
        onCancel={() => setDeleting(null)}
        onConfirm={confirmDelete}
      />

      <AnimatePresence>
        {detail && (
          <QuotationDetailModal
            key={detail.id}
            quotation={detail}
          plans={plans}
          features={features}
          apiFetch={apiFetch}
          onOpenVendor={onOpenVendor}
          onOpenEnquiry={onOpenEnquiry}
          onNavigate={onNavigate}
          onClose={() => setDetail(null)}
          onAction={(action) => void act(detail.id, action)}
          onConvert={(vendorId, couponCode) => void act(detail.id, 'convert', { ...(vendorId ? { vendorId } : {}), ...(couponCode ? { couponCode } : {}) })}
            onChanged={async () => {
              const d = await apiFetch<{ quotation: QuotationRow }>(`/api/admin/saas/quotations/${detail.id}`);
              setDetail(d.quotation);
              await load();
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

// =========================================================================
// Create / edit form
// =========================================================================
function QuotationFormModal({ apiFetch, plans, features, quotation, prefill, onClose, onSaved }: {
  apiFetch: ReturnType<typeof useAuth>['apiFetch'];
  plans: SubscriptionPlan[];
  features: FeatureDefinition[];
  quotation: Quotation | null;
  prefill?: QuotationInput;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}) {
  const isEdit = Boolean(quotation);
  const [form, setForm] = useState<QuotationInput>(() => ({
    clientName: prefill?.clientName || quotation?.clientName || '',
    companyName: prefill?.companyName || quotation?.companyName || '',
    email: prefill?.email || quotation?.email || '',
    phone: prefill?.phone || quotation?.phone || '',
    enquiryId: prefill?.enquiryId || quotation?.enquiryId,
    vendorId: prefill?.vendorId || quotation?.vendorId,
    basePlanId: prefill?.basePlanId || quotation?.basePlanId || plans[0]?.id,
    billingInterval: prefill?.billingInterval || quotation?.billingInterval || 'monthly',
    customBaseAmountPaise: prefill?.customBaseAmountPaise ?? quotation?.customBaseAmountPaise,
    customFeatures: prefill?.customFeatures || quotation?.customFeatures || [],
    customLimits: prefill?.customLimits || quotation?.customLimits || [],
    setupFeePaise: prefill?.setupFeePaise ?? quotation?.setupFeePaise ?? 0,
    discountType: prefill?.discountType || quotation?.discountType || 'none',
    discountValue: prefill?.discountValue ?? quotation?.discountValue ?? 0,
    serviceChargePercent: prefill?.serviceChargePercent ?? quotation?.serviceChargePercent ?? 0,
    taxRatePercent: prefill?.taxRatePercent ?? quotation?.taxRatePercent ?? 0,
    validDays: prefill?.validDays ?? quotation?.validDays ?? 30,
    termsAndConditions: prefill?.termsAndConditions || quotation?.termsAndConditions || '',
    notes: prefill?.notes || quotation?.notes || '',
  }));
  const [vendors, setVendors] = useState<{ id: string; name?: string }[]>([]);
  const [enquiries, setEnquiries] = useState<DemoEnquiry[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    void (async () => {
      try {
        const [v, e] = await Promise.all([
          apiFetch<{ vendors: { id: string; settings?: { restaurantName?: string } }[] }>('/api/admin/vendors'),
          apiFetch<{ enquiries: DemoEnquiry[] }>('/api/admin/saas/enquiries?page=1&pageSize=100'),
        ]);
        setVendors((v.vendors || []).map((x) => ({ id: x.id, name: x.settings?.restaurantName })));
        setEnquiries(e.enquiries || []);
      } catch { /* optional selects */ }
    })();
  }, [apiFetch]);

  const plan = plans.find((p) => p.id === form.basePlanId);
  const planPrice = plan?.prices?.[form.billingInterval || 'monthly'];

  const set = <K extends keyof QuotationInput>(k: K, v: QuotationInput[K]) => setForm((f) => ({ ...f, [k]: v }));

  // Money fields are edited in RUPEES for UX; stored as paise.
  const [setupRupees, setSetupRupees] = useState(String((form.setupFeePaise || 0) / 100));
  const [discountRupees, setDiscountRupees] = useState(form.discountType === 'fixed' ? String((form.discountValue || 0) / 100) : '');
  const [baseRupees, setBaseRupees] = useState(form.customBaseAmountPaise !== undefined ? String(form.customBaseAmountPaise / 100) : '');

  const payload = (): QuotationInput => ({
    ...form,
    customBaseAmountPaise: baseRupees === '' ? undefined : Math.round(Number(baseRupees) * 100),
    setupFeePaise: Math.round(Number(setupRupees || 0) * 100),
    discountValue: form.discountType === 'fixed'
      ? Math.round(Number(discountRupees || 0) * 100)
      : Math.round(Number(form.discountValue || 0)),
  });

  // Preview mirrors the server formula using the same paise payload.
  const totals = useMemo(() => previewTotals(payload(), planPrice), [form, baseRupees, setupRupees, discountRupees, planPrice]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const p = payload();
      if (isEdit && quotation) {
        await apiFetch(`/api/admin/saas/quotations/${quotation.id}`, { method: 'PATCH', body: JSON.stringify(p) });
      } else {
        await apiFetch('/api/admin/saas/quotations', { method: 'POST', body: JSON.stringify(p) });
      }
      await onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const limitKeys = useMemo(() => {
    const s = new Set<string>();
    for (const f of features) if (f.limitKey) s.add(f.limitKey);
    return [...s];
  }, [features]);

  return (
    <Modal onClose={onClose} panelClassName="max-w-3xl max-h-[92vh] overflow-y-auto p-6" ariaLabel={isEdit ? `Edit quotation ${quotation?.quotationNumber}` : 'New quotation'}>
        <div className="flex items-start justify-between mb-4">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-950">{isEdit ? `Edit ${quotation?.quotationNumber}` : 'New Quotation'}</h2>
            <p className="text-xs text-slate-500 mt-0.5">All amounts verified server-side in integer paise — the preview below is indicative only.</p>
          </div>
          <button className={btnGhost} onClick={onClose}><X className="w-4 h-4" /></button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>Linked lead (optional)</label>
            <select className={inputCls} value={form.enquiryId || ''} onChange={(e) => set('enquiryId', e.target.value || undefined)}>
              <option value="">None — manual quotation</option>
              {enquiries.map((enq) => (
                <option key={enq.id} value={enq.id}>{enq.restaurantName} — {enq.name} ({enq.status})</option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelCls}>Existing customer (optional)</label>
            <select className={inputCls} value={form.vendorId || ''} onChange={(e) => set('vendorId', e.target.value || undefined)}>
              <option value="">None</option>
              {vendors.map((v) => <option key={v.id} value={v.id}>{v.name || v.id}</option>)}
            </select>
          </div>
          <div><label className={labelCls}>Client name *</label><input className={inputCls} value={form.clientName} onChange={(e) => set('clientName', e.target.value)} /></div>
          <div><label className={labelCls}>Company</label><input className={inputCls} value={form.companyName || ''} onChange={(e) => set('companyName', e.target.value)} /></div>
          <div><label className={labelCls}>Email</label><input className={inputCls} value={form.email || ''} onChange={(e) => set('email', e.target.value)} /></div>
          <div><label className={labelCls}>Phone</label><input className={inputCls} value={form.phone || ''} onChange={(e) => set('phone', e.target.value)} /></div>
          <div>
            <label className={labelCls}>Base plan</label>
            <select className={inputCls} value={form.basePlanId || ''} onChange={(e) => set('basePlanId', e.target.value || undefined)}>
              <option value="">No base plan (custom pricing)</option>
              {plans.filter((p) => !p.archived).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Billing interval</label>
            <select className={inputCls} value={form.billingInterval} onChange={(e) => set('billingInterval', e.target.value as BillingInterval)}>
              {(['monthly', 'quarterly', 'half_yearly', 'annual'] as const).map((i) => (
                <option key={i} value={i}>{INTERVAL_LABELS[i]}{planPrice !== undefined ? ` — ₹${planPrice}` : ''}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelCls}>Custom base price (₹, overrides plan price)</label>
            <input className={inputCls} type="number" min={0} value={baseRupees} onChange={(e) => setBaseRupees(e.target.value)} placeholder={planPrice !== undefined ? `Plan price ₹${planPrice}` : '0'} />
          </div>
          <div>
            <label className={labelCls}>Setup fee (₹)</label>
            <input className={inputCls} type="number" min={0} value={setupRupees} onChange={(e) => setSetupRupees(e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Discount type</label>
            <select className={inputCls} value={form.discountType} onChange={(e) => set('discountType', e.target.value as QuotationInput['discountType'])}>
              <option value="none">None</option>
              <option value="fixed">Fixed amount (₹)</option>
              <option value="percent">Percentage (%)</option>
            </select>
          </div>
          {form.discountType === 'fixed' ? (
            <div><label className={labelCls}>Discount amount (₹)</label><input className={inputCls} type="number" min={0} value={discountRupees} onChange={(e) => setDiscountRupees(e.target.value)} /></div>
          ) : form.discountType === 'percent' ? (
            <div><label className={labelCls}>Discount (%)</label><input className={inputCls} type="number" min={0} max={100} value={form.discountValue || 0} onChange={(e) => set('discountValue', Number(e.target.value))} /></div>
          ) : <div />}
          <div><label className={labelCls}>Service charge (%)</label><input className={inputCls} type="number" min={0} max={100} value={form.serviceChargePercent || 0} onChange={(e) => set('serviceChargePercent', Number(e.target.value))} /></div>
          <div><label className={labelCls}>Tax rate (%)</label><input className={inputCls} type="number" min={0} max={100} value={form.taxRatePercent || 0} onChange={(e) => set('taxRatePercent', Number(e.target.value))} /></div>
          <div><label className={labelCls}>Validity (days)</label><input className={inputCls} type="number" min={1} max={365} value={form.validDays ?? 30} onChange={(e) => set('validDays', Number(e.target.value))} /></div>
          <div className="md:col-span-2"><label className={labelCls}>Terms & conditions</label><textarea className={inputCls + ' min-h-20'} value={form.termsAndConditions || ''} onChange={(e) => set('termsAndConditions', e.target.value)} placeholder="Payment terms, SLA, renewal terms…" /></div>
          <div className="md:col-span-2"><label className={labelCls}>Internal notes</label><input className={inputCls} value={form.notes || ''} onChange={(e) => set('notes', e.target.value)} /></div>
        </div>

        {/* Custom features & limits */}
        <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className={cardCls + ' p-4'}>
            <h3 className="text-sm font-semibold text-slate-900 mb-2">Custom feature overrides</h3>
            <p className="text-[11px] text-slate-400 mb-2">Applied on top of the base plan when converted.</p>
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {(form.customFeatures || []).map((cf, i) => (
                <div key={i} className="flex items-center gap-2 text-xs">
                  <span className="flex-1 truncate">{cf.featureKey}</span>
                  <select className="border border-slate-200 rounded px-1.5 py-1" value={cf.enabled ? 'on' : 'off'} onChange={(e) => {
                    const next = [...(form.customFeatures || [])];
                    next[i] = { ...cf, enabled: e.target.value === 'on' };
                    set('customFeatures', next);
                  }}>
                    <option value="on">Enabled</option><option value="off">Disabled</option>
                  </select>
                  <input className="w-20 border border-slate-200 rounded px-1.5 py-1" placeholder="limit" value={cf.limit === 'unlimited' ? 'unlimited' : cf.limit ?? ''} onChange={(e) => {
                    const next = [...(form.customFeatures || [])];
                    const v = e.target.value;
                    next[i] = { ...cf, limit: v === '' ? undefined : v === 'unlimited' ? 'unlimited' : Math.max(0, Math.floor(Number(v) || 0)) };
                    set('customFeatures', next);
                  }} />
                  <button className="text-slate-400 hover:text-red-500" onClick={() => set('customFeatures', (form.customFeatures || []).filter((_, j) => j !== i))}><X className="w-3.5 h-3.5" /></button>
                </div>
              ))}
              <select className={inputCls} value="" onChange={(e) => {
                if (!e.target.value) return;
                set('customFeatures', [...(form.customFeatures || []), { featureKey: e.target.value, enabled: true }]);
              }}>
                <option value="">+ Add feature override…</option>
                {features.filter((f) => !(form.customFeatures || []).some((c) => c.featureKey === f.key)).map((f) => (
                  <option key={f.key} value={f.key}>{f.name}</option>
                ))}
              </select>
            </div>
          </div>
          <div className={cardCls + ' p-4'}>
            <h3 className="text-sm font-semibold text-slate-900 mb-2">Custom limits</h3>
            <p className="text-[11px] text-slate-400 mb-2">Numeric caps applied as subscription limit overrides.</p>
            <div className="space-y-2">
              {(form.customLimits || []).map((cl, i) => (
                <div key={i} className="flex items-center gap-2 text-xs">
                  <span className="flex-1 truncate">{cl.limitKey}</span>
                  <input className="w-24 border border-slate-200 rounded px-1.5 py-1" placeholder="limit" value={cl.limit === 'unlimited' ? 'unlimited' : cl.limit ?? ''} onChange={(e) => {
                    const next = [...(form.customLimits || [])];
                    const v = e.target.value;
                    next[i] = { ...cl, limit: v === '' ? 'unlimited' : v === 'unlimited' ? 'unlimited' : Math.max(0, Math.floor(Number(v) || 0)) };
                    set('customLimits', next);
                  }} />
                  <button className="text-slate-400 hover:text-red-500" onClick={() => set('customLimits', (form.customLimits || []).filter((_, j) => j !== i))}><X className="w-3.5 h-3.5" /></button>
                </div>
              ))}
              <select className={inputCls} value="" onChange={(e) => {
                if (!e.target.value) return;
                set('customLimits', [...(form.customLimits || []), { limitKey: e.target.value, limit: 'unlimited' }]);
              }}>
                <option value="">+ Add limit override…</option>
                {limitKeys.filter((k) => !(form.customLimits || []).some((c) => c.limitKey === k)).map((k) => (
                  <option key={k} value={k}>{k.replace(/_/g, ' ')}</option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Price breakdown preview */}
        <div className={cardCls + ' p-4 mt-4'}>
          <h3 className="text-sm font-semibold text-slate-900 mb-2">Price breakdown (preview)</h3>
          <div className="text-sm space-y-1">
            <div className="flex justify-between"><span className="text-slate-500">Base ({plan?.name || 'custom'}{form.billingInterval ? ` · ${INTERVAL_LABELS[form.billingInterval]}` : ''})</span><span>{inr(totals.base)}</span></div>
            <div className="flex justify-between"><span className="text-slate-500">Discount{form.discountType === 'percent' ? ` (${form.discountValue}%)` : ''}</span><span className="text-red-600">−{inr(totals.discount)}</span></div>
            <div className="flex justify-between"><span className="text-slate-500">Setup fee</span><span>{inr(totals.setup)}</span></div>
            <div className="flex justify-between"><span className="text-slate-500">Service charge ({form.serviceChargePercent || 0}%)</span><span>{inr(totals.service)}</span></div>
            <div className="flex justify-between"><span className="text-slate-500">Tax ({form.taxRatePercent || 0}%)</span><span>{inr(totals.tax)}</span></div>
            <div className="flex justify-between font-bold text-slate-900 border-t border-slate-100 pt-1.5"><span>Final payable</span><span>{inr(totals.final)}</span></div>
          </div>
        </div>

        {error && <p className="text-xs text-red-600 mt-3">{error}</p>}
        <div className="flex justify-end gap-2 mt-5">
          <button className={btnGhost} onClick={onClose}>Cancel</button>
          <button className={btnPrimary} onClick={() => void save()} disabled={saving || !form.clientName.trim()}>
            {saving ? 'Saving…' : isEdit ? 'Save changes' : 'Create quotation'}
          </button>
        </div>
    </Modal>
  );
}

// =========================================================================
// Detail + print view
// =========================================================================
function QuotationDetailModal({ quotation, plans, features, apiFetch, onOpenVendor, onOpenEnquiry, onNavigate, onClose, onAction, onConvert, onChanged }: {
  quotation: QuotationRow;
  plans: SubscriptionPlan[];
  features: FeatureDefinition[];
  apiFetch: ReturnType<typeof useAuth>['apiFetch'];
  onOpenVendor?: (vendorId: string) => void;
  onOpenEnquiry?: (enquiryId: string) => void;
  onNavigate?: NavigateFn;
  onClose: () => void;
  onAction: (action: string) => void;
  onConvert: (vendorId?: string, couponCode?: string) => void;
  onChanged: () => Promise<void>;
}) {
  const [vendors, setVendors] = useState<{ id: string; name?: string }[]>([]);
  const [convertVendor, setConvertVendor] = useState('');
  const [convertCoupon, setConvertCoupon] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const v = await apiFetch<{ vendors: { id: string; settings?: { restaurantName?: string } }[] }>('/api/admin/vendors');
        setVendors((v.vendors || []).map((x) => ({ id: x.id, name: x.settings?.restaurantName })));
      } catch { /* optional */ }
    })();
  }, [apiFetch]);

  const plan = plans.find((p) => p.id === quotation.basePlanId);
  const featureName = (key: string) => features.find((f) => f.key === key)?.name || key.replace(/_/g, ' ');
  const t = quotation.totals;
  const snap = quotation.acceptedSnapshot as Record<string, unknown> | undefined;
  const snapTotals = snap?.totals as Record<string, number> | undefined;

  const doAction = async (action: string) => {
    setBusy(true);
    try { onAction(action); } finally { setBusy(false); }
  };

  return (
    <Modal onClose={onClose} panelClassName="max-w-3xl max-h-[92vh] overflow-y-auto" ariaLabel={`Quotation ${quotation.quotationNumber}`}>
      <style>{`@media print {
        body * { visibility: hidden !important; }
        .quote-print, .quote-print * { visibility: visible !important; }
        .quote-print { position: fixed !important; inset: 0 !important; width: 100% !important; max-height: none !important; overflow: visible !important; box-shadow: none !important; border: none !important; }
        .no-print { display: none !important; }
      }`}</style>
        {/* Action bar — hidden in print */}
        <div className="no-print flex items-center justify-between p-4 border-b border-slate-100">
          <h2 className="font-display text-lg font-bold text-slate-950">{quotation.quotationNumber}</h2>
          <div className="flex gap-1.5 flex-wrap justify-end items-center">
            {/* Cross-record navigation (Phase 10) — no-print admin shortcuts */}
            <span className="no-print inline-flex gap-1.5 flex-wrap">
              {quotation.enquiryId && onOpenEnquiry && (
                <button className={btnGhost} onClick={() => onOpenEnquiry(quotation.enquiryId!)}>Open lead</button>
              )}
              {quotation.vendorId && onOpenVendor && (
                <button className={btnGhost} onClick={() => onOpenVendor(quotation.vendorId!)}>Vendor 360</button>
              )}
              {quotation.convertedSubscriptionId && onNavigate && (
                <button className={btnGhost} onClick={() => onNavigate('subscriptions')}>Subscription</button>
              )}
              {quotation.convertedSubscriptionId && onNavigate && (
                <button className={btnGhost} onClick={() => onNavigate('revenue')}>Payments</button>
              )}
            </span>
            <button className={btnGhost} onClick={() => window.print()}><Printer className="w-3.5 h-3.5" /> Print / PDF</button>
            {quotation.status === 'draft' && <button className={btnGhost} onClick={() => void doAction('send')} disabled={busy}><Send className="w-3.5 h-3.5" /> Mark sent</button>}
            {quotation.status === 'sent' && <>
              <button className={btnGhost} onClick={() => void doAction('accept')} disabled={busy}><Check className="w-3.5 h-3.5" /> Accept</button>
              <button className={btnGhost} onClick={() => void doAction('reject')} disabled={busy}>Reject</button>
              <button className={btnGhost} onClick={() => void doAction('reopen')} disabled={busy}>Back to draft</button>
            </>}
            {quotation.status === 'accepted' && (
              <>
                <select className={inputCls + ' !w-auto py-1.5'} value={convertVendor} onChange={(e) => setConvertVendor(e.target.value)}>
                  <option value="">Convert → customer…</option>
                  {vendors.map((v) => <option key={v.id} value={v.id}>{v.name || v.id}</option>)}
                </select>
                <input className={inputCls + ' !w-28 py-1.5 uppercase'} placeholder="Coupon" value={convertCoupon} onChange={(e) => setConvertCoupon(e.target.value.toUpperCase())} title="Optional SaaS coupon code" />
              </>
            )}
            {quotation.status === 'accepted' && (
              <button className={btnPrimary} disabled={busy || !convertVendor} onClick={() => onConvert(convertVendor || undefined, convertCoupon.trim() || undefined)}>Convert to subscription</button>
            )}
            <button className={btnGhost} onClick={onClose}><X className="w-4 h-4" /></button>
          </div>
        </div>

        {/* Printable quotation document */}
        <div className="quote-print p-6 sm:p-10 bg-white">
          <div className="flex items-start justify-between border-b-2 border-slate-900 pb-5 mb-6">
            <div>
              <div className="font-display text-2xl font-bold text-slate-950">Datawyn Technologies</div>
              <div className="text-xs text-slate-500 mt-1">TableCraft — Restaurant OS &amp; SaaS Platform</div>
            </div>
            <div className="text-right">
              <div className="text-lg font-bold text-slate-900">QUOTATION</div>
              <div className="font-mono text-sm text-slate-600">{quotation.quotationNumber}</div>
              <div className="text-xs text-slate-500 mt-1">Issued: {fmtDate(quotation.createdAt)}</div>
              <div className="text-xs text-slate-500">Valid until: {fmtDate(quotation.validUntil)}</div>
              <Badge tone={STATUS_TONE[quotation.status] || 'slate'}>{quotation.status}</Badge>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-6 mb-6 text-sm">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400 mb-1">Prepared for</div>
              <div className="font-semibold text-slate-900">{quotation.clientName}</div>
              {quotation.companyName && <div className="text-slate-600">{quotation.companyName}</div>}
              {quotation.email && <div className="text-slate-600">{quotation.email}</div>}
              {quotation.phone && <div className="text-slate-600">{quotation.phone}</div>}
              {quotation.enquiryName && <div className="text-[11px] text-slate-400 mt-1">Lead: {quotation.enquiryName}</div>}
            </div>
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400 mb-1">Subscription</div>
              <div className="font-semibold text-slate-900">{plan?.name || 'Custom plan'}</div>
              <div className="text-slate-600">{INTERVAL_LABELS[quotation.billingInterval || 'monthly']} billing</div>
              {quotation.vendorName && <div className="text-[11px] text-slate-400 mt-1">Customer: {quotation.vendorName}</div>}
            </div>
          </div>

          {(quotation.customFeatures?.length || quotation.customLimits?.length) ? (
            <div className="mb-6">
              <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400 mb-2">Customizations</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                {(quotation.customFeatures || []).map((f, i) => (
                  <div key={`f${i}`} className="text-slate-700">• {featureName(f.featureKey)} — {f.enabled ? 'enabled' : 'disabled'}{f.limit !== undefined ? ` (limit: ${f.limit === 'unlimited' ? 'unlimited' : f.limit})` : ''}</div>
                ))}
                {(quotation.customLimits || []).map((l, i) => (
                  <div key={`l${i}`} className="text-slate-700">• {l.limitKey.replace(/_/g, ' ')} — {l.limit === 'unlimited' ? 'unlimited' : l.limit}</div>
                ))}
              </div>
            </div>
          ) : null}

          <table className="w-full text-sm mb-6">
            <tbody>
              <tr className="border-b border-slate-100"><td className="py-1.5 text-slate-500">Base amount{plan ? ` (${plan.name})` : ''}</td><td className="py-1.5 text-right font-medium">{inr(t.baseAmountPaise)}</td></tr>
              <tr className="border-b border-slate-100"><td className="py-1.5 text-slate-500">Discount{quotation.discountType === 'percent' ? ` (${quotation.discountValue}%)` : quotation.discountType === 'fixed' ? ' (fixed)' : ''}</td><td className="py-1.5 text-right text-red-600">−{inr(t.discountAmountPaise)}</td></tr>
              <tr className="border-b border-slate-100"><td className="py-1.5 text-slate-500">Setup fee</td><td className="py-1.5 text-right">{inr(t.setupFeePaise)}</td></tr>
              <tr className="border-b border-slate-100"><td className="py-1.5 text-slate-500">Service charges ({quotation.serviceChargePercent || 0}%)</td><td className="py-1.5 text-right">{inr(t.serviceChargesPaise)}</td></tr>
              <tr className="border-b border-slate-100"><td className="py-1.5 text-slate-500">Taxes ({quotation.taxRatePercent || 0}%)</td><td className="py-1.5 text-right">{inr(t.taxAmountPaise)}</td></tr>
              <tr><td className="py-2 font-bold text-slate-900">Final payable ({quotation.currency})</td><td className="py-2 text-right font-bold text-lg text-slate-950">{inr(t.finalAmountPaise)}</td></tr>
            </tbody>
          </table>

          {quotation.acceptedSnapshot && snapTotals && (
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-900 mb-4">
              Accepted {fmtDate(quotation.acceptedAt)} — frozen terms: final {inr(snapTotals.finalAmountPaise)}. This snapshot is preserved even if plans change later.
            </div>
          )}

          {quotation.termsAndConditions && (
            <div className="mb-4">
              <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400 mb-1">Terms &amp; conditions</div>
              <div className="text-xs text-slate-600 whitespace-pre-wrap">{quotation.termsAndConditions}</div>
            </div>
          )}
          {quotation.notes && (
            <div className="mb-4">
              <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400 mb-1">Notes</div>
              <div className="text-xs text-slate-600 whitespace-pre-wrap">{quotation.notes}</div>
            </div>
          )}

          <div className="border-t border-slate-200 pt-4 text-[11px] text-slate-400 flex justify-between">
            <span>Datawyn Technologies · TableCraft</span>
            <span>This is a computer-generated quotation and does not require a signature.</span>
          </div>
        </div>
    </Modal>
  );
}
