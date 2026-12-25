import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { ChevronLeft, ChevronRight, Mail, MessageSquare, Search, Send, Trash2, X } from 'lucide-react';
import VendorLayout from './VendorLayout';
import { useAuth } from '../../context/AuthContext';
import { useVendorWorkspace } from '../../context/VendorWorkspaceContext';
import { ConfirmDeleteModal } from '../../components/ConfirmDeleteModal';
import { Modal } from '../../components/Modal';
import { ViewToggle } from '../../components/ViewToggle';
import { useViewModePreference } from '../../hooks/useViewModePreference';
import type { Customer } from '../../shared/types';

const PAGE_SIZE = 25;

export default function VendorCrmPage() {
  const { apiFetch, can } = useAuth();
  const { vendor, customers, ensureModules, isModuleReady } = useVendorWorkspace();

  useEffect(() => {
    void ensureModules('customers');
  }, [ensureModules]);

  const [search, setSearch] = useState('');
  const [tagFilter, setTagFilter] = useState<'all' | 'VIP' | 'Repeat' | 'New'>('all');
  const [page, setPage] = useState(1);
  const [viewMode, setViewMode] = useViewModePreference('tc_view_vendor_crm', 'table');

  const [promoTarget, setPromoTarget] = useState<Customer | null>(null);
  const [promoChannel, setPromoChannel] = useState<'whatsapp' | 'email'>('whatsapp');
  const [promoMessage, setPromoMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [statusNote, setStatusNote] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<Customer | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkDeleteIds, setBulkDeleteIds] = useState<string[] | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter((c) => {
      if (tagFilter !== 'all' && !c.tags.includes(tagFilter)) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q)
      );
    });
  }, [customers, tagFilter, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedCustomers = useMemo(
    () => filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filtered, safePage]
  );

  if (!vendor) return null;
  if (!isModuleReady('customers')) {
    return (
      <VendorLayout moduleKey="crm" title="CRM & Customers">
        <div className="flex items-center justify-center py-24">
          <div className="w-8 h-8 rounded-full border-2 border-slate-300 border-t-slate-900 animate-spin" />
        </div>
      </VendorLayout>
    );
  }
  const cur = vendor.settings.currencySymbol;

  const waAdminOn = vendor.entitlements.whatsappAlerts;
  const emAdminOn = vendor.entitlements.emailAlerts;
  const canSendPromo = can('offers', 'create');
  const canDeleteCustomer = can('crm', 'delete');

  const openPromoModal = (c: Customer, preferred: 'whatsapp' | 'email') => {
    setPromoTarget(c);
    setPromoChannel(preferred);
    setPromoMessage(
      `Hi {{customerName}}, enjoy 15% off your next visit at ${vendor.settings.restaurantName}!`
    );
    setStatusNote('');
  };

  const sendOneClickPromo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!promoTarget) return;
    setSending(true);
    setStatusNote('');
    try {
      await apiFetch('/api/vendor/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          title: `Direct Promo to ${promoTarget.name}`,
          channel: promoChannel,
          customerIds: [promoTarget.id],
          subject: `A special invitation from ${vendor.settings.restaurantName}`,
          message: promoMessage,
        }),
      });
      setPromoTarget(null);
      setStatusNote(`Promo queued via ${promoChannel.toUpperCase()} for ${promoTarget.name}.`);
    } catch (err) {
      setStatusNote((err as Error).message);
    } finally {
      setSending(false);
    }
  };

  const handleDeleteCustomer = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/vendor/customers/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      setStatusNote(`Guest profile for ${deleteTarget.name} deleted.`);
    } catch (err) {
      setStatusNote((err as Error).message);
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((c) => selectedIds.includes(c.id));

  const toggleSelectCustomer = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAllCustomers = () => {
    setSelectedIds(allFilteredSelected ? [] : filtered.map((c) => c.id));
  };

  const handleBulkDeleteCustomers = async () => {
    if (!bulkDeleteIds) return;
    setDeleting(true);
    setStatusNote('');
    try {
      const results = await Promise.allSettled(
        bulkDeleteIds.map((id) => apiFetch(`/api/vendor/customers/${id}`, { method: 'DELETE' }))
      );
      const failed = results.filter((r) => r.status === 'rejected').length;
      const succeededIds = bulkDeleteIds.filter((_, i) => results[i].status === 'fulfilled');
      setSelectedIds((prev) => prev.filter((id) => !succeededIds.includes(id)));
      setBulkDeleteIds(null);
      setStatusNote(
        failed > 0
          ? `Deleted ${succeededIds.length} guest(s); ${failed} failed.`
          : `Deleted ${succeededIds.length} guest profile(s).`
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <VendorLayout moduleKey="crm" title="CRM & Customers">
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search guest name, phone, email..."
                className="pl-9 pr-4 py-2 rounded-lg border border-slate-300 bg-white text-sm w-64"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
              {(['all', 'VIP', 'Repeat', 'New'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setTagFilter(t);
                    setPage(1);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                    tagFilter === t ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  {t === 'all' ? 'All Guests' : t}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {canDeleteCustomer && selectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => setBulkDeleteIds(selectedIds)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-200 bg-red-50 text-xs font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete Selected ({selectedIds.length})
              </button>
            )}
            {statusNote && (
              <p className="text-xs font-medium px-3 py-2 rounded-lg bg-slate-900 text-white">
                {statusNote}
              </p>
            )}
            <ViewToggle mode={viewMode} onChange={setViewMode} />
          </div>
        </div>

        {/* Channel Status Notice */}
        {(!waAdminOn || !emAdminOn) && (
          <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-900">
            {!waAdminOn && 'WhatsApp Outreach: Disabled by Admin (Contact Admin to Activate). '}
            {!emAdminOn && 'Email Outreach: Disabled by Admin (Contact Admin to Activate).'}
          </div>
        )}

        {viewMode === 'table' ? (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    {canDeleteCustomer && (
                      <th className="py-3 pl-4 pr-2 w-10">
                        <input
                          type="checkbox"
                          checked={allFilteredSelected}
                          onChange={toggleSelectAllCustomers}
                          className="w-4 h-4 accent-slate-900 cursor-pointer"
                          aria-label="Select all guests"
                        />
                      </th>
                    )}
                    <th className="py-3 px-4">Guest</th>
                    <th className="py-3 px-4">Contact</th>
                    <th className="py-3 px-4">Segment</th>
                    <th className="py-3 px-4 text-right">Visits</th>
                    <th className="py-3 px-4 text-right">Total Spend</th>
                    <th className="py-3 px-4">Favorite Dish</th>
                    <th className="py-3 px-4 text-right">1-Click Promo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pagedCustomers.map((c) => {
                    const fav = Object.entries(c.favoriteDishes).sort((a, b) => b[1] - a[1])[0]?.[0];
                    return (
                      <tr
                        key={c.id}
                        className={`hover:bg-slate-50/70 ${selectedIds.includes(c.id) ? 'bg-red-50/40' : ''}`}
                      >
                        {canDeleteCustomer && (
                          <td className="py-3.5 pl-4 pr-2">
                            <input
                              type="checkbox"
                              checked={selectedIds.includes(c.id)}
                              onChange={() => toggleSelectCustomer(c.id)}
                              className="w-4 h-4 accent-slate-900 cursor-pointer"
                              aria-label={`Select guest ${c.name}`}
                            />
                          </td>
                        )}
                        <td className="py-3.5 px-4">
                          <p className="font-semibold text-slate-950">{c.name}</p>
                          <p className="text-xs text-slate-500">
                            Last visit: {new Date(c.lastVisitAt).toLocaleDateString()}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-600">
                          <p className="font-mono">{c.phone || '—'}</p>
                          <p>{c.email || '—'}</p>
                        </td>
                        <td className="py-3.5 px-4 text-xs font-medium text-slate-700">
                          {c.tags.join(' · ')}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums">{c.visitCount}</td>
                        <td className="py-3.5 px-4 text-right font-mono font-bold tabular-nums">
                          {cur}
                          {c.totalSpend.toFixed(0)}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-700">{fav || '—'}</td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              disabled={!canSendPromo || !waAdminOn || !c.phone}
                              title={
                                !canSendPromo
                                  ? 'No campaign permission'
                                  : !waAdminOn
                                  ? 'Disabled by Admin (Contact Admin to Activate)'
                                  : !c.phone
                                    ? 'No phone number'
                                    : 'Send WhatsApp promo'
                              }
                              onClick={() => openPromoModal(c, 'whatsapp')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                              WhatsApp
                            </button>
                            <button
                              type="button"
                              disabled={!canSendPromo || !emAdminOn || !c.email}
                              title={
                                !canSendPromo
                                  ? 'No campaign permission'
                                  : !emAdminOn
                                  ? 'Disabled by Admin (Contact Admin to Activate)'
                                  : !c.email
                                    ? 'No email address'
                                    : 'Send Email promo'
                              }
                              onClick={() => openPromoModal(c, 'email')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                            >
                              <Mail className="w-3.5 h-3.5" />
                              Email
                            </button>
                            {canDeleteCustomer && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(c)}
                              title="Delete guest profile"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer whitespace-nowrap"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {pagedCustomers.length === 0 && (
                    <tr>
                      <td colSpan={canDeleteCustomer ? 8 : 7} className="py-10 text-center text-slate-500">
                        No guest profiles found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {filtered.length > PAGE_SIZE && (
              <div className="px-4 py-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600 bg-slate-50/70">
                <span className="font-mono tabular-nums">
                  Showing {(safePage - 1) * PAGE_SIZE + 1}–
                  {Math.min(safePage * PAGE_SIZE, filtered.length)} of {filtered.length} guests
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="p-1.5 rounded-lg border border-slate-300 bg-white disabled:opacity-40 cursor-pointer"
                    aria-label="Previous page"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="font-mono px-2">
                    {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="p-1.5 rounded-lg border border-slate-300 bg-white disabled:opacity-40 cursor-pointer"
                    aria-label="Next page"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {pagedCustomers.length === 0 ? (
              <div className="p-10 rounded-xl border border-slate-200 bg-white text-center text-sm text-slate-500">
                No guest profiles found.
              </div>
            ) : (
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {pagedCustomers.map((c) => {
                  const fav = Object.entries(c.favoriteDishes).sort((a, b) => b[1] - a[1])[0]?.[0];
                  return (
                    <article
                      key={c.id}
                      className={`relative p-5 rounded-xl border border-slate-200 bg-white flex flex-col justify-between gap-4 ${
                        selectedIds.includes(c.id) ? 'ring-2 ring-red-300 border-red-200' : ''
                      }`}
                    >
                      {canDeleteCustomer && (
                        <label className="absolute top-3 left-3 z-10 inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-white/90 border border-slate-200 text-[11px] font-medium text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(c.id)}
                            onChange={() => toggleSelectCustomer(c.id)}
                            className="w-3.5 h-3.5 accent-slate-900 cursor-pointer"
                          />
                          Select
                        </label>
                      )}
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="font-display font-bold text-slate-950 text-base">{c.name}</h3>
                            <p className="text-xs text-slate-500">
                              Last visit: {new Date(c.lastVisitAt).toLocaleDateString()}
                            </p>
                          </div>
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-[11px] font-semibold text-slate-700">
                            {c.tags.join(' · ')}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2 p-3 rounded-lg bg-slate-50 border border-slate-100">
                          <div>
                            <p className="text-[11px] text-slate-500">Visits</p>
                            <p className="font-mono font-bold text-slate-950 text-sm">{c.visitCount}</p>
                          </div>
                          <div>
                            <p className="text-[11px] text-slate-500">Total Spend</p>
                            <p className="font-mono font-bold text-slate-950 text-sm">
                              {cur}
                              {c.totalSpend.toFixed(0)}
                            </p>
                          </div>
                        </div>

                        <div className="text-xs text-slate-600 space-y-1">
                          <p className="font-mono truncate">{c.phone || 'No phone'}</p>
                          <p className="truncate">{c.email || 'No email'}</p>
                          {fav && (
                            <p className="text-slate-500">
                              Top dish: <span className="font-medium text-slate-800">{fav}</span>
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="pt-3 border-t border-slate-100 flex items-center gap-2">
                        <button
                          type="button"
                          disabled={!canSendPromo || !waAdminOn || !c.phone}
                          onClick={() => openPromoModal(c, 'whatsapp')}
                          className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          WhatsApp
                        </button>
                        <button
                          type="button"
                          disabled={!canSendPromo || !emAdminOn || !c.email}
                          onClick={() => openPromoModal(c, 'email')}
                          className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          Email
                        </button>
                        {canDeleteCustomer && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(c)}
                          title="Delete guest profile"
                          className="inline-flex items-center justify-center px-2.5 py-2 rounded-lg border border-red-200 text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {filtered.length > PAGE_SIZE && (
              <div className="px-4 py-3 rounded-xl border border-slate-200 flex items-center justify-between text-xs text-slate-600 bg-white">
                <span className="font-mono tabular-nums">
                  Showing {(safePage - 1) * PAGE_SIZE + 1}–
                  {Math.min(safePage * PAGE_SIZE, filtered.length)} of {filtered.length} guests
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="p-1.5 rounded-lg border border-slate-300 bg-white disabled:opacity-40 cursor-pointer"
                    aria-label="Previous page"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="font-mono px-2">
                    {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="p-1.5 rounded-lg border border-slate-300 bg-white disabled:opacity-40 cursor-pointer"
                    aria-label="Next page"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <AnimatePresence>
      {promoTarget && (
        <Modal onClose={() => setPromoTarget(null)} panelClassName="max-w-md p-6 space-y-4" ariaLabel="Send promo offer">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold">
                Send {promoChannel === 'whatsapp' ? 'WhatsApp' : 'Email'} Offer to {promoTarget.name}
              </h3>
              <button
                type="button"
                onClick={() => setPromoTarget(null)}
                className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={sendOneClickPromo} className="space-y-4">
              <textarea
                rows={4}
                required
                value={promoMessage}
                onChange={(e) => setPromoMessage(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
              <button
                type="submit"
                disabled={sending}
                className="w-full py-2.5 rounded-lg bg-slate-900 text-white text-sm font-medium flex items-center justify-center gap-2 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                {sending ? 'Sending...' : 'Send Promo Now'}
              </button>
            </form>
        </Modal>
      )}
      </AnimatePresence>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete Guest Profile"
        itemName={deleteTarget?.name}
        description="This permanently removes the guest profile and its visit/spend history from your CRM. This action cannot be undone."
        confirmLabel="Delete Guest"
        deleting={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDeleteCustomer}
      />

      <ConfirmDeleteModal
        open={Boolean(bulkDeleteIds)}
        title="Delete Selected Guests"
        itemName={`${bulkDeleteIds?.length ?? 0} guest profile(s)`}
        description="This permanently removes the selected guest profiles and their visit/spend history from your CRM. This action cannot be undone."
        confirmLabel="Delete Guests"
        deleting={deleting}
        onCancel={() => setBulkDeleteIds(null)}
        onConfirm={handleBulkDeleteCustomers}
      />
    </VendorLayout>
  );
}
