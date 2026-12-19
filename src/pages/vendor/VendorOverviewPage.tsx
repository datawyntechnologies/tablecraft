import { useMemo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowRight, ChefHat, CreditCard, Store, Tag, Users, UtensilsCrossed } from 'lucide-react';
import VendorLayout from './VendorLayout';
import { useVendorWorkspace } from '../../context/VendorWorkspaceContext';
import {
  HorizontalDistributionChart,
  RevenueOrdersChart,
  type ChartPoint,
} from '../../components/AnalyticsCharts';

const EASE = [0.16, 1, 0.3, 1] as const;

function KpiCard({ index, children }: { index: number; children: ReactNode }) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, ease: EASE, delay: reduceMotion ? 0 : index * 0.05 }}
      className="p-5 rounded-2xl border border-slate-200/90 bg-white"
    >
      {children}
    </motion.div>
  );
}

export default function VendorOverviewPage() {
  const { vendor, orders, tables, customers, bills, menuItems } = useVendorWorkspace();

  const chartData = useMemo(() => {
    const valid = orders.filter((o) => o.status !== 'cancelled');
    const nowMs = Date.now();
    const bucketMs = 3 * 3600_000;
    const points: ChartPoint[] = [];

    for (let i = 7; i >= 0; i--) {
      const start = nowMs - (i + 1) * bucketMs;
      const end = nowMs - i * bucketMs;
      const label = new Date(end).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      let rev = 0;
      let count = 0;
      for (const o of valid) {
        const ts = Date.parse(o.createdAt);
        if (ts >= start && ts <= end) {
          rev += o.total;
          count += 1;
        }
      }
      points.push({ label, revenue: Number(rev.toFixed(2)), orders: count });
    }

    const catMap = new Map<string, number>();
    const menuCatById = new Map(menuItems.map((m) => [m.id, m.category]));
    for (const o of valid) {
      for (const item of o.items) {
        const cat = menuCatById.get(item.menuItemId) || 'Menu Items';
        catMap.set(cat, (catMap.get(cat) || 0) + item.lineTotal);
      }
    }

    const categoryItems = Array.from(catMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([label, value]) => ({ label, value }));

    return { points, categoryItems };
  }, [orders, menuItems]);

  if (!vendor) return null;

  const cur = vendor.settings.currencySymbol;
  const activeOrders = orders.filter((o) => o.status !== 'completed' && o.status !== 'cancelled');
  const occupiedTables = tables.filter((t) => t.status === 'occupied').length;
  const totalRevenue = orders
    .filter((o) => o.status !== 'cancelled')
    .reduce((sum, o) => sum + o.total, 0);

  const modules = vendor.entitlements.sidebarModules;

  const categoryCount = new Set(menuItems.map((m) => m.category.trim().toLowerCase())).size;
  const availableDishCount = menuItems.filter((m) => m.available).length;
  const pendingPayments = orders.filter(
    (o) => o.paymentStatus !== 'paid' && o.status !== 'cancelled'
  ).length;

  return (
    <VendorLayout moduleKey="overview" title="Dashboard Overview">
      <div className="space-y-6">
        {/* KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <KpiCard index={0}>
            <p className="text-xs font-medium text-slate-500">Total Revenue</p>
            <p className="font-mono text-2xl sm:text-3xl font-bold text-slate-950 mt-1 tabular-nums">
              {cur}
              {totalRevenue.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
            </p>
            <p className="text-xs text-slate-500 mt-1">{bills.length} settled bills</p>
          </KpiCard>
          <KpiCard index={1}>
            <p className="text-xs font-medium text-slate-500">Active KOT Queue</p>
            <p className="font-mono text-2xl sm:text-3xl font-bold text-slate-950 mt-1 tabular-nums">
              {activeOrders.length}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {orders.filter((o) => o.status === 'placed').length} awaiting kitchen accept
            </p>
          </KpiCard>
          <KpiCard index={2}>
            <p className="text-xs font-medium text-slate-500">Table Occupancy</p>
            <p className="font-mono text-2xl sm:text-3xl font-bold text-slate-950 mt-1 tabular-nums">
              {occupiedTables} / {tables.length}
            </p>
            <p className="text-xs text-slate-500 mt-1">Dining tables active</p>
          </KpiCard>
          <KpiCard index={3}>
            <p className="text-xs font-medium text-slate-500">CRM Guests</p>
            <p className="font-mono text-2xl sm:text-3xl font-bold text-slate-950 mt-1 tabular-nums">
              {customers.length}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {customers.filter((c) => c.tags.includes('VIP')).length} VIP regulars
            </p>
          </KpiCard>
        </div>

        {/* Catalog & Operations KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <KpiCard index={4}>
            <p className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
              <UtensilsCrossed className="w-3.5 h-3.5" /> Menu Items
            </p>
            <p className="font-mono text-2xl sm:text-3xl font-bold text-slate-950 mt-1 tabular-nums">
              {menuItems.length}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {availableDishCount} available · {menuItems.length - availableDishCount} sold out
            </p>
          </KpiCard>
          <KpiCard index={5}>
            <p className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
              <Tag className="w-3.5 h-3.5" /> Categories
            </p>
            <p className="font-mono text-2xl sm:text-3xl font-bold text-slate-950 mt-1 tabular-nums">
              {categoryCount}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {(vendor.settings.menuCategories || []).length} saved in settings
            </p>
          </KpiCard>
          <KpiCard index={6}>
            <p className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
              <Store className="w-3.5 h-3.5" /> Dining Tables
            </p>
            <p className="font-mono text-2xl sm:text-3xl font-bold text-slate-950 mt-1 tabular-nums">
              {tables.length}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {occupiedTables} occupied · {tables.length - occupiedTables} vacant
            </p>
          </KpiCard>
          <KpiCard index={7}>
            <p className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
              <CreditCard className="w-3.5 h-3.5" /> Pending Payments
            </p>
            <p className="font-mono text-2xl sm:text-3xl font-bold text-slate-950 mt-1 tabular-nums">
              {pendingPayments}
            </p>
            <p className="text-xs text-slate-500 mt-1">Unpaid orders awaiting settlement</p>
          </KpiCard>
        </div>

        {/* Interactive Graph Charts Row */}
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7">
            <RevenueOrdersChart
              title="Order & Revenue Velocity (24h)"
              subtitle="Live 3-hour rolling activity across QR self-orders & POS"
              data={chartData.points}
              currencySymbol={cur}
              accentColor={vendor.settings.primaryColor}
            />
          </div>
          <div className="lg:col-span-5">
            <HorizontalDistributionChart
              title="Top Menu Categories"
              items={chartData.categoryItems}
              currencySymbol={cur}
              accentColor={vendor.settings.secondaryColor}
            />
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

        {/* Quick Actions + Recent Orders */}
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 bg-white border border-slate-200/90 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-slate-950">Recent Orders</h2>
              {modules.live_orders && (
                <Link
                  to="/vendor/orders"
                  className="text-xs font-medium text-slate-700 hover:text-slate-950 inline-flex items-center gap-1"
                >
                  Open KOT Queue
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              )}
            </div>
            <div className="divide-y divide-slate-100">
              {orders.slice(0, 6).map((o) => (
                <div key={o.id} className="px-5 py-3.5 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      {o.orderNumber} · {o.customerName}
                    </p>
                    <p className="text-xs text-slate-500">
                      {o.tableNumber ? `Table ${o.tableNumber}` : 'Walk-in'} · {o.items.length} items ·{' '}
                      <span className="capitalize">{o.status}</span>
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-sm font-semibold text-slate-950 tabular-nums">
                      {cur}
                      {o.total.toFixed(2)}
                    </p>
                    <p className="text-[11px] text-slate-500 capitalize">{o.paymentStatus}</p>
                  </div>
                </div>
              ))}
              {orders.length === 0 && (
                <div className="p-8 text-center text-sm text-slate-500">No orders yet.</div>
              )}
            </div>
          </div>

          <div className="lg:col-span-4 space-y-3">
            {modules.live_orders && (
              <Link
                to="/vendor/orders"
                className="block p-5 rounded-2xl border border-slate-200/90 bg-white hover:border-slate-300 transition-colors"
              >
                <ChefHat className="w-5 h-5 text-slate-900 mb-2" />
                <h3 className="font-display text-base font-semibold text-slate-950">
                  Live Orders &amp; KOT
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  Accept incoming QR orders and update customer live trackers in real time.
                </p>
              </Link>
            )}
            {modules.pos_billing && (
              <Link
                to="/vendor/pos"
                className="block p-5 rounded-2xl border border-slate-200/90 bg-white hover:border-slate-300 transition-colors"
              >
                <CreditCard className="w-5 h-5 text-slate-900 mb-2" />
                <h3 className="font-display text-base font-semibold text-slate-950">
                  POS Billing &amp; Tables
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  Merge table orders, ring up walk-ins, and print GST receipts.
                </p>
              </Link>
            )}
            {modules.crm && (
              <Link
                to="/vendor/crm"
                className="block p-5 rounded-2xl border border-slate-200/90 bg-white hover:border-slate-300 transition-colors"
              >
                <Users className="w-5 h-5 text-slate-900 mb-2" />
                <h3 className="font-display text-base font-semibold text-slate-950">
                  CRM &amp; Guest Profiles
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  View repeat guests, favorite dishes, and trigger targeted offers.
                </p>
              </Link>
            )}
          </div>
        </div>
      </div>
    </VendorLayout>
  );
}
