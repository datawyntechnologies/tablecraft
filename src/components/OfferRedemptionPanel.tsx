import React, { useCallback, useEffect, useState } from 'react';
import {
  BadgePercent,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Search,
  TicketPercent,
} from 'lucide-react';
import type { OfferRedemption, OfferRedemptionStats } from '../shared/types';
import { useAuth } from '../context/AuthContext';

interface OfferRedemptionPanelProps {
  statsUrl: string;
  redemptionsUrl: string;
  currencySymbol?: string;
  /** When true, shows the vendor/tenant column (Super Admin view). */
  showVendor?: boolean;
}

function fmtDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString();
}

function scopeLabel(scope: OfferRedemptionStats['scope']): string {
  return scope === 'platform' ? 'Platform' : scope === 'popup' ? 'Popup' : 'Restaurant';
}

const HISTORY_PAGE_SIZE = 20;

interface RedemptionHistoryState {
  rows: OfferRedemption[];
  total: number;
  page: number;
  loading: boolean;
}

/** Lazily-loaded, searchable + paginated redemption history for one offer. */
function OfferHistoryTable({
  redemptionsUrl,
  offerKey,
  currencySymbol,
}: {
  redemptionsUrl: string;
  offerKey: string;
  currencySymbol: string;
}) {
  const { apiFetch } = useAuth();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [state, setState] = useState<RedemptionHistoryState>({
    rows: [],
    total: 0,
    page: 1,
    loading: true,
  });

  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true }));
    try {
      const params = new URLSearchParams({
        offerKey,
        page: String(page),
        pageSize: String(HISTORY_PAGE_SIZE),
      });
      if (q.trim()) params.set('q', q.trim());
      if (status) params.set('status', status);
      const res = await apiFetch<{ redemptions: OfferRedemption[]; total: number }>(
        `${redemptionsUrl}${redemptionsUrl.includes('?') ? '&' : '?'}${params.toString()}`
      );
      setState({ rows: res.redemptions || [], total: res.total || 0, page, loading: false });
    } catch {
      setState({ rows: [], total: 0, page, loading: false });
    }
  }, [apiFetch, redemptionsUrl, offerKey, page, q, status]);

  useEffect(() => {
    const t = setTimeout(() => void load(), q ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  const totalPages = Math.max(1, Math.ceil(state.total / HISTORY_PAGE_SIZE));

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Search customer, order, code…"
            className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px]"
          />
        </div>
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className="px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] text-slate-700"
          aria-label="Filter by status"
        >
          <option value="">All statuses</option>
          <option value="redeemed">Redeemed</option>
          <option value="reserved">Reserved</option>
          <option value="voided">Voided</option>
          <option value="released">Released</option>
        </select>
        <span className="text-[10px] text-slate-400 ml-auto">
          {state.total} record{state.total === 1 ? '' : 's'}
        </span>
      </div>

      {state.loading ? (
        <p className="text-[11px] text-slate-400 py-2">Loading history…</p>
      ) : state.rows.length === 0 ? (
        <p className="text-[11px] text-slate-400 py-2">No redemptions match.</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-[11px]">
              <thead>
                <tr className="text-left text-slate-400">
                  <th className="py-1 pr-3 font-medium">When</th>
                  <th className="py-1 pr-3 font-medium">Customer</th>
                  <th className="py-1 pr-3 font-medium">Contact</th>
                  <th className="py-1 pr-3 font-medium">Order</th>
                  <th className="py-1 pr-3 font-medium text-right">Discount</th>
                  <th className="py-1 pr-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {state.rows.map((r) => (
                  <tr key={r.id} className="border-t border-slate-50">
                    <td className="py-1.5 pr-3 text-slate-500 whitespace-nowrap">
                      {fmtDate(r.redeemedAt || r.createdAt)}
                    </td>
                    <td className="py-1.5 pr-3 text-slate-700">
                      {r.customerName || 'Guest'}
                      {r.customerId ? (
                        <span className="block text-[9px] text-slate-400 font-mono">{r.customerId}</span>
                      ) : null}
                    </td>
                    <td className="py-1.5 pr-3 text-slate-500 whitespace-nowrap">
                      {r.maskedPhone || r.maskedEmail || '—'}
                    </td>
                    <td className="py-1.5 pr-3 font-mono text-slate-500">{r.orderId || '—'}</td>
                    <td className="py-1.5 pr-3 text-right font-mono">
                      {currencySymbol}
                      {Number(r.discountAmount || 0).toFixed(2)}
                    </td>
                    <td className="py-1.5 pr-3">
                      <span
                        className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                          r.status === 'redeemed'
                            ? 'bg-emerald-50 text-emerald-700'
                            : r.status === 'reserved'
                              ? 'bg-amber-50 text-amber-700'
                              : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {r.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {totalPages > 1 && (
            <div className="flex items-center justify-end gap-1 pt-1">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="p-1 rounded border border-slate-300 text-slate-600 disabled:opacity-40 cursor-pointer"
                aria-label="Previous page"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="text-[10px] text-slate-500 px-1">
                {page} / {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="p-1 rounded border border-slate-300 text-slate-600 disabled:opacity-40 cursor-pointer"
                aria-label="Next page"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function OfferRedemptionPanel({
  statsUrl,
  redemptionsUrl,
  currencySymbol = '₹',
  showVendor = false,
}: OfferRedemptionPanelProps) {
  const { apiFetch } = useAuth();
  const [stats, setStats] = useState<OfferRedemptionStats[]>([]);
  const [vendorNames, setVendorNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expandedOffer, setExpandedOffer] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const s = await apiFetch<{ stats: OfferRedemptionStats[] }>(statsUrl);
      setStats(s.stats || []);
      if (showVendor) {
        try {
          const v = await apiFetch<{ vendors: { id: string; settings?: { restaurantName?: string }; slug?: string }[] }>(
            '/api/admin/vendors'
          );
          const map: Record<string, string> = {};
          for (const ven of v.vendors || []) {
            map[ven.id] = ven.settings?.restaurantName || ven.slug || ven.id;
          }
          setVendorNames(map);
        } catch {
          // vendor names are decorative — ignore failures
        }
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [apiFetch, statsUrl, showVendor]);

  useEffect(() => {
    void load();
  }, [load]);

  // ---- Aggregate analytics strip ----
  const totalOffers = stats.length;
  const activeOffers = stats.filter((s) => s.active).length;
  const expiredOffers = stats.filter((s) => s.expired || (!s.active && s.expiresAt && Date.parse(s.expiresAt) < Date.now())).length;
  const totalClaims = stats.reduce((n, s) => n + (s.claims || 0), 0);
  const totalRedeemed = stats.reduce((n, s) => n + s.redeemed, 0);
  const totalReserved = stats.reduce((n, s) => n + (s.reserved || 0), 0);
  const remainingRedemptions = stats.reduce((n, s) => n + (s.remainingTotal ?? 0), 0);
  const redemptionRate =
    totalClaims > 0 ? Math.round((totalRedeemed / totalClaims) * 100) : totalRedeemed > 0 ? 100 : 0;

  if (loading && stats.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-6 text-sm text-slate-500">
        Loading redemption stats…
      </div>
    );
  }
  if (error) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
        <p className="text-sm text-red-600">{error}</p>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Retry
        </button>
      </div>
    );
  }
  if (stats.length === 0) {
    return null;
  }

  const summaryCards: { label: string; value: string; icon: React.ReactNode }[] = [
    { label: 'Total Offers', value: String(totalOffers), icon: <TicketPercent className="w-3.5 h-3.5" /> },
    { label: 'Active Offers', value: String(activeOffers), icon: <BadgePercent className="w-3.5 h-3.5" /> },
    { label: 'Total Claims', value: String(totalClaims), icon: <TicketPercent className="w-3.5 h-3.5" /> },
    { label: 'Successful Redemptions', value: String(totalRedeemed), icon: <TicketPercent className="w-3.5 h-3.5" /> },
    { label: 'Remaining Redemptions', value: String(remainingRedemptions), icon: <TicketPercent className="w-3.5 h-3.5" /> },
    { label: 'Expired Offers', value: String(expiredOffers), icon: <TicketPercent className="w-3.5 h-3.5" /> },
    { label: 'Redemption Rate', value: `${redemptionRate}%`, icon: <TicketPercent className="w-3.5 h-3.5" /> },
  ];

  return (
    <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <span className="w-8 h-8 rounded-lg bg-slate-100 text-slate-800 flex items-center justify-center shrink-0 mt-0.5">
            <TicketPercent className="w-4 h-4" />
          </span>
          <div>
            <h2 className="font-display text-base font-bold text-slate-950">Offer Redemptions</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Live usage counts and redemption history for your offers.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      {/* Analytics summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
        {summaryCards.map((c) => (
          <div key={c.label} className="rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2">
            <div className="flex items-center gap-1 text-[10px] font-medium text-slate-400 uppercase tracking-wide">
              {c.icon}
              <span className="truncate">{c.label}</span>
            </div>
            <p className="text-sm font-bold text-slate-900 mt-0.5 font-mono">{c.value}</p>
          </div>
        ))}
      </div>
      {totalReserved > 0 && (
        <p className="text-[10px] text-slate-400">
          {totalReserved} redemption{totalReserved === 1 ? '' : 's'} currently reserved by in-flight
          checkouts.
        </p>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-slate-400 border-b border-slate-200">
              <th className="py-2 pr-3 font-medium">Code</th>
              <th className="py-2 pr-3 font-medium">Offer</th>
              {showVendor && <th className="py-2 pr-3 font-medium">Restaurant</th>}
              <th className="py-2 pr-3 font-medium">Scope</th>
              <th className="py-2 pr-3 font-medium text-right">Used</th>
              <th className="py-2 pr-3 font-medium text-right">Reserved</th>
              <th className="py-2 pr-3 font-medium text-right">Claims</th>
              <th className="py-2 pr-3 font-medium text-right">Per-customer</th>
              <th className="py-2 pr-3 font-medium text-right">Total limit</th>
              <th className="py-2 pr-3 font-medium text-right">Remaining</th>
              <th className="py-2 pr-3 font-medium">Validity</th>
              <th className="py-2 pr-3 font-medium">Status</th>
              <th className="py-2 font-medium" />
            </tr>
          </thead>
          <tbody>
            {stats.map((s) => {
              const open = expandedOffer === s.offerKey;
              return (
                <React.Fragment key={s.offerKey}>
                  <tr className="border-b border-slate-100 align-top">
                    <td className="py-2.5 pr-3 font-mono font-semibold text-slate-800">{s.code || '—'}</td>
                    <td className="py-2.5 pr-3 text-slate-600 max-w-[180px] truncate">{s.title || s.offerId}</td>
                    {showVendor && (
                      <td className="py-2.5 pr-3 text-slate-600">
                        {s.vendorId ? vendorNames[s.vendorId] || s.vendorId : 'Platform-wide'}
                      </td>
                    )}
                    <td className="py-2.5 pr-3 text-slate-500">{scopeLabel(s.scope)}</td>
                    <td className="py-2.5 pr-3 text-right font-mono">{s.redeemed}</td>
                    <td className="py-2.5 pr-3 text-right font-mono text-slate-400">{s.reserved || '—'}</td>
                    <td className="py-2.5 pr-3 text-right font-mono">
                      {s.claims !== undefined ? s.claims : '—'}
                      {s.maxClaims !== undefined ? `/${s.maxClaims}` : ''}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono">{s.perCustomerLimit ?? '∞'}</td>
                    <td className="py-2.5 pr-3 text-right font-mono">{s.totalLimit ?? '∞'}</td>
                    <td className="py-2.5 pr-3 text-right font-mono">
                      {s.remainingTotal !== undefined ? s.remainingTotal : '∞'}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-500 whitespace-nowrap">
                      {s.startsAt || s.expiresAt ? (
                        <>
                          {s.startsAt ? fmtDate(s.startsAt) : '…'} → {s.expiresAt ? fmtDate(s.expiresAt) : '…'}
                        </>
                      ) : (
                        'Always'
                      )}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          s.active
                            ? 'bg-emerald-50 text-emerald-700'
                            : s.expired
                              ? 'bg-amber-50 text-amber-700'
                              : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {s.active ? 'Active' : s.expired ? 'Expired' : 'Inactive'}
                      </span>
                    </td>
                    <td className="py-2.5">
                      <button
                        type="button"
                        onClick={() => setExpandedOffer(open ? null : s.offerKey)}
                        className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-900 cursor-pointer"
                        aria-label={open ? 'Hide redemptions' : 'Show redemptions'}
                      >
                        {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                      </button>
                    </td>
                  </tr>
                  {open && (
                    <tr className="border-b border-slate-100">
                      <td colSpan={showVendor ? 13 : 12} className="py-2 pl-6">
                        <OfferHistoryTable
                          redemptionsUrl={redemptionsUrl}
                          offerKey={s.offerKey}
                          currencySymbol={currencySymbol}
                        />
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
