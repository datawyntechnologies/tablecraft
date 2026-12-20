import React, { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, RefreshCw, TicketPercent } from 'lucide-react';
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

export function OfferRedemptionPanel({
  statsUrl,
  redemptionsUrl,
  currencySymbol = '₹',
  showVendor = false,
}: OfferRedemptionPanelProps) {
  const { apiFetch } = useAuth();
  const [stats, setStats] = useState<OfferRedemptionStats[]>([]);
  const [redemptions, setRedemptions] = useState<OfferRedemption[]>([]);
  const [vendorNames, setVendorNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expandedOffer, setExpandedOffer] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [s, r] = await Promise.all([
        apiFetch<{ stats: OfferRedemptionStats[] }>(statsUrl),
        apiFetch<{ redemptions: OfferRedemption[] }>(redemptionsUrl),
      ]);
      setStats(s.stats || []);
      setRedemptions(r.redemptions || []);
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
  }, [apiFetch, statsUrl, redemptionsUrl, showVendor]);

  useEffect(() => {
    void load();
  }, [load]);

  const redemptionsFor = (offerKey: string) => redemptions.filter((r) => r.offerKey === offerKey);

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
              const rows = redemptionsFor(s.offerKey);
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
                          s.active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {s.active ? 'Active' : 'Inactive'}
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
                        {rows.length > 0 ? `${rows.length}` : ''}
                      </button>
                    </td>
                  </tr>
                  {open && (
                    <tr className="border-b border-slate-100">
                      <td colSpan={showVendor ? 12 : 11} className="py-2 pl-6">
                        {rows.length === 0 ? (
                          <p className="text-[11px] text-slate-400 py-2">No redemptions yet.</p>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full text-[11px]">
                              <thead>
                                <tr className="text-left text-slate-400">
                                  <th className="py-1 pr-3 font-medium">When</th>
                                  <th className="py-1 pr-3 font-medium">Customer</th>
                                  <th className="py-1 pr-3 font-medium">Order</th>
                                  <th className="py-1 pr-3 font-medium text-right">Discount</th>
                                  <th className="py-1 pr-3 font-medium">Status</th>
                                </tr>
                              </thead>
                              <tbody>
                                {rows.slice(0, 50).map((r) => (
                                  <tr key={r.id} className="border-t border-slate-50">
                                    <td className="py-1.5 pr-3 text-slate-500 whitespace-nowrap">{fmtDate(r.redeemedAt || r.createdAt)}</td>
                                    <td className="py-1.5 pr-3 text-slate-700">{r.customerName || 'Guest'}</td>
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
                            {rows.length > 50 && (
                              <p className="text-[10px] text-slate-400 pt-1">Showing latest 50 of {rows.length}.</p>
                            )}
                          </div>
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
    </section>
  );
}
