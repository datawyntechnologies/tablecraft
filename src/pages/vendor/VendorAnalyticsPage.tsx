import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Armchair,
  Banknote,
  BarChart3,
  CheckCircle2,
  Clock3,
  Download,
  FileBarChart,
  PieChart,
  Receipt,
  RefreshCw,
  ShoppingBag,
  Users,
  XCircle,
} from 'lucide-react';
import VendorLayout from './VendorLayout';
import VendorReportsCenter from './VendorReportsCenter';
import { useVendorWorkspace } from '../../context/VendorWorkspaceContext';
import { useAuth } from '../../context/AuthContext';
import {
  DonutChart,
  HorizontalDistributionChart,
  PeakHoursChart,
  RevenueTrendChart,
  StatCard,
} from '../../components/AnalyticsCharts';
import {
  chooseGranularity,
  CustomRangeInput,
  DatePresetKey,
  ORDER_STATUSES,
  ORDER_STATUS_LABELS,
  PAYMENT_MODE_LABELS,
  resolveRange,
  downloadCsv,
  type VendorAnalyticsResponse,
} from '../../shared/analytics';


const DAY_MS = 86_400_000;

const PRESETS: { key: DatePresetKey; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: '7d', label: '7 Days' },
  { key: '30d', label: '30 Days' },
  { key: '90d', label: '90 Days' },
  { key: 'ytd', label: 'This Year' },
  { key: 'custom', label: 'Custom' },
];

function pctDelta(current: number, previous: number): number | null {
  if (previous <= 0) return current > 0 ? null : 0;
  return ((current - previous) / previous) * 100;
}

