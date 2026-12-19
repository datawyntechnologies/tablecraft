import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Archive,
  BarChart3,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Inbox,
  IndianRupee,
  Layers,
  Package,
  Pencil,
  Plus,
  Save,
  Search,
  Tag,
  TicketPercent,
  Trash2,
  TrendingUp,
  UserCheck,
  X,
} from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { useSearchParams } from 'react-router-dom';
import AdminLayout from './AdminLayout';
import QuotationsTab from './QuotationsTab';
import SaasCouponsTab from './SaasCouponsTab';
import SaasRevenueTab from './SaasRevenueTab';
import CommandCenterTab, { Vendor360Drawer } from './CommandCenterTab';
import SaasOperationsTab from './SaasOperationsTab';
import { ConfirmDeleteModal } from '../components/ConfirmDeleteModal';
import { Modal } from '../components/Modal';
import { useToast } from '../components/Toast';
import { useAuth } from '../context/AuthContext';
import { apiUrl } from '../api';
import { FEATURE_CATEGORIES, LEAD_SOURCES, SIDEBAR_MODULES } from '../shared/types';
import type {
  BillingInterval,
  DemoEnquiry,
  DemoEnquiryStatus,
  DemoSubscriptionInfo,
  FeatureCategoryKey,
  FeatureDefinition,
  LandingPageContentSettings,
  LeadSource,
  PlanFeatureAssignment,
  PlanRecommendation,
  PricingVisibilitySettings,
  QuotationInput,
  SaasNotification,
  SaasSettings,
  SidebarModuleKey,
  SubscriptionHistoryEntry,
  SubscriptionPlan,
  SubscriptionPlanPricing,
  SubscriptionStatus,
  VendorSubscription,
} from '../shared/types';

// ---------------------------------------------------------------------------
// Shared bits
// ---------------------------------------------------------------------------
const inputCls =
  'w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400';
const labelCls = 'block text-xs font-medium text-slate-600 mb-1';
const btnPrimary =
  'inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-950 hover:bg-slate-800 text-white text-sm font-medium cursor-pointer disabled:opacity-50';
const btnGhost =
  'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer';
const cardCls = 'bg-white rounded-2xl border border-slate-200 shadow-sm';

function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex items-start gap-3 py-2 cursor-pointer">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`mt-0.5 relative w-9 h-5 rounded-full transition-colors ${checked ? 'bg-emerald-500' : 'bg-slate-300'}`}
      >
        <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-4' : 'translate-x-0.5'}`} />
      </button>
      <span>
        <span className="block text-sm font-medium text-slate-800">{label}</span>
        {hint && <span className="block text-xs text-slate-500">{hint}</span>}
      </span>
    </label>
  );
}

