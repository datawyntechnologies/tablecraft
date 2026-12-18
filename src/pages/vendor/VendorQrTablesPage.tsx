import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiUrl } from '../../api';
import { Check, Copy, Download, ExternalLink, Plus, Trash2 } from 'lucide-react';
import VendorLayout from './VendorLayout';
import { useAuth } from '../../context/AuthContext';
import { useVendorWorkspace } from '../../context/VendorWorkspaceContext';
import { ConfirmDeleteModal } from '../../components/ConfirmDeleteModal';
import { Pagination } from '../../components/Pagination';
import { ViewToggle } from '../../components/ViewToggle';
import { useViewModePreference } from '../../hooks/useViewModePreference';
import type { DiningTable } from '../../shared/types';

const TABLES_PAGE_SIZE = 12;

export default function VendorQrTablesPage() {
  const { apiFetch, can } = useAuth();
  const { vendor, tables } = useVendorWorkspace();
  const [qrMap, setQrMap] = useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useViewModePreference('tc_view_vendor_tables', 'grid');
  const [page, setPage] = useState(1);
  const [number, setNumber] = useState('');
  const [label, setLabel] = useState('');
  const [capacity, setCapacity] = useState(4);
  const [zone, setZone] = useState('Main Hall');
  const [error, setError] = useState('');

  // Delete confirmation modal state
  const [deleteTarget, setDeleteTarget] = useState<DiningTable | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkDeleteIds, setBulkDeleteIds] = useState<string[] | null>(null);

  useEffect(() => {
    if (!vendor) return;
    // Record QR/table module usage (fire and forget).
    void apiFetch('/api/vendor/usage/ping', { method: 'POST', body: JSON.stringify({ featureKey: 'qr_generation', action: 'viewed' }) }).catch(() => undefined);
    let active = true;
    Promise.all(
      tables.map(async (t) => {
        const target = `${window.location.origin}/r/${vendor.slug}?table=${encodeURIComponent(t.number)}&mode=dine_in`;
        const res = await fetch(apiUrl(`/api/qr/generate?url=${encodeURIComponent(target)}`));
        const d = await res.json();
        return [t.id, d.dataUrl as string] as const;
      })
    ).then((entries) => {
      if (active) setQrMap(Object.fromEntries(entries));
    });
    return () => {
      active = false;
    };
  }, [vendor, tables, apiFetch]);

  if (!vendor) return null;
  const canCreateTable = can('tables_qr', 'create');
  const canDeleteTable = can('tables_qr', 'delete');

  const totalPages = Math.max(1, Math.ceil(tables.length / TABLES_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedTables = tables.slice(
    (safePage - 1) * TABLES_PAGE_SIZE,
    safePage * TABLES_PAGE_SIZE
  );

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiFetch('/api/vendor/tables', {
        method: 'POST',
        body: JSON.stringify({ number, label, capacity, zone }),
      });
      setNumber('');
      setLabel('');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/vendor/tables/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const allTablesSelected = tables.length > 0 && tables.every((t) => selectedIds.includes(t.id));

  const toggleSelectTable = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAllTables = () => {
    setSelectedIds(allTablesSelected ? [] : tables.map((t) => t.id));
  };

  const handleBulkDeleteTables = async () => {
    if (!bulkDeleteIds) return;
    setDeleting(true);
    try {
      const results = await Promise.allSettled(
        bulkDeleteIds.map((id) => apiFetch(`/api/vendor/tables/${id}`, { method: 'DELETE' }))
      );
      const succeededIds = bulkDeleteIds.filter((_, i) => results[i].status === 'fulfilled');
      setSelectedIds((prev) => prev.filter((id) => !succeededIds.includes(id)));
      setBulkDeleteIds(null);
    } finally {
      setDeleting(false);
    }
  };

  const copyTableLink = (id: string, path: string) => {
    const fullUrl = `${window.location.origin}${path}`;
    if (navigator.clipboard) {
      navigator.clipboard.writeText(fullUrl).catch(() => {});
    }
    setCopiedId(id);
    setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 2000);
  };

  return (
    <VendorLayout moduleKey="qr_tables" title="QR Codes & Table Setup">
      <div className="space-y-6">
        <div className="p-5 rounded-xl border border-slate-200 bg-white space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-slate-950">Add Dining Table &amp; QR</h2>
              <p className="text-xs text-slate-500">
                Each table generates a unique scannable QR code linked directly to your menu ordering storefront.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {canDeleteTable && selectedIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setBulkDeleteIds(selectedIds)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-200 bg-red-50 text-xs font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Selected ({selectedIds.length})
                </button>
              )}
              <ViewToggle mode={viewMode} onChange={setViewMode} />
            </div>
          </div>

          {canCreateTable && (
          <form onSubmit={handleCreate} className="flex flex-wrap items-end gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Table Code</label>
              <input
                type="text"
                required
                placeholder="e.g. T9"
                value={number}
                onChange={(e) => setNumber(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-300 text-sm w-28"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Display Name</label>
              <input
                type="text"
                placeholder="Garden Booth 1"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-300 text-sm w-44"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Zone</label>
              <input
                type="text"
                value={zone}
                onChange={(e) => setZone(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-300 text-sm w-36"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Seats</label>
              <input
                type="number"
                min={1}
                max={24}
                value={capacity}
                onChange={(e) => setCapacity(Number(e.target.value) || 4)}
                className="px-3 py-2 rounded-lg border border-slate-300 text-sm w-20 font-mono"
              />
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-white text-sm font-medium cursor-pointer"
              style={{ backgroundColor: vendor.settings.primaryColor }}
            >
              <Plus className="w-4 h-4" />
              Add Table
            </button>
            {error && <p className="w-full text-xs text-red-600">{error}</p>}
          </form>
          )}
        </div>

        {viewMode === 'grid' ? (
          <div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {pagedTables.map((t) => {
              const url = `/r/${vendor.slug}?table=${encodeURIComponent(t.number)}&mode=dine_in`;
              const qr = qrMap[t.id];
              const isCopied = copiedId === t.id;
              return (
                <div
                  key={t.id}
                  className="p-4 rounded-xl border border-slate-200 bg-white flex flex-col items-center text-center justify-between"
                >
                  <div className="w-full flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      {canDeleteTable && (
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(t.id)}
                          onChange={() => toggleSelectTable(t.id)}
                          className="mt-1 w-4 h-4 accent-slate-900 cursor-pointer shrink-0"
                          aria-label={`Select table ${t.number}`}
                        />
                      )}
                      <div className="text-left min-w-0">
                        <p className="font-display font-bold text-slate-950">{t.number}</p>
                        <p className="text-xs text-slate-500 truncate">
                          {t.label} · {t.zone}
                        </p>
                      </div>
                    </div>
                    {canDeleteTable && (
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(t)}
                      aria-label={`Delete table ${t.number}`}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                    )}
                  </div>

                  <div className="my-3">
                    {qr ? (
                      <img
                        src={qr}
                        alt={`Table ${t.number} QR`}
                        className="w-40 h-40 rounded-lg border border-slate-200 p-1"
                      />
                    ) : (
                      <div className="w-40 h-40 rounded-lg bg-slate-100 animate-pulse" />
                    )}
                  </div>

                  <p className="text-[10px] font-mono text-slate-400 truncate w-full mb-2.5 px-1">
                    {url}
                  </p>

                  <div className="w-full flex items-center gap-1.5">
                    {qr && (
                      <a
                        href={qr}
                        download={`${vendor.slug}-${t.number}.png`}
                        title="Download QR PNG"
                        className="inline-flex items-center justify-center gap-1 py-2 px-2.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-800 hover:bg-slate-50"
                      >
                        <Download className="w-3.5 h-3.5" />
                        PNG
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => copyTableLink(t.id, url)}
                      title="Copy Table QR URL"
                      className="inline-flex items-center justify-center gap-1 py-2 px-2.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
                    >
                      {isCopied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{isCopied ? 'Copied' : 'Copy'}</span>
                    </button>
                    <Link
                      to={url}
                      className="flex-1 inline-flex items-center justify-center gap-1 py-2 px-2.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 whitespace-nowrap"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Open
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
          {tables.length > TABLES_PAGE_SIZE && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <Pagination
                total={tables.length}
                page={safePage}
                pageSize={TABLES_PAGE_SIZE}
                onPageChange={setPage}
                itemLabel="tables"
              />
            </div>
          )}
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    {canDeleteTable && (
                      <th className="py-3 pl-4 pr-2 w-10">
                        <input
                          type="checkbox"
                          checked={allTablesSelected}
                          onChange={toggleSelectAllTables}
                          className="w-4 h-4 accent-slate-900 cursor-pointer"
                          aria-label="Select all tables"
                        />
                      </th>
                    )}
                    <th className="py-3 px-4">QR</th>
                    <th className="py-3 px-4">Table</th>
                    <th className="py-3 px-4">Zone</th>
                    <th className="py-3 px-4">Seats</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">QR Menu Link</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pagedTables.map((t) => {
                    const url = `/r/${vendor.slug}?table=${encodeURIComponent(t.number)}&mode=dine_in`;
                    const qr = qrMap[t.id];
                    const isCopied = copiedId === t.id;
                    return (
                      <tr
                        key={t.id}
                        className={`hover:bg-slate-50/80 transition-colors ${
                          selectedIds.includes(t.id) ? 'bg-red-50/40' : ''
                        }`}
                      >
                        {canDeleteTable && (
                          <td className="py-2.5 pl-4 pr-2">
                            <input
                              type="checkbox"
                              checked={selectedIds.includes(t.id)}
                              onChange={() => toggleSelectTable(t.id)}
                              className="w-4 h-4 accent-slate-900 cursor-pointer"
                              aria-label={`Select table ${t.number}`}
                            />
                          </td>
                        )}
                        <td className="py-2.5 px-4">
                          {qr ? (
                            <img
                              src={qr}
                              alt={`Table ${t.number} QR`}
                              className="w-11 h-11 rounded-md border border-slate-200 p-0.5 bg-white"
                            />
                          ) : (
                            <div className="w-11 h-11 rounded-md bg-slate-100 animate-pulse" />
                          )}
                        </td>
                        <td className="py-2.5 px-4">
                          <p className="font-display font-bold text-slate-950">{t.number}</p>
                          <p className="text-xs text-slate-500">{t.label}</p>
                        </td>
                        <td className="py-2.5 px-4 text-xs text-slate-700">{t.zone}</td>
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-700">{t.capacity}</td>
                        <td className="py-2.5 px-4">
                          <span
                            className={`inline-block px-2 py-0.5 rounded text-xs font-semibold capitalize ${
                              t.status === 'occupied'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {t.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-500 max-w-[220px] truncate">
                          {url}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="flex items-center justify-end gap-1.5">
                            {qr && (
                              <a
                                href={qr}
                                download={`${vendor.slug}-${t.number}.png`}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100"
                              >
                                <Download className="w-3.5 h-3.5" />
                                PNG
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => copyTableLink(t.id, url)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                            >
                              {isCopied ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              {isCopied ? 'Copied' : 'Copy'}
                            </button>
                            <Link
                              to={url}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              Open
                            </Link>
                            {canDeleteTable && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(t)}
                              aria-label={`Delete table ${t.number}`}
                              className="p-1.5 rounded-lg border border-red-200 bg-white text-red-600 hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination
              total={tables.length}
              page={safePage}
              pageSize={TABLES_PAGE_SIZE}
              onPageChange={setPage}
              itemLabel="tables"
            />
          </div>
        )}
      </div>

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Delete Dining Table"
        itemName={deleteTarget ? `${deleteTarget.number} (${deleteTarget.label})` : undefined}
        description="Deleting this table removes its QR code from your floor plan. Guests scanning old printed QR codes will default to general table selection."
        confirmLabel="Delete Table"
        deleting={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />

      <ConfirmDeleteModal
        open={Boolean(bulkDeleteIds)}
        title="Delete Selected Tables"
        itemName={`${bulkDeleteIds?.length ?? 0} table(s)`}
        description="This permanently removes the selected tables and their QR codes. Guests scanning old printed QR codes will default to general table selection. This cannot be undone."
        confirmLabel="Delete Tables"
        deleting={deleting}
        onCancel={() => setBulkDeleteIds(null)}
        onConfirm={handleBulkDeleteTables}
      />
    </VendorLayout>
  );
}