export default function VendorAnalyticsPage() {
  const { vendor, customers, tables, loading, reload, ensureModules } =
    useVendorWorkspace();
  const { apiFetch, user, can } = useAuth();
  const [tab, setTab] = useState<'analytics' | 'reports'>('analytics');

  // Customers are still needed client-side for the Customer report; all other
  // analytics/report data now comes from server-side aggregation endpoints.
  useEffect(() => {
    void ensureModules('customers');
  }, [ensureModules]);

  // Record meaningful feature usage — fire and forget.
  useEffect(() => {
    if (user?.role !== 'vendor') return;
    void apiFetch('/api/vendor/usage/ping', { method: 'POST', body: JSON.stringify({ featureKey: 'sales_analytics', action: 'viewed' }) }).catch(() => undefined);
    void apiFetch('/api/vendor/usage/ping', { method: 'POST', body: JSON.stringify({ featureKey: 'reports', action: 'viewed' }) }).catch(() => undefined);
  }, [user?.role, apiFetch]);

  const [preset, setPreset] = useState<DatePresetKey>('30d');
  const [custom, setCustom] = useState<CustomRangeInput>({ from: '', to: '' });
  const [compare, setCompare] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date>(() => new Date());

  const range = useMemo(() => resolveRange(preset, custom), [preset, custom]);
  const granularity = useMemo(
    () => chooseGranularity((range.toMs - range.fromMs) / DAY_MS),
    [range]
  );

  // ---- Server-side analytics (complete history, vendor-scoped) ----
  const [analytics, setAnalytics] = useState<VendorAnalyticsResponse | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(true);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const requestSeq = useRef(0);

  useEffect(() => {
    if (!vendor) return;
    const seq = ++requestSeq.current;
    setAnalyticsLoading(true);
    setAnalyticsError(null);
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const params = new URLSearchParams({
      from: String(range.fromMs),
      to: String(range.toMs),
      tz,
    });
    if (compare) params.set('compare', '1');
    apiFetch<VendorAnalyticsResponse>(`/api/vendor/analytics?${params}`)
      .then((d) => {
        if (requestSeq.current === seq) setAnalytics(d);
      })
      .catch((err) => {
        if (requestSeq.current === seq) {
          setAnalyticsError(err instanceof Error ? err.message : 'Failed to load analytics.');
        }
      })
      .finally(() => {
        if (requestSeq.current === seq) setAnalyticsLoading(false);
      });
    return () => {
      requestSeq.current = seq + 1; // invalidate in-flight response on re-run
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiFetch, vendor?.id, range.fromMs, range.toMs, compare, nonce]);

  const ad = analytics?.current;
  const ap = compare ? analytics?.previous : undefined;
  const series = useMemo(() => ad?.series ?? [], [ad]);
  const prevSeries = useMemo(() => ap?.series ?? [], [ap]);

  // ---- KPIs ----
  const kpis = useMemo(() => {
    const revenue = ad?.revenue ?? 0;
    const prevRevenue = ap?.revenue ?? 0;
    const count = ad?.orders ?? 0;
    const prevCount = ap?.orders ?? 0;
    return {
      revenue,
      prevRevenue,
      count,
      prevCount,
      aov: ad?.aov ?? 0,
      prevAov: ap?.aov ?? 0,
      completed: ad?.completed ?? 0,
      prevCompleted: ap?.completed ?? 0,
      pending: ad?.pending ?? 0,
      prevPending: ap?.pending ?? 0,
      cancelled: ad?.cancelled ?? 0,
      prevCancelled: ap?.cancelled ?? 0,
    };
  }, [ad, ap]);

  const sparkRevenue = useMemo(() => series.map((p) => p.revenue), [series]);
  const sparkOrders = useMemo(() => series.map((p) => p.orders), [series]);

  // ---- Distributions ----
  const orderTypeSegments = useMemo(() => {
    const counts = ad?.orderTypes ?? { dine_in: 0, takeaway: 0, delivery: 0 };
    const primary = vendor?.settings.primaryColor || '#0F172A';
    const secondary = vendor?.settings.secondaryColor || '#64748B';
    return [
      { label: 'Dine-In', value: counts.dine_in, color: primary },
      { label: 'Takeaway', value: counts.takeaway, color: secondary },
      { label: 'Delivery', value: counts.delivery, color: '#0D9488' },
    ];
  }, [ad, vendor]);

  const totalOrdersInRange = useMemo(
    () => ORDER_STATUSES.reduce((s, st) => s + (ad?.statuses?.[st] ?? 0), 0),
    [ad]
  );

  const statusItems = useMemo(() => {
    return ORDER_STATUSES.filter((s) => (ad?.statuses?.[s] ?? 0) > 0).map((s) => {
      const v = ad?.statuses?.[s] ?? 0;
      return {
        label: ORDER_STATUS_LABELS[s],
        value: v,
        sublabel: `${(((v) / Math.max(1, totalOrdersInRange)) * 100).toFixed(0)}% of orders`,
      };
    });
  }, [ad, totalOrdersInRange]);

  const productStats = useMemo(() => {
    return {
      topProducts: (ad?.topProducts ?? []).map((d) => ({
        label: d.name,
        value: d.revenue,
        sublabel: `${d.qty} sold`,
      })),
      categoryItems: (ad?.categories ?? []).map((c) => ({
        label: c.category,
        value: c.revenue,
        sublabel: `${c.qty} items · ${c.orders} orders`,
      })),
    };
  }, [ad]);

  const hourBuckets = useMemo(() => ad?.peakHours ?? [], [ad]);

  // ---- Payment modes (settled bills) ----
  const paymentItems = useMemo(() => {
    const modes = ad?.paymentModes ?? {};
    return Object.entries(modes)
      .sort((a, b) => b[1].total - a[1].total)
      .map(([mode, v]) => ({
        label: PAYMENT_MODE_LABELS[mode as keyof typeof PAYMENT_MODE_LABELS] || mode.toUpperCase(),
        value: v.total,
      }));
  }, [ad]);

  // ---- Customer insights (server-aggregated) ----
  const customerInsights = useMemo(
    () =>
      ad?.customers ?? {
        total: 0,
        activeInRange: 0,
        newInRange: 0,
        returning: 0,
        vip: 0,
      },
    [ad]
  );

  // ---- Tables (current snapshot) ----
  const tableStats = useMemo(
    () => ({
      total: tables.length,
      occupied: tables.filter((t) => t.status === 'occupied').length,
    }),
    [tables]
  );

  if (!vendor) return null;

  const cur = vendor.settings.currencySymbol;
  const primary = vendor.settings.primaryColor || '#0F172A';
  const secondary = vendor.settings.secondaryColor || '#64748B';
  const canExport = can('analytics', 'export');

  const fmtMoney = (v: number) =>
    `${cur}${v.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

  const granularityLabel =
    granularity === 'day' ? 'daily' : granularity === 'week' ? 'weekly' : 'monthly';

  const handleExport = () => {
    const headers = ['Period', 'Revenue', 'Orders'];
    const rows = series.map((p) => [p.label, p.revenue.toFixed(2), p.orders]);
    rows.push(['TOTAL', kpis.revenue.toFixed(2), kpis.count]);
    downloadCsv(
      `analytics-${preset}-${Date.now()}.csv`,
      headers,
      rows
    );
  };

  const handleRefresh = async () => {
    setNonce((n) => n + 1);
    await reload();
    setLastUpdated(new Date());
  };

  const rangeLabel =
    preset === 'custom' ? `${custom.from || '…'} → ${custom.to || '…'}` : range.label;

  return (
    <VendorLayout moduleKey="analytics" title="Analytics & Reports">
      <div className="space-y-6">
        {/* Header + tabs */}
        <div className="flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="min-w-0">
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-950 tracking-tight">
                {tab === 'analytics' ? 'Analytics' : 'Reports'}
              </h1>
              <p className="text-sm text-slate-500 mt-1">
                {tab === 'analytics'
                  ? 'Revenue, orders, and product performance for your restaurant.'
                  : 'Generate and export detailed business reports.'}
              </p>
            </div>
            {/* Tab switch */}
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setTab('analytics')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  tab === 'analytics' ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <BarChart3 className="w-3.5 h-3.5" />
                Analytics
              </button>
              <button
                type="button"
                onClick={() => setTab('reports')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  tab === 'reports' ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileBarChart className="w-3.5 h-3.5" />
                Reports
              </button>
            </div>
          </div>

          {tab === 'analytics' && (
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
              {/* Date presets */}
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto">
                {PRESETS.map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => setPreset(p.key)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                      preset === p.key ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {preset === 'custom' && (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="date"
                      value={custom.from}
                      max={custom.to || undefined}
                      onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))}
                      className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-700"
                      aria-label="From date"
                    />
                    <span className="text-xs text-slate-400">→</span>
                    <input
                      type="date"
                      value={custom.to}
                      min={custom.from || undefined}
                      onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))}
                      className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-700"
                      aria-label="To date"
                    />
                  </div>
                )}

                <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={compare}
                    onChange={(e) => setCompare(e.target.checked)}
                    className="accent-slate-900"
                  />
                  Compare previous period
                </label>

                {canExport && (
                  <button
                    type="button"
                    onClick={handleExport}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export CSV
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void handleRefresh()}
                  title="Refresh data"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                </button>
                <span className="text-[11px] text-slate-400 font-mono hidden md:inline">
                  Updated {lastUpdated.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
            </div>
          )}
        </div>

        {tab === 'reports' ? (
          <VendorReportsCenter
            customers={customers}
            currencySymbol={cur}
            restaurantName={vendor.settings.restaurantName}
            canExport={canExport}
          />
        ) : analyticsError ? (
          <div className="bg-white border border-red-200 rounded-2xl px-5 py-12 text-center">
            <p className="text-sm font-medium text-red-700">{analyticsError}</p>
            <button
              type="button"
              onClick={() => setNonce((n) => n + 1)}
              className="mt-3 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry
            </button>
          </div>
        ) : analyticsLoading && !analytics ? (
          <div className="bg-white border border-slate-200/90 rounded-2xl px-5 py-16 text-center">
            <RefreshCw className="w-6 h-6 text-slate-300 animate-spin mx-auto" />
            <p className="text-sm text-slate-500 mt-3">Loading analytics…</p>
          </div>
        ) : (
          <>
            {analytics && totalOrdersInRange === 0 && (
              <div className="bg-slate-50 border border-slate-200/90 rounded-2xl px-5 py-4 text-sm text-slate-500">
                No orders recorded in {rangeLabel.toLowerCase()} yet — try a wider date range.
              </div>
            )}
            {/* KPI cards */}
            <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-4">
              <StatCard
                index={0}
                icon={<Banknote className="w-4 h-4" />}
                label="Total Revenue"
                value={fmtMoney(kpis.revenue)}
                delta={compare ? pctDelta(kpis.revenue, kpis.prevRevenue) : null}
                deltaLabel="vs prev"
                spark={sparkRevenue}
                sparkColor={primary}
                iconClassName="bg-emerald-50 text-emerald-600"
              />
              <StatCard
                index={1}
                icon={<ShoppingBag className="w-4 h-4" />}
                label="Total Orders"
                value={kpis.count.toLocaleString('en-IN')}
                delta={compare ? pctDelta(kpis.count, kpis.prevCount) : null}
                deltaLabel="vs prev"
                spark={sparkOrders}
                sparkColor={primary}
                iconClassName="bg-sky-50 text-sky-600"
              />
              <StatCard
                index={2}
                icon={<Receipt className="w-4 h-4" />}
                label="Avg Order Value"
                value={fmtMoney(kpis.aov)}
                delta={compare ? pctDelta(kpis.aov, kpis.prevAov) : null}
                deltaLabel="vs prev"
                iconClassName="bg-violet-50 text-violet-600"
              />
              <StatCard
                index={3}
                icon={<CheckCircle2 className="w-4 h-4" />}
                label="Completed Orders"
                value={kpis.completed.toLocaleString('en-IN')}
                delta={compare ? pctDelta(kpis.completed, kpis.prevCompleted) : null}
                deltaLabel="vs prev"
                iconClassName="bg-teal-50 text-teal-600"
              />
              <StatCard
                index={4}
                icon={<Clock3 className="w-4 h-4" />}
                label="Pending Orders"
                value={kpis.pending.toLocaleString('en-IN')}
                delta={compare ? pctDelta(kpis.pending, kpis.prevPending) : null}
                deltaLabel="vs prev"
                sub="Placed, preparing or ready"
                iconClassName="bg-amber-50 text-amber-600"
              />
              <StatCard
                index={5}
                icon={<XCircle className="w-4 h-4" />}
                label="Cancelled Orders"
                value={kpis.cancelled.toLocaleString('en-IN')}
                delta={compare ? pctDelta(kpis.cancelled, kpis.prevCancelled) : null}
                deltaLabel="vs prev"
                invertDelta
                iconClassName="bg-red-50 text-red-500"
              />
            </div>

            {/* Main revenue chart + order type donut */}
            <div className="grid lg:grid-cols-12 gap-4 sm:gap-6">
              <div className="lg:col-span-8">
                <RevenueTrendChart
                  title="Revenue & Order Trends"
                  subtitle={`${rangeLabel} · ${granularityLabel} buckets${compare ? ' · dashed line = previous period' : ''}`}
                  data={series}
                  compareData={compare ? prevSeries : undefined}
                  compareLabel="Previous period"
                  currencySymbol={cur}
                  accentColor={primary}
                />
              </div>
              <div className="lg:col-span-4 bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-6 flex flex-col">
                <div className="mb-4">
                  <h2 className="font-display text-base font-bold text-slate-950">Order Type Mix</h2>
                  <p className="text-xs text-slate-500 mt-0.5">Non-cancelled orders · {rangeLabel}</p>
                </div>
                <DonutChart
                  segments={orderTypeSegments}
                  centerValue={kpis.count.toLocaleString('en-IN')}
                  centerLabel="orders"
                  formatValue={(v) => v.toLocaleString('en-IN')}
                />
              </div>
            </div>

            {/* Secondary charts */}
            <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4 sm:gap-6">
              <HorizontalDistributionChart
                title="Order Status"
                subtitle="All orders in selected period"
                items={statusItems}
                currencySymbol={cur}
                accentColor={secondary}
                formatValue={(v) => v.toLocaleString('en-IN')}
              />
              <PeakHoursChart
                title="Peak Ordering Hours"
                subtitle="Orders by hour of day"
                data={hourBuckets}
                currencySymbol={cur}
                accentColor={primary}
              />
              <HorizontalDistributionChart
                title="Settled Payment Modes"
                subtitle="Collected via bills in period"
                items={paymentItems}
                currencySymbol={cur}
                accentColor={primary}
              />
            </div>

            <div className="grid lg:grid-cols-12 gap-4 sm:gap-6">
              <div className="lg:col-span-7">
                <HorizontalDistributionChart
                  title="Top Selling Products"
                  subtitle="Ranked by revenue"
                  items={productStats.topProducts}
                  currencySymbol={cur}
                  accentColor={primary}
                />
              </div>
              <div className="lg:col-span-5">
                <HorizontalDistributionChart
                  title="Category Performance"
                  subtitle="Revenue contribution by category"
                  items={productStats.categoryItems}
                  currencySymbol={cur}
                  accentColor={secondary}
                />
              </div>
            </div>

            {/* Customer insights + table occupancy */}
            <div className="grid md:grid-cols-2 gap-4 sm:gap-6">
              <div className="bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-6">
                <div className="flex items-center gap-2.5 mb-4">
                  <span className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
                    <Users className="w-4 h-4" />
                  </span>
                  <div>
                    <h2 className="font-display text-base font-bold text-slate-950">Customer Insights</h2>
                    <p className="text-xs text-slate-500">Guests active in {rangeLabel.toLowerCase()}</p>
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {[
                    { label: 'Total Guests', value: customerInsights.total },
                    { label: 'Active in Period', value: customerInsights.activeInRange },
                    { label: 'New Guests', value: customerInsights.newInRange },
                    { label: 'Returning', value: customerInsights.returning },
                  ].map((s) => (
                    <div key={s.label} className="rounded-xl bg-slate-50 border border-slate-200/70 px-3 py-2.5">
                      <p className="text-[11px] font-medium text-slate-500">{s.label}</p>
                      <p className="font-mono text-lg font-bold text-slate-950 tabular-nums mt-0.5">
                        {s.value.toLocaleString('en-IN')}
                      </p>
                    </div>
                  ))}
                </div>
                {customerInsights.vip > 0 && (
                  <p className="text-xs text-slate-500 mt-3">
                    {customerInsights.vip} VIP {customerInsights.vip === 1 ? 'guest' : 'guests'} in your CRM.
                  </p>
                )}
              </div>

              <div className="bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-6">
                <div className="flex items-center gap-2.5 mb-4">
                  <span className="w-9 h-9 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center">
                    <Armchair className="w-4 h-4" />
                  </span>
                  <div>
                    <h2 className="font-display text-base font-bold text-slate-950">Table Occupancy</h2>
                    <p className="text-xs text-slate-500">Current floor status</p>
                  </div>
                </div>
                {tableStats.total === 0 ? (
                  <p className="text-sm text-slate-500 py-6 text-center">No tables configured yet.</p>
                ) : (
                  <>
                    <div className="flex items-end justify-between">
                      <p className="font-mono text-3xl font-bold text-slate-950 tabular-nums">
                        {tableStats.occupied}
                        <span className="text-base font-medium text-slate-400">/{tableStats.total}</span>
                      </p>
                      <p className="text-xs text-slate-500">
                        {Math.round((tableStats.occupied / tableStats.total) * 100)}% occupied now
                      </p>
                    </div>
                    <div className="flex h-2.5 rounded-full overflow-hidden bg-slate-100 mt-3">
                      <div
                        className="bg-orange-500 transition-all"
                        style={{ width: `${(tableStats.occupied / tableStats.total) * 100}%` }}
                      />
                    </div>
                    <p className="text-xs text-slate-500 mt-3">
                      {tableStats.total - tableStats.occupied} tables currently vacant.
                    </p>
                  </>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </VendorLayout>
  );
}
