import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'motion/react';
import {
  Armchair,
  ArrowRight,
  ArrowUpRight,
  Banknote,
  ChefHat,
  CreditCard,
  Receipt,
  RefreshCw,
  Search,
  ShoppingBag,
  Users,
} from 'lucide-react';
import VendorLayout from './VendorLayout';
import { useVendorWorkspace } from '../../context/VendorWorkspaceContext';
import { useAuth } from '../../context/AuthContext';
import {
  DonutChart,
  HorizontalDistributionChart,
  RevenueTrendChart,
  StatCard,
  type ChartPoint,
} from '../../components/AnalyticsCharts';
import type { Order, OrderStatus, OrderType } from '../../shared/types';

const DAY_MS = 86_400_000;

type PeriodKey = '7d' | '30d' | 'all';

const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: '7d', label: '7D' },
  { key: '30d', label: '30D' },
  { key: 'all', label: 'All' },
];

function startOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function bucketLabel(ts: number, spanMs: number): string {
  return new Date(ts).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
  });
}

interface SeriesResult {
  points: ChartPoint[];
  comparePoints: ChartPoint[];
  revenue: number;
  orders: number;
  prevRevenue: number;
  prevOrders: number;
}

function buildSeries(validOrders: Order[], period: PeriodKey): SeriesResult {
  const now = Date.now();
  const todayEnd = startOfDay(now) + DAY_MS;

  let startMs: number;
  let bucketMs: number;
  let count: number;

  if (period === '7d') {
    count = 7;
    bucketMs = DAY_MS;
    startMs = todayEnd - count * DAY_MS;
  } else if (period === '30d') {
    count = 30;
    bucketMs = DAY_MS;
    startMs = todayEnd - count * DAY_MS;
  } else {
    const earliest = validOrders.reduce((min, o) => {
      const t = Date.parse(o.createdAt);
      return Number.isFinite(t) ? Math.min(min, t) : min;
    }, now);
    const span = Math.max(DAY_MS, todayEnd - startOfDay(earliest));
    count = Math.min(12, Math.max(2, Math.ceil(span / (7 * DAY_MS))));
    bucketMs = Math.ceil(span / count);
    startMs = todayEnd - count * bucketMs;
  }

  const windowStart = startMs;
  const windowEnd = startMs + count * bucketMs;
  const prevStart = startMs - (windowEnd - windowStart);

  const points: ChartPoint[] = [];
  const comparePoints: ChartPoint[] = [];
  const revSeries: number[] = [];
  const ordSeries: number[] = [];
  const cmpRevSeries: number[] = [];
  const cmpOrdSeries: number[] = [];

  for (let i = 0; i < count; i++) {
    const bStart = windowStart + i * bucketMs;
    const bEnd = bStart + bucketMs;
    const pStart = prevStart + i * bucketMs;
    const pEnd = pStart + bucketMs;
    let rev = 0;
    let ord = 0;
    let prevRev = 0;
    let prevOrd = 0;
    for (const o of validOrders) {
      const ts = Date.parse(o.createdAt);
      if (!Number.isFinite(ts)) continue;
      if (ts >= bStart && ts < bEnd) {
        rev += o.total;
        ord += 1;
      }
      if (ts >= pStart && ts < pEnd) {
        prevRev += o.total;
        prevOrd += 1;
      }
    }
    points.push({
      label: bucketLabel(bStart + bucketMs / 2, bucketMs),
      revenue: Number(rev.toFixed(2)),
      orders: ord,
    });
    comparePoints.push({
      label: bucketLabel(pStart + bucketMs / 2, bucketMs),
      revenue: Number(prevRev.toFixed(2)),
      orders: prevOrd,
    });
    revSeries.push(rev);
    ordSeries.push(ord);
    cmpRevSeries.push(prevRev);
    cmpOrdSeries.push(prevOrd);
  }

  return {
    points,
    comparePoints,
    revenue: revSeries.reduce((a, b) => a + b, 0),
    orders: ordSeries.reduce((a, b) => a + b, 0),
    prevRevenue: cmpRevSeries.reduce((a, b) => a + b, 0),
    prevOrders: cmpOrdSeries.reduce((a, b) => a + b, 0),
  };
}