function Badge({ children, tone = 'slate' }: { children: React.ReactNode; tone?: 'slate' | 'green' | 'amber' | 'red' | 'blue' | 'violet' }) {
  const tones: Record<string, string> = {
    slate: 'bg-slate-100 text-slate-700',
    green: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    amber: 'bg-amber-50 text-amber-700 border-amber-200',
    red: 'bg-red-50 text-red-700 border-red-200',
    blue: 'bg-sky-50 text-sky-700 border-sky-200',
    violet: 'bg-violet-50 text-violet-700 border-violet-200',
  };
  return <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border ${tones[tone]}`}>{children}</span>;
}

function statusTone(s: string): 'slate' | 'green' | 'amber' | 'red' | 'blue' | 'violet' {
  switch (s) {
    case 'active': case 'converted': case 'demo_completed': case 'paid': return 'green';
    case 'trial': case 'demo_scheduled': case 'contacted': case 'new': return 'blue';
    case 'expired': case 'suspended': case 'cancelled': case 'rejected': case 'not_interested': return 'red';
    default: return 'amber';
  }
}

function fmtDate(iso?: string) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function fmtMoney(v?: number, currency = '₹') {
  if (v === undefined || v === null) return '—';
  return `${currency} ${Number(v).toLocaleString('en-IN')}`;
}

const INTERVALS: { key: BillingInterval; label: string }[] = [
  { key: 'monthly', label: 'Monthly' },
  { key: 'quarterly', label: 'Quarterly' },
  { key: 'half_yearly', label: 'Half-Yearly' },
  { key: 'annual', label: 'Annual' },
  { key: 'one_time', label: 'One-Time' },
];

const ENQUIRY_STATUSES: DemoEnquiryStatus[] = [
  'new', 'contacted', 'demo_scheduled', 'demo_completed', 'converted', 'not_interested', 'rejected',
];

const SUB_STATUSES: SubscriptionStatus[] = ['trial', 'active', 'expired', 'suspended', 'cancelled'];

// ---------------------------------------------------------------------------
// Page shell with tabs
// ---------------------------------------------------------------------------
export type TabKey = 'overview' | 'plans' | 'features' | 'pricing' | 'enquiries' | 'demos' | 'subscriptions' | 'usage' | 'suggestions' | 'quotations' | 'coupons' | 'revenue' | 'history' | 'operations';
const VALID_TABS = new Set<TabKey>(['overview', 'plans', 'features', 'pricing', 'enquiries', 'demos', 'subscriptions', 'usage', 'suggestions', 'quotations', 'coupons', 'revenue', 'history', 'operations']);

/** Cross-record navigation: switches tab and optionally deep-links a record via URL params. */
export type NavigateFn = (tab: TabKey, params?: Record<string, string>) => void;

export default function AdminSaasPage() {
  const { apiFetch } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const vendorParam = searchParams.get('vendor');
  const enquiryParam = searchParams.get('enquiry');
  const quotationParam = searchParams.get('quotation');
  const leadParam = searchParams.get('lead');
  const [tab, setTab] = useState<TabKey>(() => {
    return tabParam && VALID_TABS.has(tabParam as TabKey) ? (tabParam as TabKey) : 'overview';
  });
  const [vendor360, setVendor360] = useState<string | null>(null);
  const [quotationPrefill, setQuotationPrefill] = useState<QuotationInput | null>(null);
  const [overview, setOverview] = useState<{ plans: number; features: number; newEnquiries: number; activeSubscriptions: number; totalVendors: number } | null>(null);

  // Keep the URL in sync so refresh / shared links restore tab + record context.
  useEffect(() => {
    if (tabParam && VALID_TABS.has(tabParam as TabKey) && tabParam !== tab) setTab(tabParam as TabKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabParam]);
  useEffect(() => { setVendor360(vendorParam); }, [vendorParam]);

  const go: NavigateFn = useCallback((t, params) => {
    setTab(t);
    setSearchParams({ tab: t, ...(params || {}) }, { replace: false });
  }, [setSearchParams]);

  const openVendor360 = useCallback((vendorId: string) => {
    setVendor360(vendorId);
    setSearchParams((prev) => {
      const p = new URLSearchParams(prev);
      p.set('vendor', vendorId);
      return p;
    });
  }, [setSearchParams]);

  const closeVendor360 = useCallback(() => {
    setVendor360(null);
    setSearchParams((prev) => {
      const p = new URLSearchParams(prev);
      p.delete('vendor');
      return p;
    });
  }, [setSearchParams]);

  const loadOverview = useCallback(async () => {
    try {
      const data = await apiFetch<{ overview: typeof overview }>('/api/admin/saas/overview');
      setOverview(data.overview);
    } catch { /* ignore */ }
  }, [apiFetch]);

  useEffect(() => { void loadOverview(); }, [loadOverview]);

  const tabs: { key: TabKey; label: string; icon: React.ReactNode }[] = [
    { key: 'overview', label: 'Overview', icon: <BarChart3 className="w-4 h-4" /> },
    { key: 'plans', label: 'Subscription Plans', icon: <Package className="w-4 h-4" /> },
    { key: 'features', label: 'Feature Management', icon: <Layers className="w-4 h-4" /> },
    { key: 'pricing', label: 'Pricing & Sales', icon: <Tag className="w-4 h-4" /> },
    { key: 'enquiries', label: 'Demo Enquiries', icon: <Inbox className="w-4 h-4" /> },
    { key: 'demos', label: 'Demo Accounts', icon: <Clock className="w-4 h-4" /> },
    { key: 'subscriptions', label: 'Vendor Subscriptions', icon: <UserCheck className="w-4 h-4" /> },
    { key: 'usage', label: 'Usage Analytics', icon: <BarChart3 className="w-4 h-4" /> },
    { key: 'suggestions', label: 'Upgrade Suggestions', icon: <TrendingUp className="w-4 h-4" /> },
    { key: 'quotations', label: 'Quotations', icon: <FileText className="w-4 h-4" /> },
    { key: 'coupons', label: 'Coupons', icon: <TicketPercent className="w-4 h-4" /> },
    { key: 'revenue', label: 'Revenue', icon: <IndianRupee className="w-4 h-4" /> },
    { key: 'history', label: 'Subscription History', icon: <FileSpreadsheet className="w-4 h-4" /> },
    { key: 'operations', label: 'Operations', icon: <Activity className="w-4 h-4" /> },
  ];

  return (
    <AdminLayout title="SaaS & Billing">
      <div className="space-y-5">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-950">SaaS &amp; Subscription Management</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Plans, features, pricing visibility, demo enquiries and vendor subscriptions.
          </p>
        </div>

        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {tabs.map((t) => (
            <button
              key={t.key}
              onClick={() => go(t.key)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium whitespace-nowrap cursor-pointer transition-colors ${
                tab === t.key ? 'bg-slate-950 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              {t.icon}
              {t.label}
              {t.key === 'enquiries' && overview?.newEnquiries ? (
                <span className="ml-1 px-1.5 py-0.5 rounded-full bg-amber-400 text-amber-950 text-[10px] font-bold">{overview.newEnquiries}</span>
              ) : null}
            </button>
          ))}
        </div>

        {tab === 'overview' && <CommandCenterTab apiFetch={apiFetch} onNavigate={go} onOpenVendor={openVendor360} />}
        {tab === 'plans' && <PlansTab apiFetch={apiFetch} />}
        {tab === 'features' && <FeaturesTab apiFetch={apiFetch} />}
        {tab === 'pricing' && <PricingTab apiFetch={apiFetch} />}
        {tab === 'enquiries' && (
          <EnquiriesTab
            apiFetch={apiFetch}
            onCreateQuotation={(enquiry) => {
              setQuotationPrefill({
                enquiryId: enquiry.id,
                clientName: enquiry.name,
                companyName: enquiry.restaurantName,
                email: enquiry.email,
                phone: enquiry.phone,
                basePlanId: enquiry.selectedPlanId || undefined,
              });
              go('quotations');
            }}
            onOpenVendor={openVendor360}
            onNavigate={go}
            focusEnquiryId={enquiryParam}
          />
        )}
        {tab === 'demos' && <DemosTab apiFetch={apiFetch} onOpenVendor={openVendor360} />}
        {tab === 'subscriptions' && <SubscriptionsTab apiFetch={apiFetch} onOpenVendor={openVendor360} />}
        {tab === 'usage' && <UsageTab apiFetch={apiFetch} onOpenVendor={openVendor360} />}
        {tab === 'suggestions' && <SuggestionsTab apiFetch={apiFetch} onOpenVendor={openVendor360} />}
        {tab === 'quotations' && (
          <QuotationsTab
            apiFetch={apiFetch}
            prefill={quotationPrefill}
            onPrefillConsumed={() => setQuotationPrefill(null)}
            onOpenVendor={openVendor360}
            onOpenEnquiry={(id) => go('enquiries', { enquiry: id })}
            onNavigate={go}
            focusQuotationId={quotationParam}
            leadFilter={leadParam}
          />
        )}
        {tab === 'coupons' && <SaasCouponsTab apiFetch={apiFetch} />}
        {tab === 'revenue' && <SaasRevenueTab apiFetch={apiFetch} />}
        {tab === 'history' && <HistoryTab apiFetch={apiFetch} />}
        {tab === 'operations' && <SaasOperationsTab apiFetch={apiFetch} onOpenVendor={openVendor360} onNavigate={go} />}
        <AnimatePresence>
          {vendor360 && <Vendor360Drawer key={vendor360} vendorId={vendor360} apiFetch={apiFetch} onClose={closeVendor360} onNavigate={go} onOpenQuotation={(id) => go('quotations', { quotation: id })} />}
        </AnimatePresence>
      </div>
    </AdminLayout>
  );
}

// ---------------------------------------------------------------------------
// Plans tab
// ---------------------------------------------------------------------------
function PlansTab({ apiFetch }: { apiFetch: ReturnType<typeof useAuth>['apiFetch'] }) {
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [features, setFeatures] = useState<FeatureDefinition[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<SubscriptionPlan | 'new' | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<SubscriptionPlan | null>(null);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [error, setError] = useState('');
  const toast = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [p, f] = await Promise.all([
        apiFetch<{ plans: SubscriptionPlan[] }>('/api/admin/saas/plans?includeArchived=1'),
        apiFetch<{ features: FeatureDefinition[] }>('/api/admin/saas/features'),
      ]);
      setPlans(p.plans);
      setFeatures(f.features);
    } catch (e) { setError((e as Error).message); }
    finally { setLoading(false); }
  }, [apiFetch]);

  useEffect(() => { void load(); }, [load]);

  const move = async (id: string, dir: -1 | 1) => {
    const sorted = [...plans].sort((a, b) => a.displayOrder - b.displayOrder);
    const idx = sorted.findIndex((p) => p.id === id);
    const swap = idx + dir;
    if (idx < 0 || swap < 0 || swap >= sorted.length) return;
    [sorted[idx], sorted[swap]] = [sorted[swap], sorted[idx]];
    setPlans(sorted);
    await apiFetch('/api/admin/saas/plans/order', { method: 'PUT', body: JSON.stringify({ ids: sorted.map((p) => p.id) }) });
  };

  const confirmArchive = async () => {
    if (!archiveTarget) return;
    setArchiveBusy(true);
    try {
      await apiFetch(`/api/admin/saas/plans/${archiveTarget.id}`, { method: 'DELETE' });
      toast.success(`Plan "${archiveTarget.name}" archived.`);
      setArchiveTarget(null);
      void load();
    } catch (e) {
      toast.error((e as Error).message || 'Failed to archive plan.');
    } finally {
      setArchiveBusy(false);
    }
  };

  const duplicate = async (p: SubscriptionPlan) => {
    await apiFetch(`/api/admin/saas/plans/${p.id}/duplicate`, { method: 'POST' });
    void load();
  };

  const quickToggle = async (p: SubscriptionPlan, patch: Partial<SubscriptionPlan>) => {
    const updated = { ...p, ...patch };
    setPlans((prev) => prev.map((x) => (x.id === p.id ? updated : x)));
    await apiFetch(`/api/admin/saas/plans/${p.id}`, { method: 'PATCH', body: JSON.stringify(patch) });
  };

  if (editing) {
    return (
      <PlanEditor
        plan={editing === 'new' ? null : editing}
        features={features}
        apiFetch={apiFetch}
        onClose={() => setEditing(null)}
        onSaved={() => { setEditing(null); void load(); }}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-600">Create, edit, duplicate and reorder subscription packages.</p>
        <button className={btnPrimary} onClick={() => setEditing('new')}><Plus className="w-4 h-4" /> New Plan</button>
      </div>
      {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>}
      {loading ? <div className="text-sm text-slate-500">Loading…</div> : (
        <div className={cardCls + ' overflow-hidden'}>
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500 uppercase tracking-wide">
              <tr>
                <th className="px-4 py-3 w-16">Order</th>
                <th className="px-4 py-3">Plan</th>
                <th className="px-4 py-3">Monthly Price</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Public</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {[...plans].sort((a, b) => a.displayOrder - b.displayOrder).map((p, i, arr) => (
                <tr key={p.id} className={p.archived ? 'opacity-50' : ''}>
                  <td className="px-4 py-3">
                    <div className="flex flex-col items-center gap-0.5">
                      <button className="p-0.5 hover:bg-slate-100 rounded" disabled={i === 0} onClick={() => void move(p.id, -1)}><ChevronUp className="w-3.5 h-3.5" /></button>
                      <span className="text-xs text-slate-400">{p.displayOrder}</span>
                      <button className="p-0.5 hover:bg-slate-100 rounded" disabled={i === arr.length - 1} onClick={() => void move(p.id, 1)}><ChevronDown className="w-3.5 h-3.5" /></button>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{p.name}</div>
                    <div className="text-xs text-slate-500">{p.code}{p.badge ? ` · ${p.badge}` : ''}{p.customQuote ? ' · Custom quote' : ''}</div>
                  </td>
                  <td className="px-4 py-3">{p.customQuote ? 'Custom' : fmtMoney(p.prices?.monthly)}</td>
                  <td className="px-4 py-3">
                    <div className="flex gap-1.5 flex-wrap">
                      <Badge tone={p.active ? 'green' : 'slate'}>{p.active ? 'Active' : 'Inactive'}</Badge>
                      {p.recommended && <Badge tone="amber">Recommended</Badge>}
                      {p.archived && <Badge tone="red">Archived</Badge>}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-1.5">
                      <button title="Visible on landing page" onClick={() => void quickToggle(p, { publiclyVisible: !p.publiclyVisible })} className={p.publiclyVisible ? 'text-emerald-600' : 'text-slate-300'}><Eye className="w-4 h-4" /></button>
                      <button title="Show pricing card" onClick={() => void quickToggle(p, { showPricingCard: p.showPricingCard === false })} className={p.showPricingCard !== false ? 'text-emerald-600' : 'text-slate-300'}><Eye className="w-4 h-4" /></button>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex gap-1">
                      <button className={btnGhost} onClick={() => setEditing(p)}><Pencil className="w-3.5 h-3.5" /> Edit</button>
                      <button className={btnGhost} onClick={() => void duplicate(p)}><Copy className="w-3.5 h-3.5" /></button>
                      <button className={btnGhost} onClick={() => setArchiveTarget(p)} title="Archive plan"><Archive className="w-3.5 h-3.5" /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ConfirmDeleteModal
        open={Boolean(archiveTarget)}
        title="Archive Plan"
        itemName={archiveTarget?.name}
        description="Archiving hides the plan everywhere. Vendors already subscribed keep their plan and entitlements — this does not cancel or modify existing subscriptions."
        confirmLabel="Archive Plan"
        deleting={archiveBusy}
        onCancel={() => setArchiveTarget(null)}
        onConfirm={confirmArchive}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Plan editor
// ---------------------------------------------------------------------------
function PlanEditor({ plan, features, apiFetch, onClose, onSaved }: {
  plan: SubscriptionPlan | null;
  features: FeatureDefinition[];
  apiFetch: ReturnType<typeof useAuth>['apiFetch'];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState<SubscriptionPlan>(() => plan || {
    id: '', code: '', name: '', description: '', currency: 'INR',
    prices: {}, originalPrices: {}, setupFee: 0, freeTrialDays: 14,
    customQuote: false, active: true, archived: false, publiclyVisible: true,
    showPricingCard: true, displayOrder: 99, recommended: false, features: [],
    createdAt: '', updatedAt: '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const setPrice = (interval: BillingInterval, field: 'prices' | 'originalPrices', v: string) => {
    const n = v === '' ? undefined : Number(v);
    setForm((f) => ({
      ...f,
      [field]: { ...(f[field] || {}), [interval]: n === undefined || Number.isNaN(n) ? undefined : n },
    }));
  };

  const setFeature = (featureId: string, patch: Partial<PlanFeatureAssignment>) => {
    setForm((f) => {
      const existing = f.features.find((x) => x.featureId === featureId);
      const next = existing ? { ...existing, ...patch } : { featureId, enabled: false, ...patch };
      const rest = f.features.filter((x) => x.featureId !== featureId);
      return { ...f, features: [...rest, next] };
    });
  };

  const save = async () => {
    if (!form.name.trim()) { setError('Plan name is required.'); return; }
    setSaving(true); setError('');
    try {
      const payload = { ...form };
      delete (payload as { id?: string }).id;
      if (plan) {
        await apiFetch(`/api/admin/saas/plans/${plan.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
      } else {
        await apiFetch('/api/admin/saas/plans', { method: 'POST', body: JSON.stringify(payload) });
      }
      onSaved();
    } catch (e) { setError((e as Error).message); }
    finally { setSaving(false); }
  };

  const grouped = useMemo(() => {
    const map = new Map<FeatureCategoryKey, FeatureDefinition[]>();
    for (const f of features) {
      const arr = map.get(f.category) || [];
      arr.push(f);
      map.set(f.category, arr);
    }
    return map;
  }, [features]);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-xl font-bold text-slate-950">{plan ? `Edit ${plan.name}` : 'New Subscription Plan'}</h2>
        <button className={btnGhost} onClick={onClose}><X className="w-4 h-4" /> Close</button>
      </div>
      {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>}

      <div className={cardCls + ' p-5 grid grid-cols-1 md:grid-cols-2 gap-4'}>
        <div>
          <label className={labelCls}>Plan Name *</label>
          <input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Growth" />
        </div>
        <div>
          <label className={labelCls}>Code (URL-safe)</label>
          <input className={inputCls} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="growth" />
        </div>
        <div className="md:col-span-2">
          <label className={labelCls}>Description</label>
          <textarea className={inputCls} rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </div>
        <div>
          <label className={labelCls}>Badge</label>
          <input className={inputCls} value={form.badge || ''} onChange={(e) => setForm({ ...form, badge: e.target.value })} placeholder="Most Popular" />
        </div>
        <div>
          <label className={labelCls}>CTA Text</label>
          <input className={inputCls} value={form.ctaText || ''} onChange={(e) => setForm({ ...form, ctaText: e.target.value })} placeholder="Start Free Trial" />
        </div>
        <div>
          <label className={labelCls}>Currency</label>
          <input className={inputCls} value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })} placeholder="INR" maxLength={5} />
        </div>
        <div>
          <label className={labelCls}>Free Trial (days)</label>
          <input className={inputCls} type="number" min={0} max={365} value={form.freeTrialDays ?? 0} onChange={(e) => setForm({ ...form, freeTrialDays: Number(e.target.value) || 0 })} />
        </div>
        <div>
          <label className={labelCls}>Setup Fee ({form.currency})</label>
          <input className={inputCls} type="number" min={0} value={form.setupFee ?? ''} onChange={(e) => setForm({ ...form, setupFee: e.target.value === '' ? undefined : Number(e.target.value) })} />
        </div>
        <div>
          <label className={labelCls}>Discount %</label>
          <input className={inputCls} type="number" min={0} max={100} value={form.discountPercent ?? ''} onChange={(e) => setForm({ ...form, discountPercent: e.target.value === '' ? undefined : Number(e.target.value) })} />
        </div>
        <div>
          <label className={labelCls}>Display Order</label>
          <input className={inputCls} type="number" value={form.displayOrder} onChange={(e) => setForm({ ...form, displayOrder: Number(e.target.value) || 0 })} />
        </div>
      </div>

      <div className={cardCls + ' p-5'}>
        <h3 className="text-sm font-semibold text-slate-900 mb-3">Pricing per Billing Interval ({form.currency})</h3>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          {INTERVALS.map(({ key, label }) => (
            <div key={key}>
              <label className={labelCls}>{label}</label>
              <input className={inputCls} type="number" min={0} placeholder="—" value={(form.prices as SubscriptionPlanPricing)?.[key] ?? ''} onChange={(e) => setPrice(key, 'prices', e.target.value)} />
            </div>
          ))}
        </div>
        <div className="mt-4">
          <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
            <input type="checkbox" checked={form.customQuote === true} onChange={(e) => setForm({ ...form, customQuote: e.target.checked })} className="rounded" />
            Custom quotation (hide numeric prices, show "Contact Sales")
          </label>
        </div>
        <details className="mt-3">
          <summary className="text-xs text-slate-500 cursor-pointer">Original (pre-discount) prices</summary>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mt-2">
            {INTERVALS.map(({ key, label }) => (
              <div key={key}>
                <label className={labelCls}>{label}</label>
                <input className={inputCls} type="number" min={0} placeholder="—" value={(form.originalPrices as SubscriptionPlanPricing)?.[key] ?? ''} onChange={(e) => setPrice(key, 'originalPrices', e.target.value)} />
              </div>
            ))}
          </div>
        </details>
      </div>

      <div className={cardCls + ' p-5'}>
        <h3 className="text-sm font-semibold text-slate-900 mb-3">Visibility & Flags</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8">
          <Toggle checked={form.active} onChange={(v) => setForm({ ...form, active: v })} label="Active (assignable to vendors)" />
          <Toggle checked={form.recommended === true} onChange={(v) => setForm({ ...form, recommended: v })} label="Recommended / Popular" />
          <Toggle checked={form.publiclyVisible} onChange={(v) => setForm({ ...form, publiclyVisible: v })} label="Visible on public pricing" hint="Hidden plans never appear publicly or via public APIs" />
          <Toggle checked={form.showPricingCard !== false} onChange={(v) => setForm({ ...form, showPricingCard: v })} label="Show pricing card" hint="Per-card visibility on the landing page" />
        </div>
      </div>

      <div className={cardCls + ' p-5'}>
        <h3 className="text-sm font-semibold text-slate-900 mb-1">Feature Assignments</h3>
        <p className="text-xs text-slate-500 mb-4">Enable features per plan and set numeric limits where applicable.</p>
        <div className="space-y-5">
          {FEATURE_CATEGORIES.map((cat) => {
            const defs = grouped.get(cat.key) || [];
            if (!defs.length) return null;
            return (
              <div key={cat.key}>
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-2">{cat.label}</div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1">
                  {defs.map((def) => {
                    const a = form.features.find((x) => x.featureId === def.id);
                    const enabled = a?.enabled === true;
                    return (
                      <div key={def.id} className="flex items-start gap-3 py-1.5 border-b border-slate-50">
                        <input
                          type="checkbox"
                          checked={enabled}
                          onChange={(e) => setFeature(def.id, { enabled: e.target.checked })}
                          className="mt-1 rounded"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium text-slate-800">{def.name}</span>
                            {!def.implemented && <Badge tone="amber">Planned</Badge>}
                            {def.limitKey && <Badge tone="blue">{def.limitKey.replace(/_/g, ' ')}</Badge>}
                          </div>
                          {enabled && (
                            <div className="flex items-center gap-2 mt-1">
                              {def.limitKey && (
                                <>
                                  <span className="text-[11px] text-slate-500">Limit:</span>
                                  <select
                                    className="text-xs border border-slate-300 rounded px-1.5 py-0.5"
                                    value={a?.limit === 'unlimited' ? 'unlimited' : a?.limit === undefined ? 'unlimited' : String(a.limit)}
                                    onChange={(e) => setFeature(def.id, { limit: e.target.value === 'unlimited' ? 'unlimited' : Number(e.target.value) })}
                                  >
                                    <option value="unlimited">Unlimited</option>
                                    {[1, 2, 5, 10, 15, 20, 25, 30, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
                                  </select>
                                </>
                              )}
                              <input
                                className="flex-1 min-w-0 text-xs border border-slate-200 rounded px-2 py-0.5"
                                placeholder="Custom description (optional)"
                                value={a?.description || ''}
                                onChange={(e) => setFeature(def.id, { description: e.target.value })}
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex items-center gap-3">
        <button className={btnPrimary} onClick={() => void save()} disabled={saving}>
          <Save className="w-4 h-4" /> {saving ? 'Saving…' : plan ? 'Save Changes' : 'Create Plan'}
        </button>
        <button className={btnGhost} onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Features tab
// ---------------------------------------------------------------------------
function FeaturesTab({ apiFetch }: { apiFetch: ReturnType<typeof useAuth>['apiFetch'] }) {
  const [features, setFeatures] = useState<FeatureDefinition[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<FeatureDefinition | 'new' | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FeatureDefinition | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [error, setError] = useState('');
  const toast = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{ features: FeatureDefinition[] }>('/api/admin/saas/features');
      setFeatures(data.features);
    } catch (e) { setError((e as Error).message); }
    finally { setLoading(false); }
  }, [apiFetch]);

  useEffect(() => { void load(); }, [load]);

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    try {
      await apiFetch(`/api/admin/saas/features/${deleteTarget.id}`, { method: 'DELETE' });
      toast.success(`Feature "${deleteTarget.name}" deleted.`);
      setDeleteTarget(null);
      void load();
    } catch (e) {
      toast.error((e as Error).message || 'Failed to delete feature.');
    } finally {
      setDeleteBusy(false);
    }
  };

  const toggleActive = async (f: FeatureDefinition) => {
    await apiFetch(`/api/admin/saas/features/${f.id}`, { method: 'PATCH', body: JSON.stringify({ active: !f.active }) });
    void load();
  };

  if (editing) {
    return (
      <FeatureEditor
        feature={editing === 'new' ? null : editing}
        apiFetch={apiFetch}
        onClose={() => setEditing(null)}
        onSaved={() => { setEditing(null); void load(); }}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-600">Reusable features that can be assigned to subscription plans.</p>
        <button className={btnPrimary} onClick={() => setEditing('new')}><Plus className="w-4 h-4" /> New Feature</button>
      </div>
      {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>}
      {loading ? <div className="text-sm text-slate-500">Loading…</div> : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {FEATURE_CATEGORIES.map((cat) => {
            const defs = features.filter((f) => f.category === cat.key);
            if (!defs.length) return null;
            return (
              <div key={cat.key} className={cardCls + ' overflow-hidden'}>
                <div className="px-4 py-3 bg-slate-50 border-b border-slate-100 text-xs font-semibold uppercase tracking-wide text-slate-500">{cat.label}</div>
                <div className="divide-y divide-slate-100">
                  {defs.map((f) => (
                    <div key={f.id} className={`px-4 py-3 flex items-start justify-between gap-3 ${f.active ? '' : 'opacity-50'}`}>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-medium text-slate-900">{f.name}</span>
                          {!f.implemented && <Badge tone="amber">Planned</Badge>}
                          {!f.active && <Badge tone="slate">Inactive</Badge>}
                          {f.module && <Badge tone="blue">{SIDEBAR_MODULES.find((m) => m.key === f.module)?.label || f.module}</Badge>}
                          {f.limitKey && <Badge tone="violet">limit: {f.limitKey}</Badge>}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">{f.key} — {f.description}</div>
                      </div>
                      <div className="flex gap-1 shrink-0">
                        <button className={btnGhost} onClick={() => void toggleActive(f)}>{f.active ? 'Disable' : 'Enable'}</button>
                        <button className={btnGhost} onClick={() => setEditing(f)}><Pencil className="w-3.5 h-3.5" /></button>
                        <button className={btnGhost} onClick={() => setDeleteTarget(f)}><Trash2 className="w-3.5 h-3.5" /></button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete Feature"
        itemName={deleteTarget?.name}
        description={`This permanently removes the "${deleteTarget?.key || ''}" feature definition. Plans that reference it will lose the assignment.`}
        confirmLabel="Delete Feature"
        deleting={deleteBusy}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
      />
    </div>
  );
}

function FeatureEditor({ feature, apiFetch, onClose, onSaved }: {
  feature: FeatureDefinition | null;
  apiFetch: ReturnType<typeof useAuth>['apiFetch'];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState<Partial<FeatureDefinition>>(() => feature || {
    key: '', name: '', description: '', category: 'business_management',
    implemented: true, active: true, displayOrder: 999,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    if (!form.name?.trim() || !form.key?.trim()) { setError('Name and key are required.'); return; }
    setSaving(true); setError('');
    try {
      if (feature) {
        await apiFetch(`/api/admin/saas/features/${feature.id}`, { method: 'PATCH', body: JSON.stringify(form) });
      } else {
        await apiFetch('/api/admin/saas/features', { method: 'POST', body: JSON.stringify(form) });
      }
      onSaved();
    } catch (e) { setError((e as Error).message); }
    finally { setSaving(false); }
  };

  return (
    <div className="space-y-5 max-w-2xl">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-xl font-bold text-slate-950">{feature ? 'Edit Feature' : 'New Feature'}</h2>
        <button className={btnGhost} onClick={onClose}><X className="w-4 h-4" /> Close</button>
      </div>
      {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>}
      <div className={cardCls + ' p-5 grid grid-cols-1 md:grid-cols-2 gap-4'}>
        <div>
          <label className={labelCls}>Name *</label>
          <input className={inputCls} value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </div>
        <div>
          <label className={labelCls}>Key * (stable machine key)</label>
          <input className={inputCls} value={form.key || ''} onChange={(e) => setForm({ ...form, key: e.target.value })} placeholder="e.g. pos_billing" disabled={!!feature} />
        </div>
        <div className="md:col-span-2">
          <label className={labelCls}>Description</label>
          <textarea className={inputCls} rows={2} value={form.description || ''} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </div>
        <div>
          <label className={labelCls}>Category</label>
          <select className={inputCls} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value as FeatureCategoryKey })}>
            {FEATURE_CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
          </select>
        </div>
        <div>
          <label className={labelCls}>Gates sidebar module</label>
          <select className={inputCls} value={form.module || ''} onChange={(e) => setForm({ ...form, module: (e.target.value || undefined) as SidebarModuleKey | undefined })}>
            <option value="">— none —</option>
            {SIDEBAR_MODULES.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
          </select>
        </div>
        <div>
          <label className={labelCls}>Alert entitlement</label>
          <select className={inputCls} value={form.entitlementKey || ''} onChange={(e) => setForm({ ...form, entitlementKey: (e.target.value || undefined) as 'whatsappAlerts' | 'emailAlerts' | undefined })}>
            <option value="">— none —</option>
            <option value="whatsappAlerts">WhatsApp alerts</option>
            <option value="emailAlerts">Email alerts</option>
          </select>
        </div>
        <div>
          <label className={labelCls}>Limit key</label>
          <input className={inputCls} value={form.limitKey || ''} onChange={(e) => setForm({ ...form, limitKey: e.target.value || undefined })} placeholder="tables / staff_users / menu_items / branches" />
        </div>
        <div>
          <label className={labelCls}>Display order</label>
          <input className={inputCls} type="number" value={form.displayOrder ?? 0} onChange={(e) => setForm({ ...form, displayOrder: Number(e.target.value) || 0 })} />
        </div>
        <div className="flex items-end gap-6 pb-1">
          <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
            <input type="checkbox" checked={form.implemented !== false} onChange={(e) => setForm({ ...form, implemented: e.target.checked })} className="rounded" />
            Implemented
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
            <input type="checkbox" checked={form.active !== false} onChange={(e) => setForm({ ...form, active: e.target.checked })} className="rounded" />
            Active
          </label>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <button className={btnPrimary} onClick={() => void save()} disabled={saving}><Save className="w-4 h-4" /> {saving ? 'Saving…' : 'Save Feature'}</button>
        <button className={btnGhost} onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Pricing & Sales tab
// ---------------------------------------------------------------------------
function PricingTab({ apiFetch }: { apiFetch: ReturnType<typeof useAuth>['apiFetch'] }) {
  const [saas, setSaas] = useState<SaasSettings | null>(null);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    void (async () => {
      try {
        const [s, p] = await Promise.all([
          apiFetch<{ saas: SaasSettings }>('/api/admin/saas/settings'),
          apiFetch<{ plans: SubscriptionPlan[] }>('/api/admin/saas/plans?includeArchived=1'),
        ]);
        setSaas(s.saas);
        setPlans(p.plans);
      } catch (e) { setError((e as Error).message); }
      finally { setLoading(false); }
    })();
  }, [apiFetch]);

  const save = async () => {
    if (!saas) return;
    setSaving(true); setError(''); setSaved(false);
    try {
      const data = await apiFetch<{ saas: SaasSettings }>('/api/admin/saas/settings', { method: 'PUT', body: JSON.stringify(saas) });
      setSaas(data.saas);
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (e) { setError((e as Error).message); }
    finally { setSaving(false); }
  };

  if (loading || !saas) return <div className="text-sm text-slate-500">{error || 'Loading…'}</div>;

  const p = saas.pricing;
  const l = saas.landing;
  const setPricing = (patch: Partial<PricingVisibilitySettings>) => setSaas({ ...saas, pricing: { ...p, ...patch } });
  const setLanding = (patch: Partial<LandingPageContentSettings>) => setSaas({ ...saas, landing: { ...l, ...patch } });
  const setPlacement = (key: keyof LandingPageContentSettings['demoCtaPlacements'], v: boolean) =>
    setLanding({ demoCtaPlacements: { ...l.demoCtaPlacements, [key]: v } });

  const hiddenSet = new Set(p.hiddenPlanIds || []);
  const toggleHiddenPlan = (id: string) => {
    const next = new Set(hiddenSet);
    if (next.has(id)) next.delete(id); else next.add(id);
    setPricing({ hiddenPlanIds: Array.from(next) });
  };

  return (
    <div className="space-y-5 max-w-4xl">
      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-600">Control how pricing and demo CTAs appear on the public landing page.</p>
        <button className={btnPrimary} onClick={() => void save()} disabled={saving}>
          {saved ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />} {saving ? 'Saving…' : saved ? 'Saved!' : 'Save Settings'}
        </button>
      </div>
      {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>}

      <div className={cardCls + ' p-5'}>
        <h3 className="text-sm font-semibold text-slate-900 mb-2">Global Pricing Visibility</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8">
          <Toggle checked={p.showPricingSection} onChange={(v) => setPricing({ showPricingSection: v })} label="Show Pricing Section" hint="OFF removes the entire pricing section (Mode C)" />
          <Toggle checked={p.showPackagePrices} onChange={(v) => setPricing({ showPackagePrices: v })} label="Show Package Prices" hint="OFF = Mode B: cards without numbers" />
          <Toggle checked={p.showBillingIntervalSelector} onChange={(v) => setPricing({ showBillingIntervalSelector: v })} label="Show Billing Interval Selector" />
          <Toggle checked={p.showFeatureComparisonTable} onChange={(v) => setPricing({ showFeatureComparisonTable: v })} label="Show Feature Comparison Table" />
          <Toggle checked={p.showSetupFees} onChange={(v) => setPricing({ showSetupFees: v })} label="Show Setup Fees" />
          <Toggle checked={p.showDiscounts} onChange={(v) => setPricing({ showDiscounts: v })} label="Show Discounts" />
          <Toggle checked={p.showFreeDemoCta} onChange={(v) => setPricing({ showFreeDemoCta: v })} label="Show Free Demo CTA" />
        </div>
      </div>

      <div className={cardCls + ' p-5'}>
        <h3 className="text-sm font-semibold text-slate-900 mb-1">Individual Package Visibility</h3>
        <p className="text-xs text-slate-500 mb-3">Hidden packages stay active for existing subscribers but are removed from public pricing.</p>
        <div className="space-y-1.5">
          {plans.filter((x) => !x.archived).map((plan) => (
            <label key={plan.id} className="flex items-center gap-3 py-1.5 cursor-pointer">
              <input type="checkbox" checked={!hiddenSet.has(plan.id)} onChange={() => toggleHiddenPlan(plan.id)} className="rounded" />
              <span className="text-sm text-slate-800">{plan.name}</span>
              <Badge tone={plan.publiclyVisible ? 'green' : 'slate'}>{plan.publiclyVisible ? 'public' : 'not public'}</Badge>
              {!plan.showPricingCard && <Badge tone="amber">card hidden</Badge>}
            </label>
          ))}
        </div>
      </div>

      <div className={cardCls + ' p-5'}>
        <h3 className="text-sm font-semibold text-slate-900 mb-3">Landing Page Content</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div><label className={labelCls}>Pricing section title</label><input className={inputCls} value={l.pricingTitle} onChange={(e) => setLanding({ pricingTitle: e.target.value })} /></div>
          <div><label className={labelCls}>Pricing subtitle</label><input className={inputCls} value={l.pricingSubtitle} onChange={(e) => setLanding({ pricingSubtitle: e.target.value })} /></div>
          <div className="md:col-span-2"><label className={labelCls}>Pricing description</label><textarea className={inputCls} rows={2} value={l.pricingDescription} onChange={(e) => setLanding({ pricingDescription: e.target.value })} /></div>
          <div><label className={labelCls}>Pricing CTA text</label><input className={inputCls} value={l.pricingCtaText} onChange={(e) => setLanding({ pricingCtaText: e.target.value })} /></div>
          <div><label className={labelCls}>Demo CTA text</label><input className={inputCls} value={l.demoCtaText} onChange={(e) => setLanding({ demoCtaText: e.target.value })} /></div>
          <div><label className={labelCls}>Recommended package label</label><input className={inputCls} value={l.recommendedLabel} onChange={(e) => setLanding({ recommendedLabel: e.target.value })} /></div>
          <div><label className={labelCls}>Contact sales text</label><input className={inputCls} value={l.contactSalesText} onChange={(e) => setLanding({ contactSalesText: e.target.value })} /></div>
          <div className="md:col-span-2"><label className={labelCls}>Free trial announcement (optional banner)</label><input className={inputCls} value={l.trialAnnouncement} onChange={(e) => setLanding({ trialAnnouncement: e.target.value })} placeholder="e.g. 14-day free trial on all plans" /></div>
          <div>
            <label className={labelCls}>Demo account access duration (days)</label>
            <input className={inputCls} type="number" min={1} max={365} value={saas.demoAccessDays} onChange={(e) => setSaas({ ...saas, demoAccessDays: Number(e.target.value) || 14 })} />
          </div>
          <div className="md:col-span-2">
            <label className={labelCls}>Demo expiry reminders</label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <Toggle
                checked={saas.demoReminders?.enabled3d ?? true}
                onChange={(v) => setSaas({ ...saas, demoReminders: { enabled3d: v, enabled1d: saas.demoReminders?.enabled1d ?? true, enabledExpiry: saas.demoReminders?.enabledExpiry ?? true } })}
                label="3 days before expiry"
              />
              <Toggle
                checked={saas.demoReminders?.enabled1d ?? true}
                onChange={(v) => setSaas({ ...saas, demoReminders: { enabled3d: saas.demoReminders?.enabled3d ?? true, enabled1d: v, enabledExpiry: saas.demoReminders?.enabledExpiry ?? true } })}
                label="1 day before expiry"
              />
              <Toggle
                checked={saas.demoReminders?.enabledExpiry ?? true}
                onChange={(v) => setSaas({ ...saas, demoReminders: { enabled3d: saas.demoReminders?.enabled3d ?? true, enabled1d: saas.demoReminders?.enabled1d ?? true, enabledExpiry: v } })}
                label="On expiry"
              />
            </div>
            <p className="text-[11px] text-slate-400 mt-1">Reminders are queued by the hourly SaaS job and recorded as in-app notifications. Email/WhatsApp delivery is tracked but not sent until providers are configured.</p>
          </div>
          <div className="md:col-span-2">
            <label className={labelCls}>Subscription renewal reminders</label>
            <div className="space-y-2">
              <Toggle
                checked={saas.renewalReminders?.enabled ?? true}
                onChange={(v) => {
                  const cur = saas.renewalReminders || { enabled: true, remind7d: true, remind3d: true, remind1d: true, onExpiry: true, channels: { inApp: true, email: false, whatsapp: false } };
                  setSaas({ ...saas, renewalReminders: { ...cur, enabled: v } });
                }}
                label="Enable renewal reminders"
              />
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pl-1">
                {([
                  ['remind7d', '7 days before'],
                  ['remind3d', '3 days before'],
                  ['remind1d', '1 day before'],
                  ['onExpiry', 'On renewal date'],
                ] as const).map(([key, lbl]) => (
                  <Toggle
                    key={key}
                    checked={saas.renewalReminders?.[key] ?? true}
                    onChange={(v) => {
                      const cur = saas.renewalReminders || { enabled: true, remind7d: true, remind3d: true, remind1d: true, onExpiry: true, channels: { inApp: true, email: false, whatsapp: false } };
                      setSaas({ ...saas, renewalReminders: { ...cur, [key]: v } });
                    }}
                    label={lbl}
                  />
                ))}
              </div>
              <div className="grid grid-cols-3 gap-2 pl-1">
                {([
                  ['inApp', 'In-app'],
                  ['email', 'Email (provider pending)'],
                  ['whatsapp', 'WhatsApp (provider pending)'],
                ] as const).map(([key, lbl]) => (
                  <Toggle
                    key={key}
                    checked={saas.renewalReminders?.channels?.[key] ?? key === 'inApp'}
                    onChange={(v) => {
                      const cur = saas.renewalReminders || { enabled: true, remind7d: true, remind3d: true, remind1d: true, onExpiry: true, channels: { inApp: true, email: false, whatsapp: false } };
                      setSaas({ ...saas, renewalReminders: { ...cur, channels: { ...cur.channels, [key]: v } } });
                    }}
                    label={lbl}
                  />
                ))}
              </div>
            </div>
            <p className="text-[11px] text-slate-400 mt-1">Sent for active/trial subscriptions before currentPeriodEnd. Email/WhatsApp records stay 'skipped' until providers are configured — nothing is marked delivered externally.</p>
          </div>
          <div className="md:col-span-2">
            <label className={labelCls}>Plan upgrade suggestions</label>
            <div className="space-y-2">
              <Toggle
                checked={saas.upgradeSuggestions?.enabled ?? true}
                onChange={(v) => {
                  const cur = saas.upgradeSuggestions || { enabled: true, thresholdPercent: 80, ruleLimitThreshold: true, ruleFeatureLocked: true, ruleConsistentUsage: true, consistentDays: 7, customMessage: '' };
                  setSaas({ ...saas, upgradeSuggestions: { ...cur, enabled: v } });
                }}
                label="Enable upgrade suggestions"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pl-1">
                <div>
                  <label className="text-[11px] text-slate-500">Usage threshold (%)</label>
                  <input
                    className={inputCls}
                    type="number" min={1} max={100}
                    value={saas.upgradeSuggestions?.thresholdPercent ?? 80}
                    onChange={(e) => {
                      const cur = saas.upgradeSuggestions || { enabled: true, thresholdPercent: 80, ruleLimitThreshold: true, ruleFeatureLocked: true, ruleConsistentUsage: true, consistentDays: 7, customMessage: '' };
                      setSaas({ ...saas, upgradeSuggestions: { ...cur, thresholdPercent: Number(e.target.value) || 80 } });
                    }}
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-500">Consistent-usage days</label>
                  <input
                    className={inputCls}
                    type="number" min={1} max={90}
                    value={saas.upgradeSuggestions?.consistentDays ?? 7}
                    onChange={(e) => {
                      const cur = saas.upgradeSuggestions || { enabled: true, thresholdPercent: 80, ruleLimitThreshold: true, ruleFeatureLocked: true, ruleConsistentUsage: true, consistentDays: 7, customMessage: '' };
                      setSaas({ ...saas, upgradeSuggestions: { ...cur, consistentDays: Number(e.target.value) || 7 } });
                    }}
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pl-1">
                {([
                  ['ruleLimitThreshold', 'Limit threshold'],
                  ['ruleFeatureLocked', 'Locked features'],
                  ['ruleConsistentUsage', 'Sustained usage'],
                ] as const).map(([key, lbl]) => (
                  <Toggle
                    key={key}
                    checked={saas.upgradeSuggestions?.[key] ?? true}
                    onChange={(v) => {
                      const cur = saas.upgradeSuggestions || { enabled: true, thresholdPercent: 80, ruleLimitThreshold: true, ruleFeatureLocked: true, ruleConsistentUsage: true, consistentDays: 7, customMessage: '' };
                      setSaas({ ...saas, upgradeSuggestions: { ...cur, [key]: v } });
                    }}
                    label={lbl}
                  />
                ))}
              </div>
              <div className="pl-1">
                <label className="text-[11px] text-slate-500">Custom message suffix (optional)</label>
                <input
                  className={inputCls}
                  value={saas.upgradeSuggestions?.customMessage ?? ''}
                  onChange={(e) => {
                    const cur = saas.upgradeSuggestions || { enabled: true, thresholdPercent: 80, ruleLimitThreshold: true, ruleFeatureLocked: true, ruleConsistentUsage: true, consistentDays: 7, customMessage: '' };
                    setSaas({ ...saas, upgradeSuggestions: { ...cur, customMessage: e.target.value } });
                  }}
                  placeholder="e.g. Contact sales for a tailored quote."
                />
              </div>
            </div>
            <p className="text-[11px] text-slate-400 mt-1">Evaluated by the hourly SaaS job and on demand from the Upgrade Suggestions tab. Suggestions never change a subscription automatically.</p>
          </div>
          <div className="md:col-span-2">
            <label className={labelCls}>Default plan for new vendors</label>
            <select
              className={inputCls}
              value={saas.defaultPlanId || ''}
              onChange={(e) => setSaas({ ...saas, defaultPlanId: e.target.value || undefined })}
            >
              <option value="">None — new vendors stay restricted until assigned</option>
              {plans.filter((x) => !x.archived && x.active).map((plan) => (
                <option key={plan.id} value={plan.id}>{plan.name} (trial{plan.freeTrialDays ? ` · ${plan.freeTrialDays}d` : ''})</option>
              ))}
            </select>
            <p className="text-[11px] text-slate-400 mt-1">Newly created vendors are marked subscription-required and auto-trial this plan.</p>
          </div>
        </div>
      </div>

      <div className={cardCls + ' p-5'}>
        <h3 className="text-sm font-semibold text-slate-900 mb-1">Demo CTA Placements</h3>
        <p className="text-xs text-slate-500 mb-3">Choose where the "Get Free Demo" button appears on the landing page.</p>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-x-8">
          {([
            ['hero', 'Hero section'],
            ['navbar', 'Navigation bar'],
            ['pricing', 'Pricing section'],
            ['packageCards', 'Package cards'],
            ['footer', 'Footer'],
            ['contact', 'Contact section'],
          ] as const).map(([key, label]) => (
            <Toggle key={key} checked={l.demoCtaPlacements[key]} onChange={(v) => setPlacement(key, v)} label={label} />
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Enquiries tab
// ---------------------------------------------------------------------------
interface EnquiryStats {
  total: number; new: number; contacted: number; demoScheduled: number; demoCompleted: number;
  converted: number; notInterested: number; rejected: number; conversionRate: number;
}

function EnquiriesTab({ apiFetch, onCreateQuotation, onOpenVendor, onNavigate, focusEnquiryId }: {
  apiFetch: ReturnType<typeof useAuth>['apiFetch'];
  onCreateQuotation?: (enquiry: DemoEnquiry) => void;
  onOpenVendor?: (vendorId: string) => void;
  onNavigate?: NavigateFn;
  focusEnquiryId?: string | null;
}) {
  const { token } = useAuth();
  const [stats, setStats] = useState<EnquiryStats | null>(null);
  const [enquiries, setEnquiries] = useState<DemoEnquiry[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [leadSource, setLeadSource] = useState('');
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<DemoEnquiry | null>(null);
  const [provisioning, setProvisioning] = useState(false);
  const [converting, setConverting] = useState(false);
  const [convertingCustomer, setConvertingCustomer] = useState(false);
  const [leadModalOpen, setLeadModalOpen] = useState(false);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [admins, setAdmins] = useState<{ id: string; name: string; username?: string; email?: string }[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const toast = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: '20' });
      if (status) params.set('status', status);
      if (leadSource) params.set('leadSource', leadSource);
      if (q) params.set('q', q);
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      const [s, list] = await Promise.all([
        apiFetch<{ stats: EnquiryStats }>('/api/admin/saas/enquiries/stats'),
        apiFetch<{ enquiries: DemoEnquiry[]; total: number }>(`/api/admin/saas/enquiries?${params}`),
      ]);
      setStats(s.stats);
      setEnquiries(list.enquiries);
      setTotal(list.total);
    } catch (e) { setError((e as Error).message); }
    finally { setLoading(false); }
  }, [apiFetch, page, status, leadSource, q, from, to]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    void apiFetch<{ plans: SubscriptionPlan[] }>('/api/admin/saas/plans').then((d) => setPlans(d.plans)).catch(() => {});
    void apiFetch<{ admins: { id: string; name: string; username?: string; email?: string }[] }>('/api/admin/saas/admins')
      .then((d) => setAdmins(d.admins)).catch(() => {});
  }, [apiFetch]);

  const openDetail = async (e: DemoEnquiry) => {
    try {
      const data = await apiFetch<{ enquiry: DemoEnquiry }>(`/api/admin/saas/enquiries/${e.id}`);
      setSelected(data.enquiry);
    } catch { setSelected(e); }
  };

  // Deep link: ?tab=enquiries&enquiry=<id> opens the record directly.
  useEffect(() => {
    if (!focusEnquiryId) return;
    let cancelled = false;
    apiFetch<{ enquiry: DemoEnquiry }>(`/api/admin/saas/enquiries/${focusEnquiryId}`)
      .then((d) => { if (!cancelled) setSelected(d.enquiry); })
      .catch(() => { /* record may not exist — stay on list */ });
    return () => { cancelled = true; };
  }, [apiFetch, focusEnquiryId]);

  const update = async (patch: Partial<DemoEnquiry>) => {
    if (!selected) return;
    const data = await apiFetch<{ enquiry: DemoEnquiry }>(`/api/admin/saas/enquiries/${selected.id}`, { method: 'PATCH', body: JSON.stringify(patch) });
    setSelected(data.enquiry);
    void load();
  };

  const remove = async () => {
    if (!selected) return;
    setDeleteBusy(true);
    try {
      await apiFetch(`/api/admin/saas/enquiries/${selected.id}`, { method: 'DELETE' });
      toast.success('Enquiry deleted.');
      setSelected(null);
      setDeleteOpen(false);
      void load();
    } catch (e) {
      toast.error((e as Error).message || 'Failed to delete enquiry.');
    } finally {
      setDeleteBusy(false);
    }
  };

  const exportCsv = async () => {
    const params = new URLSearchParams();
    if (status) params.set('status', status);
    if (q) params.set('q', q);
    const res = await fetch(apiUrl(`/api/admin/saas/enquiries/export?${params}`), {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) { setError('Export failed'); return; }
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'demo-enquiries.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const statCards: { label: string; value: number | string; tone?: string }[] = stats ? [
    { label: 'Total', value: stats.total },
    { label: 'New', value: stats.new },
    { label: 'Scheduled', value: stats.demoScheduled },
    { label: 'Completed', value: stats.demoCompleted },
    { label: 'Converted', value: stats.converted },
    { label: 'Conversion', value: `${stats.conversionRate}%` },
  ] : [];

  return (
    <div className="space-y-4">
      {stats && (
        <div className="grid grid-cols-3 md:grid-cols-6 gap-3">
          {statCards.map((c) => (
            <div key={c.label} className={cardCls + ' p-4'}>
              <div className="text-[11px] text-slate-500 font-medium">{c.label}</div>
              <div className="text-xl font-bold text-slate-950">{c.value}</div>
            </div>
          ))}
        </div>
      )}

      <div className={cardCls + ' p-4'}>
        <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input className={inputCls + ' pl-9'} placeholder="Search name, restaurant, phone, email…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          </div>
          <select className={inputCls + ' md:w-48'} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">All statuses</option>
            {ENQUIRY_STATUSES.map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
          </select>
          <select className={inputCls + ' md:w-40'} value={leadSource} onChange={(e) => { setLeadSource(e.target.value); setPage(1); }}>
            <option value="">All sources</option>
            {LEAD_SOURCES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
          <input type="date" className={inputCls + ' md:w-40'} value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} title="From date" />
          <input type="date" className={inputCls + ' md:w-40'} value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} title="To date" />
          <button className={btnGhost} onClick={() => void exportCsv()}><Download className="w-4 h-4" /> CSV</button>
          <button className={btnPrimary} onClick={() => setLeadModalOpen(true)}><Plus className="w-4 h-4" /> Add Lead</button>
        </div>
      </div>

      {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>}
      {notice && <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-700">{notice}</div>}

      <div className={cardCls + ' overflow-hidden'}>
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-500 uppercase tracking-wide">
            <tr>
              <th className="px-4 py-3">Enquiry</th>
              <th className="px-4 py-3">Contact</th>
              <th className="px-4 py-3">Plan</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Received</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">Loading…</td></tr>
            ) : enquiries.length === 0 ? (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">No leads found.</td></tr>
            ) : enquiries.map((e) => (
              <tr key={e.id} className="hover:bg-slate-50 cursor-pointer" onClick={() => void openDetail(e)}>
                <td className="px-4 py-3">
                  <div className="font-medium text-slate-900">{e.restaurantName}</div>
                  <div className="text-xs text-slate-500">{e.name}{e.city ? ` · ${e.city}` : ''}</div>
                </td>
                <td className="px-4 py-3 text-slate-600">{e.phone}<div className="text-xs text-slate-400">{e.email}</div></td>
                <td className="px-4 py-3 text-slate-600">{plans.find((p) => p.id === e.selectedPlanId)?.name || '—'}</td>
                <td className="px-4 py-3">
                  <Badge tone={e.source === 'manual_entry' ? 'violet' : 'slate'}>
                    {LEAD_SOURCES.find((s) => s.key === e.leadSource)?.label || (e.source === 'manual_entry' ? 'Manual' : e.source.replace(/_/g, ' '))}
                  </Badge>
                </td>
                <td className="px-4 py-3"><Badge tone={statusTone(e.status)}>{e.status.replace(/_/g, ' ')}</Badge></td>
                <td className="px-4 py-3 text-slate-500 text-xs">{fmtDate(e.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {total > 20 && (
          <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between text-sm text-slate-600">
            <span>Page {page} of {Math.ceil(total / 20)}</span>
            <div className="flex gap-2">
              <button className={btnGhost} disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Prev</button>
              <button className={btnGhost} disabled={page * 20 >= total} onClick={() => setPage((p) => p + 1)}>Next</button>
            </div>
          </div>
        )}
      </div>

      <AnimatePresence>
      {selected && (
        <EnquiryDetailModal
          key={selected.id}
          enquiry={selected}
          plans={plans}
          admins={admins}
          provisioning={provisioning}
          converting={converting}
          convertingCustomer={convertingCustomer}
          onUpdate={(p) => void update(p)}
          onDelete={() => setDeleteOpen(true)}
          onProvision={async (opts) => {
            setProvisioning(true); setError(''); setNotice('');
            try {
              const data = await apiFetch<{ credentials: { username: string; email: string; password: string }; demoAccessDays: number }>(
                `/api/admin/saas/enquiries/${selected.id}/provision-demo`,
                { method: 'POST', body: JSON.stringify(opts) }
              );
              setNotice(`Demo account created — expires in ${data.demoAccessDays} days. Credentials: ${data.credentials.username} / ${data.credentials.password}`);
              const refreshed = await apiFetch<{ enquiry: DemoEnquiry }>(`/api/admin/saas/enquiries/${selected.id}`);
              setSelected(refreshed.enquiry);
              void load();
            } catch (e) { setError((e as Error).message); }
            finally { setProvisioning(false); }
          }}
          onConvert={async (opts) => {
            setConverting(true); setError(''); setNotice('');
            try {
              await apiFetch(`/api/admin/saas/enquiries/${selected.id}/convert`, { method: 'POST', body: JSON.stringify(opts) });
              setNotice('Enquiry converted to a paid subscription.');
              const refreshed = await apiFetch<{ enquiry: DemoEnquiry }>(`/api/admin/saas/enquiries/${selected.id}`);
              setSelected(refreshed.enquiry);
              void load();
            } catch (e) { setError((e as Error).message); }
            finally { setConverting(false); }
          }}
          onConvertCustomer={async (opts) => {
            setConvertingCustomer(true); setError(''); setNotice('');
            try {
              const data = await apiFetch<{ credentials: { username: string; email: string; password: string } }>(
                `/api/admin/saas/leads/${selected.id}/convert-customer`,
                { method: 'POST', body: JSON.stringify(opts) }
              );
              setNotice(`Customer account created. Credentials: ${data.credentials.username} / ${data.credentials.password}`);
              const refreshed = await apiFetch<{ enquiry: DemoEnquiry }>(`/api/admin/saas/enquiries/${selected.id}`);
              setSelected(refreshed.enquiry);
              void load();
            } catch (e) { setError((e as Error).message); }
            finally { setConvertingCustomer(false); }
          }}
          onCreateQuotation={onCreateQuotation ? () => onCreateQuotation(selected) : undefined}
          onOpenVendor={onOpenVendor}
          onNavigate={onNavigate}
          apiFetch={apiFetch}
          onClose={() => setSelected(null)}
        />
      )}
      </AnimatePresence>

      <ConfirmDeleteModal
        open={deleteOpen}
        title="Delete Enquiry"
        itemName={selected ? `${selected.name} — ${selected.restaurantName || selected.email || selected.phone}` : undefined}
        description="This permanently deletes the enquiry/lead record, including its status history. Any linked demo account, quotation, or subscription is not removed — but the lead record itself cannot be recovered."
        confirmLabel="Delete Enquiry"
        deleting={deleteBusy}
        onCancel={() => setDeleteOpen(false)}
        onConfirm={remove}
      />

      <AnimatePresence>
      {leadModalOpen && (
        <LeadFormModal
          key="lead-form"
          plans={plans}
          admins={admins}
          onClose={() => setLeadModalOpen(false)}
          onCreated={() => {
            setLeadModalOpen(false);
            setNotice('Lead created.');
            void load();
          }}
          apiFetch={apiFetch}
        />
      )}
      </AnimatePresence>
    </div>
  );
}

function EnquiryDetailModal({ enquiry, plans, admins, provisioning, converting, convertingCustomer, onUpdate, onDelete, onProvision, onConvert, onConvertCustomer, onCreateQuotation, onOpenVendor, onNavigate, apiFetch, onClose }: {
  enquiry: DemoEnquiry;
  plans: SubscriptionPlan[];
  admins: { id: string; name: string; username?: string; email?: string }[];
  provisioning: boolean;
  converting: boolean;
  convertingCustomer: boolean;
  onUpdate: (patch: Partial<DemoEnquiry>) => void;
  onDelete: () => void;
  onProvision: (opts: { planId?: string; accessDays?: number; sampleData?: boolean }) => void;
  onConvert: (opts: { planId: string; billingInterval?: BillingInterval }) => void;
  onConvertCustomer: (opts: { planId?: string; billingInterval?: BillingInterval; tableCount?: number }) => void;
  onCreateQuotation?: () => void;
  onOpenVendor?: (vendorId: string) => void;
  onNavigate?: NavigateFn;
  apiFetch: ReturnType<typeof useAuth>['apiFetch'];
  onClose: () => void;
}) {
  const [notes, setNotes] = useState(enquiry.adminNotes || '');
  const [quoteInfo, setQuoteInfo] = useState<{ count: number; latestStatus?: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ quotations: { status: string }[] }>(`/api/admin/saas/quotations?enquiryId=${encodeURIComponent(enquiry.id)}&limit=50`)
      .then((d) => {
        if (cancelled) return;
        const list = d.quotations || [];
        setQuoteInfo({ count: list.length, latestStatus: list[0]?.status });
      })
      .catch(() => { if (!cancelled) setQuoteInfo(null); });
    return () => { cancelled = true; };
  }, [apiFetch, enquiry.id]);
  const [status, setStatus] = useState<DemoEnquiryStatus>(enquiry.status);
  const [planId, setPlanId] = useState(plans.find((p) => p.code === 'growth')?.id || plans[0]?.id || '');
  const [accessDays, setAccessDays] = useState(14);
  const [sampleData, setSampleData] = useState(true);
  const [customerPlanId, setCustomerPlanId] = useState('');
  const [customerInterval, setCustomerInterval] = useState<BillingInterval>('monthly');
  const [customerTables, setCustomerTables] = useState<number | ''>(enquiry.tableCount || '');
  const isConverted = enquiry.status === 'converted' || Boolean(enquiry.convertedSubscriptionId);

  const fields: [string, string][] = [
    ['Name', enquiry.name], ['Restaurant', enquiry.restaurantName], ['Phone', enquiry.phone], ['Email', enquiry.email],
    ['Type', enquiry.restaurantType || '—'], ['Tables', String(enquiry.tableCount ?? '—')], ['City', enquiry.city || '—'],
    ['Preferred demo', enquiry.preferredDemoDate || '—'], ['Contact via', enquiry.preferredContactMethod || '—'],
    ['Current system', enquiry.currentSystem || '—'], ['Message', enquiry.message || '—'],
    ['Source', enquiry.source], ['Lead source', LEAD_SOURCES.find((s) => s.key === enquiry.leadSource)?.label || '—'],
    ['Converted', enquiry.convertedAt ? fmtDate(enquiry.convertedAt) : '—'],
  ];

  return (
    <Modal onClose={onClose} panelClassName="max-w-2xl max-h-[90vh] overflow-y-auto p-6" ariaLabel={`Enquiry: ${enquiry.restaurantName}`}>
        <div className="flex items-start justify-between mb-4">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-950">{enquiry.restaurantName}</h2>
            <div className="flex items-center gap-2 mt-1">
              <Badge tone={statusTone(enquiry.status)}>{enquiry.status.replace(/_/g, ' ')}</Badge>
              <span className="text-xs text-slate-400">{fmtDate(enquiry.createdAt)}</span>
              {enquiry.demoVendorId && <Badge tone="blue">demo provisioned</Badge>}
            </div>
          </div>
          <button className={btnGhost} onClick={onClose}><X className="w-4 h-4" /></button>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 gap-x-6 gap-y-2 text-sm mb-4">
          {fields.map(([k, v]) => (
            <div key={k}>
              <div className="text-[11px] text-slate-400 uppercase">{k}</div>
              <div className="text-slate-800">{v}</div>
            </div>
          ))}
          {quoteInfo && quoteInfo.count > 0 && (
            <div>
              <div className="text-[11px] text-slate-400 uppercase">Quotations</div>
              <button
                className="text-sky-600 hover:underline text-sm"
                onClick={() => onNavigate?.('quotations', { lead: enquiry.id })}
              >
                {quoteInfo.count} · latest: {quoteInfo.latestStatus} — view
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
          <div>
            <label className={labelCls}>Update status</label>
            <div className="flex gap-2">
              <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value as DemoEnquiryStatus)}>
                {ENQUIRY_STATUSES.map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
              </select>
              <button className={btnPrimary} onClick={() => status !== enquiry.status && onUpdate({ status })}>Apply</button>
            </div>
          </div>
          <div>
            <label className={labelCls}>Lead source</label>
            <select
              className={inputCls}
              value={enquiry.leadSource || ''}
              onChange={(e) => onUpdate({ leadSource: (e.target.value || undefined) as LeadSource | undefined })}
            >
              <option value="">Not set</option>
              {LEAD_SOURCES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Assigned to</label>
            <select
              className={inputCls}
              value={enquiry.assignedTo || ''}
              onChange={(e) => onUpdate({ assignedTo: e.target.value })}
            >
              <option value="">Unassigned</option>
              {admins.map((a) => (
                <option key={a.id} value={a.id}>{a.name}{a.username ? ` (@${a.username})` : ''}</option>
              ))}
              {enquiry.assignedTo && !admins.some((a) => a.id === enquiry.assignedTo) && (
                <option value={enquiry.assignedTo}>{enquiry.assignedTo} (unknown)</option>
              )}
            </select>
          </div>
          <div className="md:col-span-2">
            <label className={labelCls}>Internal notes</label>
            <textarea className={inputCls} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
            <button className={btnGhost + ' mt-1'} onClick={() => onUpdate({ adminNotes: notes })}>Save notes</button>
          </div>
        </div>

        {(enquiry.statusHistory?.length || 0) > 0 && (
          <div className="mb-4">
            <div className="text-xs font-semibold text-slate-500 uppercase mb-1">History</div>
            <div className="space-y-1 text-xs text-slate-600">
              {[...enquiry.statusHistory].reverse().map((h, i) => (
                <div key={i}>• {h.status.replace(/_/g, ' ')} — {fmtDate(h.at)}{h.note ? ` (${h.note})` : ''}</div>
              ))}
            </div>
          </div>
        )}

        {(enquiry.demoVendorId || enquiry.convertedSubscriptionId || quoteInfo) && (
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold text-slate-400 uppercase mr-1">Related records</span>
            {enquiry.demoVendorId && onOpenVendor && (
              <button className={btnGhost} onClick={() => onOpenVendor(enquiry.demoVendorId!)}>
                <UserCheck className="w-3.5 h-3.5" /> Vendor 360{isConverted ? ' (customer)' : ' (demo)'}
              </button>
            )}
            {onNavigate && (
              <>
                <button className={btnGhost} onClick={() => onNavigate('demos')}>Demo accounts</button>
                <button className={btnGhost} onClick={() => onNavigate('quotations', { lead: enquiry.id })}>Quotations</button>
                {enquiry.convertedSubscriptionId && <button className={btnGhost} onClick={() => onNavigate('subscriptions')}>Subscription</button>}
                {enquiry.convertedSubscriptionId && <button className={btnGhost} onClick={() => onNavigate('revenue')}>Payments</button>}
              </>
            )}
          </div>
        )}

        <div className="border-t border-slate-100 pt-4 space-y-3">
          {isConverted ? (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-sm text-emerald-800">
              This lead is converted to a customer account
              {enquiry.demoVendorId ? ` (vendor ${enquiry.demoVendorId})` : ''}
              {enquiry.convertedSubscriptionId ? ` · subscription ${enquiry.convertedSubscriptionId}` : ''}.
            </div>
          ) : !enquiry.demoVendorId ? (
            <>
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label className={labelCls}>Demo plan</label>
                  <select className={inputCls + ' w-44'} value={planId} onChange={(e) => setPlanId(e.target.value)}>
                    {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Access (days)</label>
                  <input className={inputCls + ' w-24'} type="number" min={1} max={90} value={accessDays} onChange={(e) => setAccessDays(Number(e.target.value) || 14)} />
                </div>
                <label className="flex items-center gap-2 text-sm text-slate-700 pb-2 cursor-pointer">
                  <input type="checkbox" checked={sampleData} onChange={(e) => setSampleData(e.target.checked)} className="rounded" /> Sample menu data
                </label>
                <button className={btnPrimary} disabled={provisioning} onClick={() => onProvision({ planId: planId || undefined, accessDays, sampleData })}>
                  {provisioning ? 'Provisioning…' : 'Provision Demo Account'}
                </button>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                <div className="text-xs font-semibold text-slate-600 uppercase">Or convert directly to a customer</div>
                <div className="flex flex-wrap items-end gap-3">
                  <div>
                    <label className={labelCls}>Plan (optional)</label>
                    <select className={inputCls + ' w-44'} value={customerPlanId} onChange={(e) => setCustomerPlanId(e.target.value)}>
                      <option value="">No plan yet</option>
                      {plans.filter((p) => !p.customQuote).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={labelCls}>Billing</label>
                    <select className={inputCls + ' w-32'} value={customerInterval} onChange={(e) => setCustomerInterval(e.target.value as BillingInterval)}>
                      {INTERVALS.filter((i) => i.key !== 'one_time').map((i) => <option key={i.key} value={i.key}>{i.label}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={labelCls}>Tables</label>
                    <input className={inputCls + ' w-20'} type="number" min={1} max={60} value={customerTables} onChange={(e) => setCustomerTables(e.target.value === '' ? '' : Number(e.target.value))} />
                  </div>
                  <button
                    className={btnPrimary}
                    disabled={convertingCustomer}
                    onClick={() => onConvertCustomer({ planId: customerPlanId || undefined, billingInterval: customerInterval, tableCount: customerTables === '' ? undefined : customerTables })}
                  >
                    {convertingCustomer ? 'Converting…' : 'Convert to Customer'}
                  </button>
                </div>
                <p className="text-[11px] text-slate-500">Creates a live vendor account with subscription-required access. Credentials are shown once.</p>
              </div>
            </>
          ) : (
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className={labelCls}>Convert to paid plan</label>
                <select className={inputCls + ' w-44'} value={planId} onChange={(e) => setPlanId(e.target.value)}>
                  {plans.filter((p) => !p.customQuote).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
              <button className={btnPrimary} disabled={converting || !planId} onClick={() => onConvert({ planId, billingInterval: 'monthly' })}>
                {converting ? 'Converting…' : 'Convert to Paid'}
              </button>
            </div>
          )}
          <div className="flex justify-between items-center">
            <div>
              {onCreateQuotation && (
                <button className={btnPrimary} onClick={onCreateQuotation}>
                  <FileText className="w-4 h-4" /> Create Quotation
                </button>
              )}
            </div>
            <button className={btnGhost + ' text-red-600 border-red-200 hover:bg-red-50'} onClick={onDelete}><Trash2 className="w-4 h-4" /> Delete enquiry</button>
          </div>
        </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Manual lead creation (Phase 9.1)
// ---------------------------------------------------------------------------
function LeadFormModal({ plans, admins, apiFetch, onClose, onCreated }: {
  plans: SubscriptionPlan[];
  admins: { id: string; name: string; username?: string; email?: string }[];
  apiFetch: ReturnType<typeof useAuth>['apiFetch'];
  onClose: () => void;
  onCreated: () => void;
}) {
  const [form, setForm] = useState({
    name: '', restaurantName: '', phone: '', email: '',
    leadSource: 'phone' as LeadSource,
    priority: 'normal' as 'low' | 'normal' | 'high',
    restaurantType: '', tableCount: '', city: '',
    preferredContactMethod: 'phone' as 'phone' | 'email' | 'whatsapp',
    currentSystem: '', selectedPlanId: '', message: '', adminNotes: '', assignedTo: '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async () => {
    if (!form.name.trim() || !form.restaurantName.trim() || !form.phone.trim() || !form.email.trim()) {
      setError('Name, restaurant, phone and email are required.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await apiFetch('/api/admin/saas/leads', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          tableCount: form.tableCount ? Number(form.tableCount) : undefined,
          selectedPlanId: form.selectedPlanId || undefined,
        }),
      });
      onCreated();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal onClose={onClose} panelClassName="max-w-2xl max-h-[90vh] overflow-y-auto p-6" ariaLabel="Add lead">
        <div className="flex items-start justify-between mb-4">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-950">Add Lead</h2>
            <p className="text-xs text-slate-500 mt-0.5">Manually create a sales lead — it enters the same pipeline as website enquiries.</p>
          </div>
          <button className={btnGhost} onClick={onClose}><X className="w-4 h-4" /></button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div><label className={labelCls}>Full name *</label><input className={inputCls} value={form.name} onChange={set('name')} /></div>
          <div><label className={labelCls}>Restaurant name *</label><input className={inputCls} value={form.restaurantName} onChange={set('restaurantName')} /></div>
          <div><label className={labelCls}>Phone *</label><input className={inputCls} value={form.phone} onChange={set('phone')} /></div>
          <div><label className={labelCls}>Email *</label><input className={inputCls} type="email" value={form.email} onChange={set('email')} /></div>
          <div>
            <label className={labelCls}>Lead source</label>
            <select className={inputCls} value={form.leadSource} onChange={set('leadSource')}>
              {LEAD_SOURCES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Priority</label>
            <select className={inputCls} value={form.priority} onChange={set('priority')}>
              <option value="low">Low</option>
              <option value="normal">Normal</option>
              <option value="high">High</option>
            </select>
          </div>
          <div><label className={labelCls}>Restaurant type</label><input className={inputCls} value={form.restaurantType} onChange={set('restaurantType')} placeholder="e.g. Fine Dining" /></div>
          <div><label className={labelCls}>Tables</label><input className={inputCls} type="number" min={1} value={form.tableCount} onChange={set('tableCount')} /></div>
          <div><label className={labelCls}>City</label><input className={inputCls} value={form.city} onChange={set('city')} /></div>
          <div>
            <label className={labelCls}>Preferred contact</label>
            <select className={inputCls} value={form.preferredContactMethod} onChange={set('preferredContactMethod')}>
              <option value="phone">Phone</option>
              <option value="whatsapp">WhatsApp</option>
              <option value="email">Email</option>
            </select>
          </div>
          <div><label className={labelCls}>Current system</label><input className={inputCls} value={form.currentSystem} onChange={set('currentSystem')} placeholder="e.g. Excel, other POS" /></div>
          <div>
            <label className={labelCls}>Interested plan</label>
            <select className={inputCls} value={form.selectedPlanId} onChange={set('selectedPlanId')}>
              <option value="">None</option>
              {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Assign to</label>
            <select className={inputCls} value={form.assignedTo} onChange={set('assignedTo')}>
              <option value="">Unassigned</option>
              {admins.map((a) => <option key={a.id} value={a.id}>{a.name}{a.username ? ` (@${a.username})` : ''}</option>)}
            </select>
          </div>
          <div className="md:col-span-2"><label className={labelCls}>Notes</label><textarea className={inputCls} rows={2} value={form.message} onChange={set('message')} placeholder="Requirements, context…" /></div>
          <div className="md:col-span-2"><label className={labelCls}>Internal notes</label><textarea className={inputCls} rows={2} value={form.adminNotes} onChange={set('adminNotes')} /></div>
        </div>

        {error && <div className="mt-3 p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>}

        <div className="flex justify-end gap-2 mt-5">
          <button className={btnGhost} onClick={onClose}>Cancel</button>
          <button className={btnPrimary} disabled={saving} onClick={() => void submit()}>
            {saving ? 'Creating…' : 'Create Lead'}
          </button>
        </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Subscriptions tab
// ---------------------------------------------------------------------------
interface SubRow extends VendorSubscription {
  effectiveStatus?: SubscriptionStatus;
  vendorName?: string;
  vendorSlug?: string;
  vendorStatus?: string;
  planName?: string;
}

function SubscriptionsTab({ apiFetch, onOpenVendor }: { apiFetch: ReturnType<typeof useAuth>['apiFetch']; onOpenVendor?: (vendorId: string) => void }) {
  const toast = useToast();
  const [subs, setSubs] = useState<SubRow[]>([]);
  const [vendors, setVendors] = useState<{ id: string; name: string }[]>([]);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [detail, setDetail] = useState<SubscriptionDetail | null>(null);
  const [cancelTarget, setCancelTarget] = useState<SubRow | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [assignVendorId, setAssignVendorId] = useState('');
  const [assignPlanId, setAssignPlanId] = useState('');
  const [assignInterval, setAssignInterval] = useState<BillingInterval>('monthly');
  const [assignCoupon, setAssignCoupon] = useState('');
  const [assignNotice, setAssignNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [s, v, p] = await Promise.all([
        apiFetch<{ subscriptions: SubRow[] }>('/api/admin/saas/subscriptions'),
        apiFetch<{ vendors: { id: string; settings: { restaurantName: string } }[] }>('/api/admin/vendors'),
        apiFetch<{ plans: SubscriptionPlan[] }>('/api/admin/saas/plans'),
      ]);
      setSubs(s.subscriptions);
      setVendors(v.vendors.map((x) => ({ id: x.id, name: x.settings.restaurantName })));
      setPlans(p.plans);
    } catch (e) { setError((e as Error).message); }
    finally { setLoading(false); }
  }, [apiFetch]);

  useEffect(() => { void load(); }, [load]);

  const openVendor = async (vendorId: string) => {
    const data = await apiFetch<typeof detail>(`/api/admin/saas/vendors/${vendorId}/subscription`);
    setDetail(data);
  };

  const assign = async () => {
    if (!assignVendorId) return;
    setAssignNotice('');
    try {
      const data = await apiFetch<{ coupon?: { discountAmountPaise: number; finalAmountPaise: number }; couponError?: string }>(
        `/api/admin/saas/vendors/${assignVendorId}/subscription`,
        {
          method: 'POST',
          body: JSON.stringify({
            planId: assignPlanId || undefined,
            billingInterval: assignInterval,
            status: 'active',
            paymentStatus: 'manual',
            couponCode: assignCoupon.trim() || undefined,
          }),
        }
      );
      if (data.coupon) setAssignNotice(`Coupon applied — discount ${(data.coupon.discountAmountPaise / 100).toLocaleString('en-IN')} (manual billing, not collected revenue).`);
      if (data.couponError) setAssignNotice(`Subscription created but coupon failed: ${data.couponError}`);
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    setAssignVendorId(''); setAssignPlanId(''); setAssignCoupon('');
    void load();
  };

  const cancelSubscription = async () => {
    if (!cancelTarget) return;
    setCancelBusy(true);
    try {
      await apiFetch(`/api/admin/saas/subscriptions/${cancelTarget.id}`, { method: 'DELETE' });
      toast.success(`Subscription for ${cancelTarget.vendorName || cancelTarget.vendorId} cancelled.`);
      setCancelTarget(null);
      void load();
    } catch (e) {
      toast.error((e as Error).message || 'Failed to cancel subscription.');
    } finally {
      setCancelBusy(false);
    }
  };

  const subscribedVendorIds = new Set(subs.map((s) => s.vendorId));
  const unsubscribed = vendors.filter((v) => !subscribedVendorIds.has(v.id));

  // Renewal overview (Module 9.3): paid/trial subs only — demos are managed in
  // the Demo Accounts tab, cancelled/expired excluded from "upcoming".
  const renewals = useMemo(() => subs
    .filter((s) => !s.isDemo)
    .map((s) => {
      const end = s.currentPeriodEnd || s.trialEndsAt;
      const endMs = end ? Date.parse(end) : NaN;
      const plan = plans.find((p) => p.id === s.planId);
      const amount = plan?.prices?.[s.billingInterval || 'monthly'];
      return {
        sub: s,
        end,
        days: Number.isFinite(endMs) ? Math.ceil((endMs - Date.now()) / 86400_000) : undefined,
        amount,
        currency: plan?.currency || '₹',
        status: s.effectiveStatus || s.status,
      };
    })
    .filter((r) => r.end)
    .sort((a, b) => (a.days ?? 9999) - (b.days ?? 9999)), [subs, plans]);
  const dueSoon = renewals.filter((r) => r.status !== 'expired' && r.status !== 'cancelled' && (r.days ?? 9999) <= 7);
  const expiredSubs = renewals.filter((r) => r.status === 'expired');

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className={cardCls + ' p-4'}>
          <div className="text-xs text-slate-500">Upcoming renewals</div>
          <div className="text-2xl font-bold text-slate-950">{renewals.filter((r) => r.status !== 'expired' && r.status !== 'cancelled').length}</div>
        </div>
        <div className={cardCls + ' p-4'}>
          <div className="text-xs text-slate-500">Due within 7 days</div>
          <div className="text-2xl font-bold text-amber-600">{dueSoon.length}</div>
        </div>
        <div className={cardCls + ' p-4'}>
          <div className="text-xs text-slate-500">Expired subscriptions</div>
          <div className="text-2xl font-bold text-red-600">{expiredSubs.length}</div>
        </div>
      </div>

      {renewals.length > 0 && (
        <div className={cardCls + ' overflow-hidden'}>
          <div className="px-4 py-3 border-b border-slate-100 text-xs font-semibold text-slate-500 uppercase">Renewal schedule</div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400 border-b border-slate-100">
                  <th className="px-4 py-2">Vendor</th>
                  <th className="px-4 py-2">Plan</th>
                  <th className="px-4 py-2">Renewal date</th>
                  <th className="px-4 py-2">Interval</th>
                  <th className="px-4 py-2">Amount due</th>
                  <th className="px-4 py-2">Days left</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {renewals.slice(0, 25).map((r) => (
                  <tr key={r.sub.id}>
                    <td className="px-4 py-2 font-medium text-slate-800">{r.sub.vendorName || r.sub.vendorId}</td>
                    <td className="px-4 py-2 text-slate-600 text-xs">{r.sub.planName || r.sub.planId || 'Custom'}</td>
                    <td className="px-4 py-2 text-xs text-slate-500 whitespace-nowrap">{fmtDate(r.end)}</td>
                    <td className="px-4 py-2 text-xs text-slate-500">{(r.sub.billingInterval || '—').replace('_', '-')}</td>
                    <td className="px-4 py-2 text-xs text-slate-600">{r.amount !== undefined ? `${r.currency} ${r.amount}` : '—'}</td>
                    <td className="px-4 py-2">
                      {r.status === 'expired' ? <Badge tone="red">expired</Badge> : r.days === undefined ? '—' : (
                        <Badge tone={r.days <= 7 ? 'amber' : 'green'}>{r.days}d</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className={cardCls + ' p-4'}>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className={labelCls}>Vendor</label>
            <select className={inputCls + ' w-64'} value={assignVendorId} onChange={(e) => setAssignVendorId(e.target.value)}>
              <option value="">Select vendor…</option>
              {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Plan</label>
            <select className={inputCls + ' w-44'} value={assignPlanId} onChange={(e) => setAssignPlanId(e.target.value)}>
              <option value="">Custom / none</option>
              {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Interval</label>
            <select className={inputCls + ' w-36'} value={assignInterval} onChange={(e) => setAssignInterval(e.target.value as BillingInterval)}>
              {INTERVALS.map((i) => <option key={i.key} value={i.key}>{i.label}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Coupon code (optional)</label>
            <input className={inputCls + ' w-36 uppercase'} placeholder="e.g. LAUNCH20" value={assignCoupon} onChange={(e) => setAssignCoupon(e.target.value)} />
          </div>
          <button className={btnPrimary} disabled={!assignVendorId} onClick={() => void assign()}>Assign Subscription</button>
        </div>
        {assignNotice && <p className="text-xs text-emerald-600 mt-2">{assignNotice}</p>}
        {unsubscribed.length > 0 && (
          <p className="text-xs text-slate-500 mt-2">{unsubscribed.length} vendor(s) have no subscription — they retain grandfathered full access until assigned.</p>
        )}
      </div>

      {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>}

      <div className={cardCls + ' overflow-hidden'}>
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-500 uppercase tracking-wide">
            <tr>
              <th className="px-4 py-3">Vendor</th>
              <th className="px-4 py-3">Plan</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Period End</th>
              <th className="px-4 py-3">Payment</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">Loading…</td></tr>
            ) : subs.length === 0 ? (
              <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">No subscriptions yet.</td></tr>
            ) : subs.map((s) => (
              <tr key={s.id} className="hover:bg-slate-50">
                <td className="px-4 py-3">
                  <div className="font-medium text-slate-900">
                    {s.vendorName || s.vendorId}
                    {onOpenVendor && (
                      <button className="ml-2 text-[11px] text-sky-600 hover:underline" onClick={() => onOpenVendor(s.vendorId)}>360</button>
                    )}
                  </div>
                  <div className="text-xs text-slate-500">{s.vendorSlug}{s.isDemo ? ' · DEMO' : ''}</div>
                </td>
                <td className="px-4 py-3">{s.planName || 'Custom'}</td>
                <td className="px-4 py-3"><Badge tone={statusTone(s.effectiveStatus || s.status)}>{(s.effectiveStatus || s.status)}{s.isTrial ? ' (trial)' : ''}</Badge></td>
                <td className="px-4 py-3 text-slate-600 text-xs">{fmtDate(s.isDemo ? s.demoExpiresAt : s.currentPeriodEnd)}</td>
                <td className="px-4 py-3"><Badge tone={s.paymentStatus === 'paid' ? 'green' : 'amber'}>{s.paymentStatus}</Badge></td>
                <td className="px-4 py-3 text-right">
                  <div className="inline-flex items-center gap-1">
                    <button
                      className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
                      title="Edit subscription"
                      onClick={() => void openVendor(s.vendorId)}
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      className="p-1.5 rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-600 cursor-pointer disabled:opacity-40"
                      title={s.status === 'cancelled' ? 'Already cancelled' : 'Cancel subscription'}
                      disabled={s.status === 'cancelled'}
                      onClick={() => setCancelTarget(s)}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ConfirmDeleteModal
        open={Boolean(cancelTarget)}
        title="Cancel Subscription"
        itemName={cancelTarget ? `${cancelTarget.vendorName || cancelTarget.vendorId} — ${cancelTarget.planName || cancelTarget.planId || 'Custom'}` : undefined}
        description="This cancels the vendor's subscription — they immediately lose plan-gated features on their next request. The subscription record, payment history and audit trail are preserved; this cannot be undone from this screen."
        confirmLabel="Cancel Subscription"
        deleting={cancelBusy}
        onCancel={() => setCancelTarget(null)}
        onConfirm={() => void cancelSubscription()}
      />

      <AnimatePresence>
      {detail && (
        <SubscriptionDetailModal
          key={detail.vendorId}
          detail={detail}
          apiFetch={apiFetch}
          onOpenVendor={onOpenVendor}
          onClose={() => setDetail(null)}
          onChanged={() => { void load(); void openVendor(detail.vendorId); }}
        />
      )}
      </AnimatePresence>
    </div>
  );
}

interface SubscriptionDetail {
  vendorId: string;
  subscription?: VendorSubscription;
  entitlements?: { mode: string; status: string; daysRemaining?: number };
  usage?: Record<string, number>;
  history: SubscriptionHistoryEntry[];
}

function SubscriptionDetailModal({ detail, apiFetch, onOpenVendor, onClose, onChanged }: {
  detail: SubscriptionDetail;
  apiFetch: ReturnType<typeof useAuth>['apiFetch'];
  onOpenVendor?: (vendorId: string) => void;
  onClose: () => void;
  onChanged: () => void;
}) {
  const sub = detail.subscription;
  const [extendDays, setExtendDays] = useState(30);
  const [error, setError] = useState('');

  const act = async (fn: () => Promise<unknown>) => {
    setError('');
    try { await fn(); onChanged(); } catch (e) { setError((e as Error).message); }
  };

  return (
    <Modal onClose={onClose} panelClassName="max-w-xl max-h-[90vh] overflow-y-auto p-6" ariaLabel="Subscription detail">
        <div className="flex items-start justify-between mb-4">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-950">Subscription — {detail.vendorId}</h2>
            {detail.entitlements && (
              <div className="text-xs text-slate-500 mt-1">
                Mode: {detail.entitlements.mode} · Status: {detail.entitlements.status}
                {detail.entitlements.daysRemaining !== undefined ? ` · ${detail.entitlements.daysRemaining} days left` : ''}
              </div>
            )}
          </div>
          <div className="flex items-center gap-2">
            {onOpenVendor && (
              <button className={btnGhost} onClick={() => onOpenVendor(detail.vendorId)}>
                <UserCheck className="w-3.5 h-3.5" /> Vendor 360
              </button>
            )}
            <button className={btnGhost} onClick={onClose}><X className="w-4 h-4" /></button>
          </div>
        </div>
        {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700 mb-3">{error}</div>}

        {sub ? (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-x-6 gap-y-1.5">
              <div><span className="text-slate-400">Plan:</span> {sub.planId || 'Custom'}</div>
              <div><span className="text-slate-400">Status:</span> {sub.status}{sub.isTrial ? ' (trial)' : ''}{sub.isDemo ? ' (demo)' : ''}</div>
              <div><span className="text-slate-400">Interval:</span> {sub.billingInterval || '—'}</div>
              <div><span className="text-slate-400">Payment:</span> {sub.paymentStatus}</div>
              <div><span className="text-slate-400">Period:</span> {fmtDate(sub.currentPeriodStart)} → {fmtDate(sub.currentPeriodEnd)}</div>
              <div><span className="text-slate-400">Trial ends:</span> {fmtDate(sub.trialEndsAt)}</div>
              {sub.isDemo && <div><span className="text-slate-400">Demo expires:</span> {fmtDate(sub.demoExpiresAt)}</div>}
            </div>

            <div>
              <div className="text-xs font-semibold text-slate-500 uppercase mb-1">Usage vs limits</div>
              <div className="flex flex-wrap gap-2">
                {Object.entries(detail.usage || {}).map(([k, v]) => (
                  <Badge key={k} tone="slate">{k.replace(/_/g, ' ')}: {v}</Badge>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {SUB_STATUSES.map((s) => (
                <button key={s} className={btnGhost} onClick={() => void act(() => apiFetch(`/api/admin/saas/subscriptions/${sub.id}`, { method: 'PATCH', body: JSON.stringify({ status: s }) }))}>
                  Set {s}
                </button>
              ))}
            </div>
            <div className="flex items-end gap-2">
              <div>
                <label className={labelCls}>Extend (days)</label>
                <input className={inputCls + ' w-24'} type="number" min={1} value={extendDays} onChange={(e) => setExtendDays(Number(e.target.value) || 30)} />
              </div>
              <button className={btnPrimary} onClick={() => void act(() => apiFetch(`/api/admin/saas/subscriptions/${sub.id}/extend`, { method: 'POST', body: JSON.stringify({ days: extendDays }) }))}>Extend</button>
            </div>
            {sub.adminNotes && <div className="text-xs text-slate-500">Notes: {sub.adminNotes}</div>}
          </div>
        ) : (
          <p className="text-sm text-slate-500">This vendor has no subscription record — grandfathered full access. Use "Assign Subscription" on the main tab to put them on a plan.</p>
        )}

        <div className="mt-5">
          <div className="text-xs font-semibold text-slate-500 uppercase mb-1">History</div>
          <div className="space-y-1 text-xs text-slate-600 max-h-40 overflow-y-auto">
            {detail.history.length === 0 && <div className="text-slate-400">No history yet.</div>}
            {detail.history.map((h) => (
              <div key={h.id}>• {h.action} — {fmtDate(h.createdAt)}{h.notes ? ` (${h.notes})` : ''}</div>
            ))}
          </div>
        </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// History tab
// ---------------------------------------------------------------------------
function HistoryTab({ apiFetch }: { apiFetch: ReturnType<typeof useAuth>['apiFetch'] }) {
  const toast = useToast();
  const [history, setHistory] = useState<SubscriptionHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [editTarget, setEditTarget] = useState<SubscriptionHistoryEntry | null>(null);
  const [editNotes, setEditNotes] = useState('');
  const [editBusy, setEditBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<SubscriptionHistoryEntry | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<{ history: SubscriptionHistoryEntry[] }>('/api/admin/saas/subscription-history');
      setHistory(data.history);
    } finally { setLoading(false); }
  }, [apiFetch]);

  useEffect(() => { void load(); }, [load]);

  const openEdit = (h: SubscriptionHistoryEntry) => {
    setEditTarget(h);
    setEditNotes(h.notes || '');
  };

  const saveNotes = async () => {
    if (!editTarget) return;
    setEditBusy(true);
    try {
      await apiFetch(`/api/admin/saas/subscription-history/${editTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ notes: editNotes }),
      });
      toast.success('History note updated.');
      setEditTarget(null);
      await load();
    } catch (e) {
      toast.error((e as Error).message || 'Failed to update note.');
    } finally {
      setEditBusy(false);
    }
  };

  const removeEntry = async () => {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    try {
      await apiFetch(`/api/admin/saas/subscription-history/${deleteTarget.id}`, { method: 'DELETE' });
      toast.success('History entry deleted.');
      setDeleteTarget(null);
      await load();
    } catch (e) {
      toast.error((e as Error).message || 'Failed to delete history entry.');
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <div className={cardCls + ' overflow-hidden'}>
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-left text-xs text-slate-500 uppercase tracking-wide">
          <tr>
            <th className="px-4 py-3">When</th>
            <th className="px-4 py-3">Vendor</th>
            <th className="px-4 py-3">Action</th>
            <th className="px-4 py-3">Plan change</th>
            <th className="px-4 py-3">Notes</th>
            <th className="px-4 py-3 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {loading ? (
            <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">Loading…</td></tr>
          ) : history.length === 0 ? (
            <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">No subscription history yet.</td></tr>
          ) : history.map((h) => (
            <tr key={h.id} className="hover:bg-slate-50">
              <td className="px-4 py-3 text-slate-500 text-xs whitespace-nowrap">{fmtDate(h.createdAt)}</td>
              <td className="px-4 py-3 font-mono text-xs text-slate-700">{h.vendorId}</td>
              <td className="px-4 py-3"><Badge tone={statusTone(h.action)}>{h.action.replace(/_/g, ' ')}</Badge></td>
              <td className="px-4 py-3 text-xs text-slate-500">{h.fromPlanId || '—'} → {h.toPlanId || '—'}</td>
              <td className="px-4 py-3 text-xs text-slate-500 max-w-xs truncate" title={h.notes}>{h.notes || '—'}</td>
              <td className="px-4 py-3 text-right">
                <div className="inline-flex items-center gap-1">
                  <button
                    className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
                    title="Edit note"
                    onClick={() => openEdit(h)}
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    className="p-1.5 rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                    title="Delete entry"
                    onClick={() => setDeleteTarget(h)}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <AnimatePresence>
      {editTarget && (
        <Modal onClose={() => setEditTarget(null)} panelClassName="max-w-md p-6" ariaLabel="Edit history note" disableBackdropClose={editBusy}>
          <h2 className="font-display text-lg font-bold text-slate-950">Edit history note</h2>
          <p className="text-xs text-slate-500 mt-1">
            {editTarget.action.replace(/_/g, ' ')} · {editTarget.vendorId} · {fmtDate(editTarget.createdAt)}
          </p>
          <div className="mt-4">
            <label className={labelCls}>Notes</label>
            <textarea
              className={inputCls + ' min-h-24 resize-y'}
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
              placeholder="Audit note…"
            />
          </div>
          <p className="text-[11px] text-slate-400 mt-2">Only the note text can be corrected — action, vendor and timestamp are immutable audit fields.</p>
          <div className="flex justify-end gap-2 mt-5">
            <button className={btnGhost} disabled={editBusy} onClick={() => setEditTarget(null)}>Cancel</button>
            <button className={btnPrimary} disabled={editBusy} onClick={() => void saveNotes()}>
              {editBusy ? 'Saving…' : 'Save note'}
            </button>
          </div>
        </Modal>
      )}
      </AnimatePresence>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete History Entry"
        itemName={deleteTarget ? `${deleteTarget.action.replace(/_/g, ' ')} — ${deleteTarget.vendorId} · ${fmtDate(deleteTarget.createdAt)}` : undefined}
        description="This permanently removes the entry from the subscription audit trail. Use this only for erroneous test entries — legitimate history should be preserved. This action cannot be undone."
        confirmLabel="Delete Entry"
        deleting={deleteBusy}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void removeEntry()}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Demo Accounts tab (Module 9.2 — automated demo expiry management)
// ---------------------------------------------------------------------------
function DemosTab({ apiFetch, onOpenVendor }: { apiFetch: ReturnType<typeof useAuth>['apiFetch']; onOpenVendor?: (vendorId: string) => void }) {
  const toast = useToast();
  const [demos, setDemos] = useState<DemoSubscriptionInfo[]>([]);
  const [notifications, setNotifications] = useState<SaasNotification[]>([]);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [extendDays, setExtendDays] = useState<Record<string, number>>({});
  const [convertPlan, setConvertPlan] = useState<Record<string, string>>({});
  const [editDemo, setEditDemo] = useState<DemoSubscriptionInfo | null>(null);
  const [editExpiry, setEditExpiry] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editBusy, setEditBusy] = useState(false);
  const [deleteDemo, setDeleteDemo] = useState<DemoSubscriptionInfo | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [d, n, p] = await Promise.all([
        apiFetch<{ demos: DemoSubscriptionInfo[] }>('/api/admin/saas/demos'),
        apiFetch<{ notifications: SaasNotification[] }>('/api/admin/saas/notifications?limit=200'),
        apiFetch<{ plans: SubscriptionPlan[] }>('/api/admin/saas/plans'),
      ]);
      setDemos(d.demos);
      setNotifications(n.notifications);
      setPlans(p.plans.filter((x) => x.active && !x.archived));
    } catch (e) { setError((e as Error).message); }
    finally { setLoading(false); }
  }, [apiFetch]);

  useEffect(() => { void load(); }, [load]);

  const act = async (key: string, fn: () => Promise<unknown>, okMsg: string) => {
    setBusy(key); setError(''); setNotice('');
    try {
      await fn();
      setNotice(okMsg);
      await load();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(null); }
  };

  const expiringSoon = demos.filter((d) => !d.expired && (d.daysRemaining ?? 99) <= 3).length;
  const expiredCount = demos.filter((d) => d.expired).length;

  const openEdit = (d: DemoSubscriptionInfo) => {
    setEditDemo(d);
    setEditExpiry(d.subscription.demoExpiresAt ? d.subscription.demoExpiresAt.slice(0, 10) : '');
    setEditNotes(d.subscription.adminNotes || '');
  };

  const saveDemo = async () => {
    if (!editDemo) return;
    setEditBusy(true);
    try {
      await apiFetch(`/api/admin/saas/demos/${editDemo.subscription.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          demoExpiresAt: editExpiry ? new Date(`${editExpiry}T23:59:59.999Z`).toISOString() : undefined,
          adminNotes: editNotes,
        }),
      });
      toast.success('Demo account updated.');
      setEditDemo(null);
      await load();
    } catch (e) {
      toast.error((e as Error).message || 'Failed to update demo.');
    } finally {
      setEditBusy(false);
    }
  };

  const endDemo = async () => {
    if (!deleteDemo) return;
    setDeleteBusy(true);
    try {
      await apiFetch(`/api/admin/saas/demos/${deleteDemo.subscription.id}`, { method: 'DELETE' });
      toast.success(`Demo account for ${deleteDemo.vendorName || deleteDemo.subscription.vendorId} ended.`);
      setDeleteDemo(null);
      await load();
    } catch (e) {
      toast.error((e as Error).message || 'Failed to end demo.');
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className={cardCls + ' p-4'}>
          <div className="text-xs text-slate-500">Demo accounts</div>
          <div className="text-2xl font-bold text-slate-950">{demos.length}</div>
        </div>
        <div className={cardCls + ' p-4'}>
          <div className="text-xs text-slate-500">Expiring within 3 days</div>
          <div className="text-2xl font-bold text-amber-600">{expiringSoon}</div>
        </div>
        <div className={cardCls + ' p-4'}>
          <div className="text-xs text-slate-500">Expired</div>
          <div className="text-2xl font-bold text-red-600">{expiredCount}</div>
        </div>
      </div>

      {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>}
      {notice && <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-700">{notice}</div>}

      <div className={cardCls + ' overflow-hidden'}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400 border-b border-slate-100">
                <th className="px-4 py-3">Restaurant</th>
                <th className="px-4 py-3">Plan</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Demo expires</th>
                <th className="px-4 py-3">Remaining</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">Loading…</td></tr>
              ) : demos.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">No demo accounts yet.</td></tr>
              ) : demos.map((d) => {
                const sub = d.subscription;
                const days = d.daysRemaining;
                return (
                  <tr key={sub.id} className="align-top">
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">
                        {d.vendorName || sub.vendorId}
                        {onOpenVendor && (
                          <button className="ml-2 text-[11px] text-sky-600 hover:underline" onClick={() => onOpenVendor(sub.vendorId)}>360</button>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono">{d.vendorSlug || sub.vendorId}</div>
                    </td>
                    <td className="px-4 py-3 text-slate-600 text-xs">{sub.planId || '—'}</td>
                    <td className="px-4 py-3"><Badge tone={statusTone(d.effectiveStatus)}>{d.effectiveStatus}</Badge></td>
                    <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">{fmtDate(sub.demoExpiresAt)}</td>
                    <td className="px-4 py-3">
                      {days === undefined ? '—' : d.expired ? <Badge tone="red">expired</Badge> : (
                        <Badge tone={days <= 3 ? 'amber' : 'green'}>{days}d left</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <input
                          className={inputCls + ' !w-16 !py-1 !px-2 text-xs'}
                          type="number" min={1} max={365}
                          placeholder="days"
                          value={extendDays[sub.id] ?? 7}
                          onChange={(e) => setExtendDays({ ...extendDays, [sub.id]: Number(e.target.value) || 7 })}
                        />
                        <button
                          className={btnGhost}
                          disabled={busy === sub.id}
                          onClick={() => void act(`${sub.id}-ext`, () => apiFetch(`/api/admin/saas/subscriptions/${sub.id}/extend`, { method: 'POST', body: JSON.stringify({ days: extendDays[sub.id] ?? 7 }) }), 'Demo extended.')}
                        >Extend</button>
                        <select
                          className={inputCls + ' !w-32 !py-1 !px-2 text-xs'}
                          value={convertPlan[sub.id] || ''}
                          onChange={(e) => setConvertPlan({ ...convertPlan, [sub.id]: e.target.value })}
                        >
                          <option value="">Convert to…</option>
                          {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </select>
                        <button
                          className={btnPrimary + ' !px-3 !py-1 !text-xs'}
                          disabled={busy === sub.id || !convertPlan[sub.id]}
                          onClick={() => void act(`${sub.id}-conv`, () => apiFetch(`/api/admin/saas/demos/${sub.id}/convert`, { method: 'POST', body: JSON.stringify({ planId: convertPlan[sub.id], billingInterval: 'monthly' }) }), 'Demo converted to paid subscription.')}
                        >Convert</button>
                        <button
                          className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
                          title="Edit demo"
                          onClick={() => openEdit(d)}
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          className="p-1.5 rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-600 cursor-pointer disabled:opacity-40"
                          title={sub.status === 'cancelled' ? 'Demo already ended' : 'End demo early'}
                          disabled={sub.status === 'cancelled' || deleteBusy}
                          onClick={() => setDeleteDemo(d)}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className={cardCls + ' p-4'}>
        <div className="text-xs font-semibold text-slate-500 uppercase mb-2">SaaS notification history — demo expiry &amp; subscription renewal reminders</div>
        {notifications.length === 0 ? (
          <p className="text-sm text-slate-400">No demo notifications yet — reminders are queued automatically by the hourly SaaS job.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-[10px] uppercase tracking-wide text-slate-400 border-b border-slate-100">
                  <th className="py-2 pr-3">When</th>
                  <th className="py-2 pr-3">Kind</th>
                  <th className="py-2 pr-3">Channel</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Scheduled</th>
                  <th className="py-2">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {notifications.slice(0, 50).map((n) => (
                  <tr key={n.id}>
                    <td className="py-2 pr-3 text-slate-500 whitespace-nowrap">{fmtDate(n.createdAt)}</td>
                    <td className="py-2 pr-3"><Badge tone={n.kind === 'demo_expired' || n.kind === 'subscription_expiry_notice' ? 'red' : 'blue'}>{n.kind.replace(/_/g, ' ')}</Badge></td>
                    <td className="py-2 pr-3 text-slate-600">{n.channel}</td>
                    <td className="py-2 pr-3"><Badge tone={n.status === 'sent' ? 'green' : n.status === 'skipped' ? 'amber' : 'slate'}>{n.status}</Badge></td>
                    <td className="py-2 pr-3 text-slate-500 whitespace-nowrap">{fmtDate(n.scheduledFor)}</td>
                    <td className="py-2 text-slate-400">{n.reason || (n.payload?.restaurantName ? String(n.payload.restaurantName) : '—')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <AnimatePresence>
      {editDemo && (
        <Modal
          onClose={() => setEditDemo(null)}
          panelClassName="max-w-md p-6"
          ariaLabel={`Edit demo — ${editDemo.vendorName || editDemo.subscription.vendorId}`}
          disableBackdropClose={editBusy}
        >
          <h2 className="font-display text-lg font-bold text-slate-950">
            Edit demo — {editDemo.vendorName || editDemo.subscription.vendorId}
          </h2>
          <p className="text-xs text-slate-500 mt-1">Adjust the demo expiry date or admin notes. The vendor record and usage history are not affected.</p>
          <div className="mt-4 space-y-4">
            <div>
              <label className={labelCls}>Demo expiry date</label>
              <input type="date" className={inputCls} value={editExpiry} onChange={(e) => setEditExpiry(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Admin notes</label>
              <textarea className={inputCls + ' min-h-20 resize-y'} value={editNotes} onChange={(e) => setEditNotes(e.target.value)} placeholder="Internal note…" />
            </div>
          </div>
          <div className="flex justify-end gap-2 mt-5">
            <button className={btnGhost} disabled={editBusy} onClick={() => setEditDemo(null)}>Cancel</button>
            <button className={btnPrimary} disabled={editBusy} onClick={() => void saveDemo()}>
              {editBusy ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </Modal>
      )}
      </AnimatePresence>

      <ConfirmDeleteModal
        open={Boolean(deleteDemo)}
        title="End Demo Account"
        itemName={deleteDemo ? `${deleteDemo.vendorName || deleteDemo.subscription.vendorId} (demo expires ${fmtDate(deleteDemo.subscription.demoExpiresAt)})` : undefined}
        description="This ends the demo early — the subscription is cancelled and the vendor immediately loses demo access. The vendor account, users, orders and audit history are preserved. This cannot be undone from this screen."
        confirmLabel="End Demo"
        deleting={deleteBusy}
        onCancel={() => setDeleteDemo(null)}
        onConfirm={() => void endDemo()}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Usage Analytics tab (Module 9.4 — feature usage tracking)
// ---------------------------------------------------------------------------
interface UsageSummaryData {
  totals: { usageCount: number; activeVendors: number; activeFeatures: number };
  byFeature: Array<{ featureKey: string; usageCount: number; activeVendors: number; lastUsedAt?: string }>;
  byVendor: Array<{ vendorId: string; vendorName?: string; vendorSlug?: string; usageCount: number; lastUsedAt?: string }>;
  byPlan: Array<{ planId: string; usageCount: number; activeVendors: number }>;
  trend: Array<{ date: string; usageCount: number }>;
}
interface VendorUsageDetailData {
  vendorId: string;
  features: Array<{ featureKey: string; usageCount: number; actions: Record<string, number>; lastUsedAt?: string }>;
  trend: Array<{ date: string; usageCount: number }>;
  totals: { usageCount: number; activeFeatures: number };
}

function UsageTab({ apiFetch, onOpenVendor }: { apiFetch: ReturnType<typeof useAuth>['apiFetch']; onOpenVendor?: (vendorId: string) => void }) {
  const [summary, setSummary] = useState<UsageSummaryData | null>(null);
  const [features, setFeatures] = useState<FeatureDefinition[]>([]);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [vendors, setVendors] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [planId, setPlanId] = useState('');
  const [vendorId, setVendorId] = useState('');
  const [featureKey, setFeatureKey] = useState('');
  const [detail, setDetail] = useState<{ vendorId: string; data: VendorUsageDetailData } | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const featureName = useMemo(() => {
    const m = new Map(features.map((f) => [f.key, f.name]));
    return (k: string) => m.get(k) || k.replace(/_/g, ' ');
  }, [features]);
  const planName = useMemo(() => {
    const m = new Map(plans.map((p) => [p.id, p.name]));
    return (k: string) => (k === 'none' ? 'No plan' : m.get(k) || k);
  }, [plans]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      if (planId) params.set('planId', planId);
      if (vendorId) params.set('vendorId', vendorId);
      if (featureKey) params.set('featureKey', featureKey);
      const qs = params.toString();
      const [s, f, p, v] = await Promise.all([
        apiFetch<{ summary: UsageSummaryData }>(`/api/admin/saas/usage/summary${qs ? `?${qs}` : ''}`),
        apiFetch<{ features: FeatureDefinition[] }>('/api/admin/saas/features'),
        apiFetch<{ plans: SubscriptionPlan[] }>('/api/admin/saas/plans'),
        apiFetch<{ vendors: { id: string; settings: { restaurantName: string } }[] }>('/api/admin/vendors'),
      ]);
      setSummary(s.summary);
      setFeatures(f.features);
      setPlans(p.plans);
      setVendors(v.vendors.map((x) => ({ id: x.id, name: x.settings.restaurantName })));
    } catch (e) { setError((e as Error).message); }
    finally { setLoading(false); }
  }, [apiFetch, from, to, planId, vendorId, featureKey]);

  useEffect(() => { void load(); }, [load]);

  const openVendor = async (vid: string) => {
    setDetailLoading(true);
    try {
      const params = new URLSearchParams();
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      const qs = params.toString();
      const d = await apiFetch<{ detail: VendorUsageDetailData }>(`/api/admin/saas/usage/vendors/${vid}${qs ? `?${qs}` : ''}`);
      setDetail({ vendorId: vid, data: d.detail });
    } catch (e) { setError((e as Error).message); }
    finally { setDetailLoading(false); }
  };

  const maxFeature = Math.max(1, ...(summary?.byFeature.map((f) => f.usageCount) || [1]));
  const maxTrend = Math.max(1, ...(summary?.trend.map((t) => t.usageCount) || [1]));
  const adoptedPct = summary && summary.totals.activeVendors > 0
    ? Math.round((summary.byFeature.filter((f) => f.activeVendors > 0).length / Math.max(1, features.length || summary.byFeature.length)) * 100)
    : 0;

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className={cardCls + ' p-4'}>
        <div className="flex flex-wrap items-end gap-3">
          <div><label className={labelCls}>From</label><input className={inputCls + ' w-36'} type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
          <div><label className={labelCls}>To</label><input className={inputCls + ' w-36'} type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
          <div>
            <label className={labelCls}>Plan</label>
            <select className={inputCls + ' w-40'} value={planId} onChange={(e) => setPlanId(e.target.value)}>
              <option value="">All plans</option>
              {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Vendor</label>
            <select className={inputCls + ' w-52'} value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
              <option value="">All vendors</option>
              {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </div>
          <div>
            <label className={labelCls}>Feature</label>
            <select className={inputCls + ' w-52'} value={featureKey} onChange={(e) => setFeatureKey(e.target.value)}>
              <option value="">All features</option>
              {features.map((f) => <option key={f.key} value={f.key}>{f.name}</option>)}
            </select>
          </div>
        </div>
      </div>

      {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>}

      {/* Summary cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className={cardCls + ' p-4'}><div className="text-xs text-slate-500">Total usage events</div><div className="text-2xl font-bold text-slate-950">{summary?.totals.usageCount ?? '—'}</div></div>
        <div className={cardCls + ' p-4'}><div className="text-xs text-slate-500">Active vendors</div><div className="text-2xl font-bold text-slate-950">{summary?.totals.activeVendors ?? '—'}</div></div>
        <div className={cardCls + ' p-4'}><div className="text-xs text-slate-500">Features in use</div><div className="text-2xl font-bold text-slate-950">{summary?.totals.activeFeatures ?? '—'}</div></div>
        <div className={cardCls + ' p-4'}><div className="text-xs text-slate-500">Feature adoption</div><div className="text-2xl font-bold text-slate-950">{adoptedPct}%</div></div>
      </div>

      {/* Trend */}
      {summary && summary.trend.length > 0 && (
        <div className={cardCls + ' p-4'}>
          <div className="text-xs font-semibold text-slate-500 uppercase mb-3">Daily usage trend</div>
          <div className="flex items-end gap-1 h-28">
            {summary.trend.slice(-60).map((t) => (
              <div key={t.date} className="flex-1 flex flex-col items-center gap-1 group" title={`${t.date}: ${t.usageCount}`}>
                <div className="w-full rounded-t bg-slate-800/80 group-hover:bg-slate-950 transition-colors" style={{ height: `${Math.max(4, (t.usageCount / maxTrend) * 100)}%` }} />
              </div>
            ))}
          </div>
          <div className="flex justify-between text-[10px] text-slate-400 mt-1">
            <span>{summary.trend[0]?.date}</span><span>{summary.trend[summary.trend.length - 1]?.date}</span>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Most used features */}
        <div className={cardCls + ' p-4'}>
          <div className="text-xs font-semibold text-slate-500 uppercase mb-3">Most used features</div>
          {loading ? <p className="text-sm text-slate-400">Loading…</p> : !summary?.byFeature.length ? (
            <p className="text-sm text-slate-400">No usage recorded in this range.</p>
          ) : (
            <div className="space-y-2">
              {summary.byFeature.slice(0, 12).map((f) => (
                <div key={f.featureKey}>
                  <div className="flex justify-between text-xs mb-0.5">
                    <span className="text-slate-700 font-medium">{featureName(f.featureKey)}</span>
                    <span className="text-slate-400">{f.usageCount} · {f.activeVendors} vendor{f.activeVendors === 1 ? '' : 's'}</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div className="h-full rounded-full bg-slate-800" style={{ width: `${(f.usageCount / maxFeature) * 100}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* By plan */}
        <div className={cardCls + ' p-4'}>
          <div className="text-xs font-semibold text-slate-500 uppercase mb-3">Usage by plan</div>
          {!summary?.byPlan.length ? <p className="text-sm text-slate-400">No data.</p> : (
            <table className="w-full text-sm">
              <thead><tr className="text-left text-[10px] uppercase text-slate-400 border-b border-slate-100">
                <th className="py-1.5">Plan</th><th className="py-1.5">Events</th><th className="py-1.5">Active vendors</th>
              </tr></thead>
              <tbody className="divide-y divide-slate-50">
                {summary.byPlan.map((p) => (
                  <tr key={p.planId}>
                    <td className="py-2 text-slate-700">{planName(p.planId)}</td>
                    <td className="py-2 text-slate-600">{p.usageCount}</td>
                    <td className="py-2 text-slate-600">{p.activeVendors}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Per-vendor usage */}
      <div className={cardCls + ' overflow-hidden'}>
        <div className="px-4 py-3 border-b border-slate-100 text-xs font-semibold text-slate-500 uppercase">Vendor usage</div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400 border-b border-slate-100">
                <th className="px-4 py-2">Vendor</th>
                <th className="px-4 py-2">Events</th>
                <th className="px-4 py-2">Last activity</th>
                <th className="px-4 py-2 text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {loading ? (
                <tr><td colSpan={4} className="px-4 py-8 text-center text-slate-400">Loading…</td></tr>
              ) : !summary?.byVendor.length ? (
                <tr><td colSpan={4} className="px-4 py-8 text-center text-slate-400">No usage recorded.</td></tr>
              ) : summary.byVendor.map((v) => (
                <tr key={v.vendorId}>
                  <td className="px-4 py-2">
                    <div className="font-medium text-slate-800">
                      {v.vendorName || v.vendorId}
                      {onOpenVendor && (
                        <button className="ml-2 text-[11px] text-sky-600 hover:underline" onClick={() => onOpenVendor(v.vendorId)}>360</button>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono">{v.vendorSlug || v.vendorId}</div>
                  </td>
                  <td className="px-4 py-2 text-slate-600">{v.usageCount}</td>
                  <td className="px-4 py-2 text-xs text-slate-500">{fmtDate(v.lastUsedAt)}</td>
                  <td className="px-4 py-2 text-right"><button className={btnGhost} disabled={detailLoading} onClick={() => void openVendor(v.vendorId)}>View</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Vendor detail modal */}
      <AnimatePresence>
      {detail && (
        <Modal onClose={() => setDetail(null)} panelClassName="max-w-2xl max-h-[90vh] overflow-y-auto p-6" ariaLabel="Vendor usage detail">
            <div className="flex items-start justify-between mb-4">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-950">Usage — {vendors.find((v) => v.id === detail.vendorId)?.name || detail.vendorId}</h2>
                <p className="text-xs text-slate-500 mt-0.5">{detail.data.totals.usageCount} events across {detail.data.totals.activeFeatures} features</p>
              </div>
              <button className={btnGhost} onClick={() => setDetail(null)}><X className="w-4 h-4" /></button>
            </div>
            <div className="space-y-1.5">
              {detail.data.features.map((f) => (
                <div key={f.featureKey} className="flex items-center justify-between rounded-xl border border-slate-100 px-3 py-2">
                  <div>
                    <div className="text-sm font-medium text-slate-800">{featureName(f.featureKey)}</div>
                    <div className="text-[11px] text-slate-400">
                      {Object.entries(f.actions).map(([a, n]) => `${a}: ${n}`).join(' · ') || 'viewed'} · last {fmtDate(f.lastUsedAt)}
                    </div>
                  </div>
                  <Badge tone="blue">{f.usageCount}</Badge>
                </div>
              ))}
              {detail.data.features.length === 0 && <p className="text-sm text-slate-400">No usage in this range.</p>}
            </div>
        </Modal>
      )}
      </AnimatePresence>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Upgrade Suggestions tab (Module 9.5)
// ---------------------------------------------------------------------------
type RecRow = PlanRecommendation & {
  vendorName?: string;
  currentPlanName?: string;
  suggestedPlanName?: string;
};

const TRIGGER_LABELS: Record<string, string> = {
  limit_threshold: 'Limit threshold',
  limit_consistent: 'Sustained usage',
  feature_locked: 'Locked feature',
};

function SuggestionsTab({ apiFetch, onOpenVendor }: { apiFetch: ReturnType<typeof useAuth>['apiFetch']; onOpenVendor?: (vendorId: string) => void }) {
  const [rows, setRows] = useState<RecRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [evaluating, setEvaluating] = useState(false);
  const [filters, setFilters] = useState({ status: 'active', triggerType: '', planId: '', vendorId: '' });
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [vendors, setVendors] = useState<{ id: string; name?: string }[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (filters.status) qs.set('status', filters.status);
      if (filters.triggerType) qs.set('triggerType', filters.triggerType);
      if (filters.planId) qs.set('planId', filters.planId);
      if (filters.vendorId.trim()) qs.set('vendorId', filters.vendorId.trim());
      const data = await apiFetch<{ recommendations: RecRow[] }>(`/api/admin/saas/recommendations?${qs}`);
      setRows(data.recommendations || []);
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
        const [p, v] = await Promise.all([
          apiFetch<{ plans: SubscriptionPlan[] }>('/api/admin/saas/plans?includeArchived=1'),
          apiFetch<{ vendors: { id: string; settings?: { restaurantName?: string } }[] }>('/api/admin/vendors'),
        ]);
        setPlans(p.plans || []);
        setVendors((v.vendors || []).map((x) => ({ id: x.id, name: x.settings?.restaurantName })));
      } catch { /* filters degrade to free-text */ }
    })();
  }, [apiFetch]);

  const evaluate = async (vendorId?: string) => {
    setEvaluating(true);
    setError('');
    try {
      const data = await apiFetch<{ result: { vendors?: number; created: number; updated: number; expired: number } }>(
        '/api/admin/saas/recommendations/evaluate',
        { method: 'POST', body: JSON.stringify(vendorId ? { vendorId } : {}) }
      );
      const r = data.result;
      setNotice(vendorId
        ? `Evaluated vendor: ${r.created} new, ${r.updated} refreshed, ${r.expired} expired.`
        : `Evaluated ${r.vendors} vendors: ${r.created} new, ${r.updated} refreshed, ${r.expired} expired.`);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setEvaluating(false);
    }
  };

  const setStatus = async (id: string, status: string) => {
    try {
      await apiFetch(`/api/admin/saas/recommendations/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const summary = useMemo(() => ({
    active: rows.filter((r) => r.status === 'active').length,
    limit: rows.filter((r) => r.triggerType.startsWith('limit')).length,
    feature: rows.filter((r) => r.triggerType === 'feature_locked').length,
  }), [rows]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          ['Shown', rows.length],
          ['Active', summary.active],
          ['Limit-based', summary.limit],
          ['Feature unlocks', summary.feature],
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
              <option value="active">Active</option>
              <option value="dismissed">Dismissed</option>
              <option value="accepted">Accepted</option>
              <option value="expired">Expired</option>
              <option value="">All</option>
            </select>
          </div>
          <div>
            <label className={labelCls}>Trigger</label>
            <select className={inputCls + ' w-44'} value={filters.triggerType} onChange={(e) => setFilters({ ...filters, triggerType: e.target.value })}>
              <option value="">All triggers</option>
              <option value="limit_threshold">Limit threshold</option>
              <option value="limit_consistent">Sustained usage</option>
              <option value="feature_locked">Locked feature</option>
            </select>
          </div>
          <div>
            <label className={labelCls}>Current plan</label>
            <select className={inputCls + ' w-40'} value={filters.planId} onChange={(e) => setFilters({ ...filters, planId: e.target.value })}>
              <option value="">All plans</option>
              {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <div className="flex-1 min-w-40">
            <label className={labelCls}>Vendor</label>
            <select className={inputCls} value={filters.vendorId} onChange={(e) => setFilters({ ...filters, vendorId: e.target.value })}>
              <option value="">All vendors</option>
              {vendors.map((v) => <option key={v.id} value={v.id}>{v.name || v.id}</option>)}
            </select>
          </div>
          <button className={btnPrimary} onClick={() => void evaluate()} disabled={evaluating}>
            {evaluating ? 'Evaluating…' : 'Re-evaluate all vendors'}
          </button>
        </div>
        {notice && <p className="text-xs text-emerald-600 mt-2">{notice}</p>}
        {error && <p className="text-xs text-red-600 mt-2">{error}</p>}
        <p className="text-[11px] text-slate-400 mt-2">
          Suggestions are generated from real plan limits and usage — they never change a subscription. Re-evaluation is idempotent; dismissed recommendations are not resurrected for the same condition.
        </p>
      </div>

      <div className={cardCls + ' overflow-hidden'}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400 border-b border-slate-100">
                <th className="px-4 py-2.5 font-medium">Vendor</th>
                <th className="px-4 py-2.5 font-medium">Trigger</th>
                <th className="px-4 py-2.5 font-medium">Current → Suggested</th>
                <th className="px-4 py-2.5 font-medium">Usage / Limit</th>
                <th className="px-4 py-2.5 font-medium">Message</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">Loading…</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">No recommendations match these filters.</td></tr>
              ) : rows.map((r) => (
                <tr key={r.id} className="border-b border-slate-50 last:border-0 align-top">
                  <td className="px-4 py-2.5">
                    <div className="font-medium text-slate-800">
                      {r.vendorName || r.vendorId}
                      {onOpenVendor && (
                        <button className="ml-2 text-[11px] text-sky-600 hover:underline" onClick={() => onOpenVendor(r.vendorId)}>360</button>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400">{fmtDate(r.updatedAt)}</div>
                  </td>
                  <td className="px-4 py-2.5">
                    <Badge tone={r.triggerType === 'feature_locked' ? 'violet' : 'amber'}>{TRIGGER_LABELS[r.triggerType] || r.triggerType}</Badge>
                    <div className="text-[11px] text-slate-400 mt-1">
                      {r.triggerType === 'feature_locked' ? r.featureKey : r.limitKey}
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-slate-700">
                    {r.currentPlanName || '—'} <span className="text-slate-300">→</span> <span className="font-medium">{r.suggestedPlanName || r.suggestedPlanId}</span>
                  </td>
                  <td className="px-4 py-2.5 text-slate-700">
                    {r.usage !== undefined && r.usage !== null ? `${r.usage}` : '—'}
                    {r.limit !== undefined && r.limit !== null ? ` / ${r.limit === 'unlimited' ? '∞' : r.limit}` : ''}
                    {r.percent !== undefined && r.percent !== null ? <span className="text-slate-400"> ({r.percent}%)</span> : ''}
                  </td>
                  <td className="px-4 py-2.5 text-slate-600 max-w-72">{r.message}</td>
                  <td className="px-4 py-2.5">
                    <Badge tone={r.status === 'active' ? 'green' : r.status === 'accepted' ? 'blue' : 'slate'}>{r.status}</Badge>
                  </td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    {r.status === 'active' && (
                      <>
                        <button className={btnGhost + ' mr-1'} onClick={() => void setStatus(r.id, 'accepted')}>Accept</button>
                        <button className={btnGhost} onClick={() => void setStatus(r.id, 'dismissed')}>Dismiss</button>
                      </>
                    )}
                    {r.status !== 'expired' && r.status !== 'active' && (
                      <button className={btnGhost} onClick={() => void setStatus(r.id, 'active')}>Reactivate</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

