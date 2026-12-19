import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Ban,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Plus,
  QrCode,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import AdminLayout from './AdminLayout';
import { useAuth } from '../context/AuthContext';
import { useWebSocket } from '../hooks/useWebSocket';
import { BrandMark } from '../components/BrandMark';
import { ConfirmDeleteModal } from '../components/ConfirmDeleteModal';
import { QrModal } from '../components/QrModal';
import { Pagination } from '../components/Pagination';
import { ViewToggle } from '../components/ViewToggle';
import { useViewModePreference } from '../hooks/useViewModePreference';
import {
  SIDEBAR_MODULES,
  type SidebarModuleKey,
  type Vendor,
} from '../shared/types';

interface OverviewAnalytics {
  totalVendors: number;
  activeVendors: number;
  suspendedVendors: number;
  totalOrders: number;
  totalGmv: number;
  totalCustomers: number;
}

const VENDOR_PAGE_SIZE = 12;

const DEFAULT_MODULES: Record<SidebarModuleKey, boolean> = {
  overview: true,
  live_orders: true,
  pos_billing: true,
  menu: true,
  qr_tables: true,
  crm: true,
  campaigns: true,
  offers: true,
  reviews: true,
  analytics: true,
  users: true,
  settings: true,
};

export default function AdminDashboardPage() {
  const { apiFetch, token } = useAuth();
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [analytics, setAnalytics] = useState<OverviewAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended'>('all');
  const [viewMode, setViewMode] = useViewModePreference('tc_view_admin_vendors', 'table');
  const [page, setPage] = useState(1);

  // Drawer state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingVendor, setEditingVendor] = useState<Vendor | null>(null);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  // Form fields
  const [restaurantName, setRestaurantName] = useState('');
  const [slug, setSlug] = useState('');
  const [cuisineType, setCuisineType] = useState('Casual Dining');
  const [phone, setPhone] = useState('');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginUsername, setLoginUsername] = useState('');
  const [password, setPassword] = useState('');
  const [tableCount, setTableCount] = useState(6);
  const [whatsappAlerts, setWhatsappAlerts] = useState(true);
  const [emailAlerts, setEmailAlerts] = useState(true);
  const [collectPhone, setCollectPhone] = useState(true);
  const [collectEmail, setCollectEmail] = useState(true);
  const [sidebarModules, setSidebarModules] = useState<Record<SidebarModuleKey, boolean>>(DEFAULT_MODULES);
  const [logoUrl, setLogoUrl] = useState('');

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<Vendor | null>(null);
  const [deleting, setDeleting] = useState(false);

  // QR Modal
  const [qrTarget, setQrTarget] = useState<Vendor | null>(null);

  const loadData = useCallback(async () => {
    try {
      const data = await apiFetch<{ vendors: Vendor[]; analytics: OverviewAnalytics }>('/api/admin/overview');
      setVendors(data.vendors);
      setAnalytics(data.analytics);
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useWebSocket(['admin'], (evt) => {
    if (
      evt.type === 'vendor:created' ||
      evt.type === 'vendor:updated' ||
      evt.type === 'vendor:deleted'
    ) {
      loadData();
    }
  }, () => token);

  const openCreateDrawer = () => {
    setEditingVendor(null);
    setRestaurantName('');
    setSlug('');
    setCuisineType('Casual Dining');
    setPhone('');
    setLoginEmail('');
    setLoginUsername('');
    setPassword('');
    setTableCount(6);
    setWhatsappAlerts(true);
    setEmailAlerts(true);
    setCollectPhone(true);
    setCollectEmail(true);
    setSidebarModules({ ...DEFAULT_MODULES });
    setLogoUrl('');
    setFormError('');
    setDrawerOpen(true);
  };

  const openEditDrawer = (v: Vendor) => {
    setEditingVendor(v);
    setRestaurantName(v.settings.restaurantName);
    setSlug(v.slug);
    setCuisineType(v.settings.cuisineType);
    setPhone(v.settings.phone);
    setLoginEmail(v.loginEmail);
    setLoginUsername(v.loginUsername);
    setPassword('');
    setWhatsappAlerts(v.entitlements.whatsappAlerts);
    setEmailAlerts(v.entitlements.emailAlerts);
    setCollectPhone(v.entitlements.collectPhone ?? true);
    setCollectEmail(v.entitlements.collectEmail ?? true);
    setSidebarModules({ ...v.entitlements.sidebarModules });
    setLogoUrl(v.settings.logoUrl || '');
    setFormError('');
    setDrawerOpen(true);
  };

  const handleSaveVendor = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      if (editingVendor) {
        await apiFetch(`/api/admin/vendors/${editingVendor.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            restaurantName,
            slug,
            cuisineType,
            phone,
            loginEmail,
            loginUsername,
            logoUrl,
            ...(password ? { password } : {}),
            entitlements: {
              whatsappAlerts,
              emailAlerts,
              collectPhone,
              collectEmail,
              sidebarModules,
            },
          }),
        });
      } else {
        await apiFetch('/api/admin/vendors', {
          method: 'POST',
          body: JSON.stringify({
            restaurantName,
            slug,
            cuisineType,
            phone,
            loginEmail,
            loginUsername,
            password,
            tableCount,
            logoUrl,
            whatsappAlerts,
            emailAlerts,
            collectPhone,
            collectEmail,
            sidebarModules,
          }),
        });
      }
      setDrawerOpen(false);
      await loadData();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleLogoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 1_500_000) {
      setFormError('Logo image must be under 1.5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setLogoUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleDeleteVendor = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/admin/vendors/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      setFormError((err as Error).message);
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const toggleVendorStatus = async (v: Vendor) => {
    const nextStatus = v.status === 'active' ? 'suspended' : 'active';
    await apiFetch(`/api/admin/vendors/${v.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: nextStatus }),
    });
    await loadData();
  };

  const filtered = vendors.filter((v) => {
    const matchesStatus = statusFilter === 'all' || v.status === statusFilter;
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      v.settings.restaurantName.toLowerCase().includes(q) ||
      v.slug.toLowerCase().includes(q) ||
      v.loginEmail.toLowerCase().includes(q);
    return matchesStatus && matchesSearch;
  });

  const totalPages = Math.max(1, Math.ceil(filtered.length / VENDOR_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedVendors = filtered.slice(
    (safePage - 1) * VENDOR_PAGE_SIZE,
    safePage * VENDOR_PAGE_SIZE
  );

  return (
    <AdminLayout title="Vendors & QR Setup">
      <div className="space-y-6">
        {/* KPI Row */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-5 rounded-xl border border-slate-200 bg-white">
            <p className="text-xs font-medium text-slate-500">Total Restaurants</p>
            <p className="font-mono text-2xl font-bold text-slate-950 mt-1 tabular-nums">
              {analytics?.totalVendors ?? '—'}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {analytics?.activeVendors ?? 0} Active · {analytics?.suspendedVendors ?? 0} Suspended
            </p>
          </div>
          <div className="p-5 rounded-xl border border-slate-200 bg-white">
            <p className="text-xs font-medium text-slate-500">Platform Orders</p>
            <p className="font-mono text-2xl font-bold text-slate-950 mt-1 tabular-nums">
              {analytics?.totalOrders ?? '—'}
            </p>
            <p className="text-xs text-slate-500 mt-1">Across QR &amp; POS channels</p>
          </div>
          <div className="p-5 rounded-xl border border-slate-200 bg-white">
            <p className="text-xs font-medium text-slate-500">Gross Volume</p>
            <p className="font-mono text-2xl font-bold text-slate-950 mt-1 tabular-nums">
              ₹{(analytics?.totalGmv ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
            </p>
            <p className="text-xs text-slate-500 mt-1">Multi-tenant live GMV</p>
          </div>
          <div className="p-5 rounded-xl border border-slate-200 bg-white">
            <p className="text-xs font-medium text-slate-500">CRM Profiles</p>
            <p className="font-mono text-2xl font-bold text-slate-950 mt-1 tabular-nums">
              {analytics?.totalCustomers ?? '—'}
            </p>
            <p className="text-xs text-slate-500 mt-1">Tenant-isolated diners</p>
          </div>
        </div>

        {/* Toolbar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search restaurants or slugs..."
                className="pl-9 pr-4 py-2 rounded-lg border border-slate-300 bg-white text-sm w-64 focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
              {(['all', 'active', 'suspended'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors cursor-pointer whitespace-nowrap ${
                    statusFilter === st
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <ViewToggle mode={viewMode} onChange={setViewMode} />
            <button
              type="button"
              onClick={openCreateDrawer}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Add Restaurant Vendor
            </button>
          </div>
        </div>

        {/* Vendors View: Table vs Grid Cards */}
        {viewMode === 'table' ? (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">Restaurant</th>
                    <th className="py-3 px-4">Storefront Slug</th>
                    <th className="py-3 px-4">Vendor Login</th>
                    <th className="py-3 px-4">Alert Channels</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-slate-500">
                        Loading vendors...
                      </td>
                    </tr>
                  ) : filtered.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-slate-500">
                        No restaurants match your filter.
                      </td>
                    </tr>
                  ) : (
                    pagedVendors.map((v) => (
                      <tr key={v.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            <BrandMark
                              name={v.settings.restaurantName}
                              logoUrl={v.settings.logoUrl}
                              primaryColor={v.settings.primaryColor}
                              secondaryColor={v.settings.secondaryColor}
                              size="sm"
                            />
                            <div>
                              <p className="font-semibold text-slate-950">{v.settings.restaurantName}</p>
                              <p className="text-xs text-slate-500">{v.settings.cuisineType}</p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <a
                            href={`/r/${v.slug}?table=T1`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-xs text-slate-700 hover:text-slate-950 hover:underline"
                          >
                            /r/{v.slug}
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="text-xs font-medium text-slate-800">{v.loginEmail}</p>
                          <p className="font-mono text-[11px] text-slate-500">@{v.loginUsername}</p>
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-600">
                          <span>WhatsApp: {v.entitlements.whatsappAlerts ? 'ON' : 'OFF'}</span>
                          <span className="mx-1.5 text-slate-300">·</span>
                          <span>Email: {v.entitlements.emailAlerts ? 'ON' : 'OFF'}</span>
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className={`inline-flex items-center gap-1 text-xs font-medium ${
                              v.status === 'active' ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {v.status === 'active' ? (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            ) : (
                              <Ban className="w-3.5 h-3.5" />
                            )}
                            {v.status === 'active' ? 'Active' : 'Suspended'}
                          </span>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setQrTarget(v)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                            >
                              <QrCode className="w-3.5 h-3.5" />
                              Table QRs
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditDrawer(v)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleVendorStatus(v)}
                              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer whitespace-nowrap ${
                                v.status === 'active'
                                  ? 'border-red-200 text-red-700 hover:bg-red-50'
                                  : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                              }`}
                            >
                              {v.status === 'active' ? 'Suspend' : 'Activate'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(v)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer whitespace-nowrap"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <Pagination
              total={filtered.length}
              page={safePage}
              pageSize={VENDOR_PAGE_SIZE}
              onPageChange={setPage}
              itemLabel="restaurants"
            />
          </div>
        ) : loading ? (
          <div className="p-10 rounded-xl border border-slate-200 bg-white text-center text-sm text-slate-500">
            Loading vendors...
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 rounded-xl border border-slate-200 bg-white text-center text-sm text-slate-500">
            No restaurants match your filter.
          </div>
        ) : (
          <div>
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
            {pagedVendors.map((v) => (
              <article
                key={v.id}
                className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <BrandMark
                        name={v.settings.restaurantName}
                        logoUrl={v.settings.logoUrl}
                        primaryColor={v.settings.primaryColor}
                        secondaryColor={v.settings.secondaryColor}
                        size="md"
                      />
                      <div className="min-w-0">
                        <h3 className="font-display font-bold text-slate-950 truncate">
                          {v.settings.restaurantName}
                        </h3>
                        <p className="text-xs text-slate-500 truncate">{v.settings.cuisineType}</p>
                      </div>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-semibold shrink-0 ${
                        v.status === 'active' ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {v.status === 'active' ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <Ban className="w-3.5 h-3.5" />
                      )}
                      {v.status === 'active' ? 'Active' : 'Suspended'}
                    </span>
                  </div>

                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-100 text-xs space-y-1">
                    <a
                      href={`/r/${v.slug}?table=T1`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-slate-800 hover:underline"
                    >
                      /r/{v.slug}
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    <p className="text-slate-600 truncate">
                      {v.loginEmail} (@{v.loginUsername})
                    </p>
                    <p className="text-slate-500">
                      WhatsApp: {v.entitlements.whatsappAlerts ? 'ON' : 'OFF'} · Email:{' '}
                      {v.entitlements.emailAlerts ? 'ON' : 'OFF'}
                    </p>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setQrTarget(v)}
                    className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    Table QRs
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditDrawer(v)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleVendorStatus(v)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer whitespace-nowrap ${
                      v.status === 'active'
                        ? 'border-red-200 text-red-700 hover:bg-red-50'
                        : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                    }`}
                  >
                    {v.status === 'active' ? 'Suspend' : 'Activate'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(v)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                </div>
              </article>
            ))}
            </div>
            {filtered.length > VENDOR_PAGE_SIZE && (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <Pagination
                  total={filtered.length}
                  page={safePage}
                  pageSize={VENDOR_PAGE_SIZE}
                  onPageChange={setPage}
                  itemLabel="restaurants"
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* Create / Edit Vendor Slide-Over Drawer */}
      <AnimatePresence>
      {drawerOpen && (
        <motion.div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex justify-end"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={() => setDrawerOpen(false)}
        >
          <motion.div
            className="w-full max-w-xl bg-white h-full border-l border-slate-200 flex flex-col"
            initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }}
            transition={{ type: 'tween', duration: 0.28, ease: [0.32, 0.72, 0, 1] }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-slate-950">
                {editingVendor ? `Edit ${editingVendor.settings.restaurantName}` : 'Provision New Restaurant'}
              </h2>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveVendor} className="flex-1 overflow-y-auto p-6 space-y-6">
              {formError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
                  {formError}
                </div>
              )}

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Restaurant Name</label>
                  <input
                    type="text"
                    required
                    value={restaurantName}
                    onChange={(e) => {
                      setRestaurantName(e.target.value);
                      if (!editingVendor) {
                        setSlug(
                          e.target.value
                            .toLowerCase()
                            .replace(/[^a-z0-9]+/g, '-')
                            .replace(/^-+|-+$/g, '')
                        );
                      }
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Unique URL Slug (/r/...)</label>
                  <input
                    type="text"
                    required
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Cuisine / Concept</label>
                  <input
                    type="text"
                    value={cuisineType}
                    onChange={(e) => setCuisineType(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Contact Phone</label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Restaurant Logo (URL or Upload)</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={logoUrl}
                      onChange={(e) => setLogoUrl(e.target.value)}
                      placeholder="https://... or upload image"
                      className="flex-1 px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono"
                    />
                    <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-slate-50 text-xs font-medium cursor-pointer hover:bg-slate-100 shrink-0">
                      <Upload className="w-3.5 h-3.5" />
                      Upload
                      <input type="file" accept="image/*" onChange={handleLogoFile} className="hidden" />
                    </label>
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200 space-y-4">
                <h3 className="font-display text-sm font-bold text-slate-900">Vendor Portal Credentials</h3>
                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Login Email</label>
                    <input
                      type="email"
                      required
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Login Username</label>
                    <input
                      type="text"
                      required
                      value={loginUsername}
                      onChange={(e) => setLoginUsername(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      {editingVendor ? 'Reset Password (leave blank to keep current)' : 'Initial Password'}
                    </label>
                    <input
                      type="password"
                      required={!editingVendor}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={editingVendor ? '••••••••' : 'Create password'}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                    />
                  </div>
                  {!editingVendor && (
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Initial Dining Tables</label>
                      <input
                        type="number"
                        min={1}
                        max={30}
                        value={tableCount}
                        onChange={(e) => setTableCount(Number(e.target.value) || 4)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Super Admin Master Notification Toggles */}
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <h3 className="font-display text-sm font-bold text-slate-900">
                  Notification Channel Entitlements
                </h3>
                <label className="flex items-center justify-between p-3.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                  <div>
                    <p className="text-sm font-medium text-slate-900">Enable WhatsApp Alert Notifications</p>
                    <p className="text-xs text-slate-500">
                      Allows automated WhatsApp order confirmations, status alerts &amp; CRM promos
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={whatsappAlerts}
                    onChange={(e) => setWhatsappAlerts(e.target.checked)}
                    className="w-4 h-4 accent-slate-900"
                  />
                </label>

                <label className="flex items-center justify-between p-3.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                  <div>
                    <p className="text-sm font-medium text-slate-900">Enable Email Alert Notifications</p>
                    <p className="text-xs text-slate-500">
                      Allows automated Email order confirmations, digital GST receipts &amp; promos
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={emailAlerts}
                    onChange={(e) => setEmailAlerts(e.target.checked)}
                    className="w-4 h-4 accent-slate-900"
                  />
                </label>

                <label className="flex items-center justify-between p-3.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                  <div>
                    <p className="text-sm font-medium text-slate-900">Collect Customer Phone at Checkout</p>
                    <p className="text-xs text-slate-500">
                      Shows the phone field on the customer QR menu. Also auto-enabled when WhatsApp alerts are on
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={collectPhone}
                    onChange={(e) => setCollectPhone(e.target.checked)}
                    className="w-4 h-4 accent-slate-900"
                  />
                </label>

                <label className="flex items-center justify-between p-3.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                  <div>
                    <p className="text-sm font-medium text-slate-900">Collect Customer Email at Checkout</p>
                    <p className="text-xs text-slate-500">
                      Shows the email field on the customer QR menu. Also auto-enabled when Email alerts are on
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={collectEmail}
                    onChange={(e) => setCollectEmail(e.target.checked)}
                    className="w-4 h-4 accent-slate-900"
                  />
                </label>
              </div>

              {/* Sidebar Module Permissions */}
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <h3 className="font-display text-sm font-bold text-slate-900">
                  Sidebar Module Access
                </h3>
                <div className="grid sm:grid-cols-2 gap-2.5">
                  {SIDEBAR_MODULES.map((mod) => (
                    <label
                      key={mod.key}
                      className="flex items-center gap-2.5 p-2.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-800 cursor-pointer hover:bg-slate-50"
                    >
                      <input
                        type="checkbox"
                        checked={sidebarModules[mod.key]}
                        onChange={(e) =>
                          setSidebarModules((prev) => ({ ...prev, [mod.key]: e.target.checked }))
                        }
                        className="w-4 h-4 accent-slate-900"
                      />
                      <span className="truncate">{mod.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Saving...' : editingVendor ? 'Save Vendor Changes' : 'Create Restaurant'}
                </button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

      {qrTarget && (
        <QrModal
          vendorId={qrTarget.id}
          vendorName={qrTarget.settings.restaurantName}
          vendorSlug={qrTarget.slug}
          isOpen={Boolean(qrTarget)}
          onClose={() => setQrTarget(null)}
          isAdminMode
        />
      )}

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete Restaurant Vendor"
        itemName={deleteTarget?.settings.restaurantName}
        description="This permanently deletes the vendor along with all of its tables, menu items, orders, bills, CRM customers, campaigns, and notification history. This action cannot be undone."
        confirmLabel="Delete Vendor"
        deleting={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDeleteVendor}
      />
    </AdminLayout>
  );
}