function pctDelta(current: number, previous: number): number | null {
  if (previous <= 0 || current <= 0) return null;
  return ((current - previous) / previous) * 100;
}

function orderTypeOf(o: Order): OrderType {
  if (o.orderType) return o.orderType;
  return o.tableId ? 'dine_in' : 'takeaway';
}

function orderTypeLabel(t: OrderType): string {
  if (t === 'delivery') return 'Delivery';
  if (t === 'takeaway') return 'Takeaway';
  return 'Dine-In';
}

const STATUS_FILTERS: { key: 'all' | OrderStatus; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'placed', label: 'New' },
  { key: 'preparing', label: 'Preparing' },
  { key: 'ready', label: 'Ready' },
  { key: 'completed', label: 'Completed' },
  { key: 'cancelled', label: 'Cancelled' },
];

function statusBadgeClass(status: OrderStatus): string {
  switch (status) {
    case 'placed':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'preparing':
      return 'bg-sky-50 text-sky-800 border-sky-200';
    case 'ready':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'completed':
      return 'bg-slate-100 text-slate-600 border-slate-200';
    case 'cancelled':
      return 'bg-red-50 text-red-700 border-red-200';
  }
}

function statusLabel(o: Order): string {
  if (o.status === 'placed') return 'New Order';
  if (o.status === 'preparing') return 'Preparing';
  if (o.status === 'ready') {
    if (o.orderType === 'delivery') return 'Out for Delivery';
    if (o.orderType === 'takeaway') return 'Ready for Pickup';
    return 'Ready / Served';
  }
  return o.status === 'completed' ? 'Completed' : 'Cancelled';
}

function paymentBadgeClass(p: Order['paymentStatus']): string {
  return p === 'paid'
    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
    : 'bg-amber-50 text-amber-800 border-amber-200';
}

export default function VendorOverviewPage() {
  const { vendor, orders, tables, customers, menuItems, loading, reload, ensureModules } =
    useVendorWorkspace();
  const { user } = useAuth();

  // Lazy-load the collections this dashboard needs beyond the initial pack.
  useEffect(() => {
    void ensureModules('customers', 'menu');
  }, [ensureModules]);
  const [period, setPeriod] = useState<PeriodKey>('30d');
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState<'all' | OrderStatus>('all');
  const reduceMotion = useReducedMotion();

  const validOrders = useMemo(() => orders.filter((o) => o.status !== 'cancelled'), [orders]);

  const analytics = useMemo(() => buildSeries(validOrders, period), [validOrders, period]);

  const categoryStats = useMemo(() => {
    const menuById = new Map(menuItems.map((m) => [m.id, m]));
    const revByCat = new Map<string, number>();
    const ordersByCat = new Map<string, Set<string>>();
    const dishStats = new Map<
      string,
      { name: string; qty: number; revenue: number; imageUrl: string; category: string }
    >();

    for (const o of validOrders) {
      const catsInOrder = new Set<string>();
      for (const item of o.items) {
        const menu = menuById.get(item.menuItemId);
        const cat = menu?.category || 'Other';
        catsInOrder.add(cat);
        revByCat.set(cat, (revByCat.get(cat) || 0) + item.lineTotal);
        const key = item.menuItemId || item.name;
        const cur = dishStats.get(key) || {
          name: item.name,
          qty: 0,
          revenue: 0,
          imageUrl: menu?.imageUrl || '',
          category: cat,
        };
        cur.qty += item.qty;
        cur.revenue += item.lineTotal;
        dishStats.set(key, cur);
      }
      for (const cat of catsInOrder) {
        if (!ordersByCat.has(cat)) ordersByCat.set(cat, new Set());
        ordersByCat.get(cat)!.add(o.id);
      }
    }

    const categoryItems = Array.from(revByCat.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([label, value]) => ({
        label,
        value,
        sublabel: `${ordersByCat.get(label)?.size ?? 0} orders`,
      }));

    const topProducts = Array.from(dishStats.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 6);

    return { categoryItems, topProducts };
  }, [validOrders, menuItems]);

  const orderTypeSegments = useMemo(() => {
    const counts: Record<OrderType, number> = { dine_in: 0, takeaway: 0, delivery: 0 };
    for (const o of validOrders) counts[orderTypeOf(o)] += 1;
    return [
      { label: 'Dine-In', value: counts.dine_in, color: vendor?.settings.primaryColor || '#0F172A' },
      { label: 'Takeaway', value: counts.takeaway, color: vendor?.settings.secondaryColor || '#64748B' },
      { label: 'Delivery', value: counts.delivery, color: '#0D9488' },
    ];
  }, [validOrders, vendor]);

  const statusMix = useMemo(() => {
    let active = 0;
    let completed = 0;
    let cancelled = 0;
    for (const o of orders) {
      if (o.status === 'cancelled') cancelled += 1;
      else if (o.status === 'completed') completed += 1;
      else active += 1;
    }
    return { active, completed, cancelled, total: orders.length };
  }, [orders]);

  const sparkRevenue = analytics.points.map((p) => p.revenue);
  const sparkOrders = analytics.points.map((p) => p.orders);

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return orders
      .filter((o) => (orderStatusFilter === 'all' ? true : o.status === orderStatusFilter))
      .filter(
        (o) =>
          !q ||
          o.orderNumber.toLowerCase().includes(q) ||
          o.customerName.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [orders, orderSearch, orderStatusFilter]);

  if (!vendor) return null;

  const cur = vendor.settings.currencySymbol;
  const primary = vendor.settings.primaryColor;
  const secondary = vendor.settings.secondaryColor;

  const activeOrders = orders.filter((o) => o.status !== 'completed' && o.status !== 'cancelled');
  const occupiedTables = tables.filter((t) => t.status === 'occupied').length;
  const pendingPayments = orders.filter(
    (o) => o.paymentStatus !== 'paid' && o.status !== 'cancelled'
  ).length;
  const vipCount = customers.filter((c) => c.tags.includes('VIP')).length;

  const avgOrderValue = analytics.orders > 0 ? analytics.revenue / analytics.orders : 0;
  const prevAov = analytics.prevOrders > 0 ? analytics.prevRevenue / analytics.prevOrders : 0;

  const fmtMoney = (v: number) =>
    `${cur}${v.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

  const modules = vendor.entitlements.sidebarModules;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const displayName = user?.name || vendor.settings.restaurantName;

  const quickActions = [
    modules.pos_billing && { to: '/vendor/pos', label: 'POS Billing', desc: 'New bill or table order', icon: CreditCard },
    modules.live_orders && { to: '/vendor/orders', label: 'Live Orders', desc: `${activeOrders.length} in kitchen queue`, icon: ChefHat },
    modules.analytics && { to: '/vendor/analytics', label: 'Analytics', desc: 'Deep sales reports', icon: Receipt },
  ].filter(Boolean) as { to: string; label: string; desc: string; icon: typeof CreditCard }[];

  return (
    <VendorLayout moduleKey="overview" title="Dashboard">
      <div className="space-y-6">
        {/* Row 1 — Header */}
        <motion.div
          initial={reduceMotion ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
          className="flex flex-col gap-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-500">
                {new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-950 tracking-tight mt-0.5">
                {greeting}, {displayName}
              </h1>
              <p className="text-sm text-slate-500 mt-1">
                Here&apos;s what&apos;s happening at {vendor.settings.restaurantName} today.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {PERIODS.map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => setPeriod(p.key)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      period === p.key ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => void reload()}
                title="Refresh dashboard"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">Refresh</span>
              </button>
            </div>
          </div>

          {quickActions.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {quickActions.map((a, i) => (
                <motion.div
                  key={a.to}
                  initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.22, delay: 0.05 + i * 0.04, ease: [0.16, 1, 0.3, 1] }}
                >
                  <Link
                    to={a.to}
                    className="group flex items-center gap-3 p-3.5 rounded-xl border border-slate-200/90 bg-white hover:border-slate-300 hover:shadow-sm transition-all"
                  >
                    <span
                      className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                      style={{ backgroundColor: `${primary}14`, color: primary }}
                    >
                      <a.icon className="w-4 h-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-slate-900">{a.label}</span>
                      <span className="block text-xs text-slate-500 truncate">{a.desc}</span>
                    </span>
                    <ArrowUpRight className="w-4 h-4 text-slate-300 group-hover:text-slate-500 transition-colors shrink-0" />
                  </Link>
                </motion.div>
              ))}
            </div>
          )}
        </motion.div>

        {/* Row 2 — KPI cards */}
        <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-4">
          <StatCard
            index={0}
            icon={<Banknote className="w-4 h-4" />}
            label="Total Revenue"
            value={fmtMoney(analytics.revenue)}
            delta={pctDelta(analytics.revenue, analytics.prevRevenue)}
            deltaLabel="vs prev"
            spark={sparkRevenue}
            sparkColor={primary}
            iconClassName="bg-emerald-50 text-emerald-600"
          />
          <StatCard
            index={1}
            icon={<ShoppingBag className="w-4 h-4" />}
            label="Total Orders"
            value={analytics.orders.toLocaleString('en-IN')}
            delta={pctDelta(analytics.orders, analytics.prevOrders)}
            deltaLabel="vs prev"
            spark={sparkOrders}
            sparkColor={primary}
            iconClassName="bg-sky-50 text-sky-600"
          />
          <StatCard
            index={2}
            icon={<Receipt className="w-4 h-4" />}
            label="Avg Order Value"
            value={`${cur}${avgOrderValue.toFixed(0)}`}
            delta={pctDelta(avgOrderValue, prevAov)}
            deltaLabel="vs prev"
            iconClassName="bg-violet-50 text-violet-600"
          />
          <StatCard
            index={3}
            icon={<ChefHat className="w-4 h-4" />}
            label="Pending Orders"
            value={activeOrders.length}
            sub={`${orders.filter((o) => o.status === 'placed').length} awaiting kitchen · ${pendingPayments} unpaid`}
            iconClassName="bg-amber-50 text-amber-600"
          />
          <StatCard
            index={4}
            icon={<Armchair className="w-4 h-4" />}
            label="Tables Occupied"
            value={`${occupiedTables}/${tables.length}`}
            sub={`${tables.length - occupiedTables} tables vacant`}
            iconClassName="bg-orange-50 text-orange-600"
          />
          <StatCard
            index={5}
            icon={<Users className="w-4 h-4" />}
            label="CRM Guests"
            value={customers.length.toLocaleString('en-IN')}
            sub={`${vipCount} VIP regulars`}
            iconClassName="bg-rose-50 text-rose-600"
          />
        </div>

        {/* Row 3 — Revenue analytics + Order type distribution */}
        <div className="grid lg:grid-cols-12 gap-4 sm:gap-6">
          <div className="lg:col-span-8">
            <RevenueTrendChart
              title="Revenue & Order Trends"
              subtitle={
                period === 'all'
                  ? 'All-time activity across QR self-orders & POS'
                  : `Last ${period === '7d' ? '7 days' : '30 days'} · dashed line = previous period`
              }
              data={analytics.points}
              compareData={analytics.comparePoints}
              compareLabel="Previous period"
              currencySymbol={cur}
              accentColor={primary}
            />
          </div>
          <div className="lg:col-span-4 bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-6 flex flex-col">
            <div className="mb-4">
              <h2 className="font-display text-base font-bold text-slate-950">Order Type Mix</h2>
              <p className="text-xs text-slate-500 mt-0.5">All non-cancelled orders</p>
            </div>
            <DonutChart
              segments={orderTypeSegments}
              centerValue={validOrders.length.toLocaleString('en-IN')}
              centerLabel="orders"
              formatValue={(v) => v.toLocaleString('en-IN')}
            />
            <div className="mt-5 pt-4 border-t border-slate-100">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 mb-2">
                Order status
              </p>
              <div className="flex h-2 rounded-full overflow-hidden bg-slate-100">
                {statusMix.completed > 0 && (
                  <div
                    className="bg-emerald-500"
                    style={{ width: `${(statusMix.completed / Math.max(1, statusMix.total)) * 100}%` }}
                    title={`Completed: ${statusMix.completed}`}
                  />
                )}
                {statusMix.active > 0 && (
                  <div
                    className="bg-sky-500"
                    style={{ width: `${(statusMix.active / Math.max(1, statusMix.total)) * 100}%` }}
                    title={`In progress: ${statusMix.active}`}
                  />
                )}
                {statusMix.cancelled > 0 && (
                  <div
                    className="bg-red-400"
                    style={{ width: `${(statusMix.cancelled / Math.max(1, statusMix.total)) * 100}%` }}
                    title={`Cancelled: ${statusMix.cancelled}`}
                  />
                )}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" /> {statusMix.completed} completed
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-sky-500" /> {statusMix.active} in progress
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-red-400" /> {statusMix.cancelled} cancelled
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Row 4 — Top categories + Top products */}
        <div className="grid lg:grid-cols-12 gap-4 sm:gap-6">
          <div className="lg:col-span-5">
            <HorizontalDistributionChart
              title="Top Categories"
              subtitle="Revenue contribution by menu category"
              items={categoryStats.categoryItems}
              currencySymbol={cur}
              accentColor={secondary}
            />
          </div>
          <div className="lg:col-span-7 bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="font-display text-base font-bold text-slate-950">Top Selling Products</h2>
                <p className="text-xs text-slate-500 mt-0.5">Ranked by revenue across all orders</p>
              </div>
              {modules.menu && (
                <Link
                  to="/vendor/menu"
                  className="text-xs font-medium text-slate-600 hover:text-slate-950 inline-flex items-center gap-1 shrink-0"
                >
                  Manage Menu
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              )}
            </div>
            {categoryStats.topProducts.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">No product sales recorded yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {categoryStats.topProducts.map((p, i) => (
                  <motion.li
                    key={p.name + i}
                    initial={reduceMotion ? false : { opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.25, delay: i * 0.04, ease: [0.16, 1, 0.3, 1] }}
                    className="py-3 flex items-center gap-3"
                  >
                    <span className="w-6 text-center font-mono text-xs font-bold text-slate-400 tabular-nums shrink-0">
                      {i + 1}
                    </span>
                    {p.imageUrl ? (
                      <img
                        src={p.imageUrl}
                        alt={p.name}
                        className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0"
                        loading="lazy"
                      />
                    ) : (
                      <span className="w-10 h-10 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-xs font-bold text-slate-500 shrink-0">
                        {p.name.slice(0, 1).toUpperCase()}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-900 truncate">{p.name}</p>
                      <p className="text-[11px] text-slate-500">
                        {p.category} · {p.qty} sold
                      </p>
                    </div>
                    <span className="font-mono text-sm font-bold text-slate-950 tabular-nums shrink-0">
                      {fmtMoney(p.revenue)}
                    </span>
                  </motion.li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* Row 5 — Recent orders */}
        <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-slate-950">Recent Orders</h2>
              <p className="text-xs text-slate-500 mt-0.5">Latest orders across QR and POS channels</p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  placeholder="Search order # or customer"
                  className="pl-8 pr-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:bg-white w-52"
                />
              </div>
              <select
                value={orderStatusFilter}
                onChange={(e) => setOrderStatusFilter(e.target.value as typeof orderStatusFilter)}
                aria-label="Filter orders by status"
                className="px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700"
              >
                {STATUS_FILTERS.map((f) => (
                  <option key={f.key} value={f.key}>
                    {f.label}
                  </option>
                ))}
              </select>
              {modules.live_orders && (
                <Link
                  to="/vendor/orders"
                  className="text-xs font-semibold text-slate-700 hover:text-slate-950 inline-flex items-center gap-1 px-2 py-2"
                >
                  View all
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              )}
            </div>
          </div>

          {/* Desktop table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm min-w-[720px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] uppercase tracking-wide text-slate-500">
                  <th className="py-2.5 px-5 font-semibold">Order</th>
                  <th className="py-2.5 px-4 font-semibold">Customer</th>
                  <th className="py-2.5 px-4 font-semibold">Type</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Items</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Total</th>
                  <th className="py-2.5 px-4 font-semibold">Payment</th>
                  <th className="py-2.5 px-4 font-semibold">Status</th>
                  <th className="py-2.5 px-5 font-semibold text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredOrders.map((o) => (
                  <tr key={o.id} className="hover:bg-slate-50/60 transition-colors">
                    <td className="py-3 px-5">
                      <p className="font-mono text-xs font-bold text-slate-950">{o.orderNumber}</p>
                      <p className="text-[11px] text-slate-400">
                        {o.source === 'qr' ? 'QR / Online' : 'POS'}
                      </p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900">{o.customerName}</p>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                      {orderTypeLabel(orderTypeOf(o))}
                      {orderTypeOf(o) === 'dine_in' && o.tableNumber ? ` · T${o.tableNumber}` : ''}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs text-slate-600 tabular-nums">
                      {o.items.reduce((s, i) => s + i.qty, 0)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-sm font-bold text-slate-950 tabular-nums">
                      {cur}
                      {o.total.toFixed(2)}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold border capitalize ${paymentBadgeClass(o.paymentStatus)}`}
                      >
                        {o.paymentStatus === 'paid' ? 'Paid' : 'Unpaid'}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold border ${statusBadgeClass(o.status)}`}
                      >
                        {statusLabel(o)}
                      </span>
                    </td>
                    <td className="py-3 px-5 text-right text-xs text-slate-500 font-mono whitespace-nowrap">
                      {new Date(o.createdAt).toLocaleString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                  </tr>
                ))}
                {filteredOrders.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-sm text-slate-500">
                      {orders.length === 0
                        ? 'No orders yet — they will appear here as customers order.'
                        : 'No orders match the current filters.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile list */}
          <div className="md:hidden divide-y divide-slate-100">
            {filteredOrders.map((o) => (
              <div key={o.id} className="px-4 py-3.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-mono text-xs font-bold text-slate-950">{o.orderNumber}</p>
                    <p className="text-xs text-slate-600 truncate">
                      {o.customerName} · {orderTypeLabel(orderTypeOf(o))}
                      {orderTypeOf(o) === 'dine_in' && o.tableNumber ? ` · T${o.tableNumber}` : ''}
                    </p>
                  </div>
                  <p className="font-mono text-sm font-bold text-slate-950 tabular-nums shrink-0">
                    {cur}
                    {o.total.toFixed(2)}
                  </p>
                </div>
                <div className="flex items-center justify-between gap-2 mt-2">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold border ${statusBadgeClass(o.status)}`}
                    >
                      {statusLabel(o)}
                    </span>
                    <span
                      className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold border capitalize ${paymentBadgeClass(o.paymentStatus)}`}
                    >
                      {o.paymentStatus}
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-400 font-mono">
                    {new Date(o.createdAt).toLocaleTimeString('en-IN', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
              </div>
            ))}
            {filteredOrders.length === 0 && (
              <div className="py-10 text-center text-sm text-slate-500">
                {orders.length === 0
                  ? 'No orders yet — they will appear here as customers order.'
                  : 'No orders match the current filters.'}
              </div>
            )}
          </div>
        </div>

        {/* Channel Entitlement Banner */}
        <div className="p-4 rounded-2xl border border-slate-200/90 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="text-sm">
            <span className="font-semibold text-slate-900">Notification Channels: </span>
            <span className="text-slate-600">
              WhatsApp{' '}
              {!vendor.entitlements.whatsappAlerts ? (
                <span className="text-amber-700 font-medium">
                  Disabled by Admin (Contact Admin to Activate)
                </span>
              ) : vendor.settings.vendorWhatsappEnabled ? (
                <span className="text-emerald-700 font-medium">Active</span>
              ) : (
                <span className="text-slate-500">Paused by Restaurant</span>
              )}
              {' · '}
              Email{' '}
              {!vendor.entitlements.emailAlerts ? (
                <span className="text-amber-700 font-medium">
                  Disabled by Admin (Contact Admin to Activate)
                </span>
              ) : vendor.settings.vendorEmailEnabled ? (
                <span className="text-emerald-700 font-medium">Active</span>
              ) : (
                <span className="text-slate-500">Paused by Restaurant</span>
              )}
            </span>
          </div>
          {modules.settings && (
            <Link
              to="/vendor/settings"
              className="text-xs font-semibold text-slate-900 hover:underline whitespace-nowrap shrink-0"
            >
              Manage Brand &amp; Channels
            </Link>
          )}
        </div>
      </div>
    </VendorLayout>
  );
}
