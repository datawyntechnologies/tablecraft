import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  Building2,
  Receipt,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Users,
  Wallet,
} from 'lucide-react';
import AdminLayout from './AdminLayout';
import { useAuth } from '../context/AuthContext';
import { useWebSocket } from '../hooks/useWebSocket';
import { BrandMark } from '../components/BrandMark';
import {
  HorizontalDistributionChart,
  RevenueOrdersChart,
  StatCard,
  type ChartPoint,
} from '../components/AnalyticsCharts';
import type { Vendor } from '../shared/types';

const EASE = [0.16, 1, 0.3, 1] as const;

function SectionCard({ index, children }: { index: number; children: React.ReactNode }) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.26, ease: EASE, delay: reduceMotion ? 0 : index * 0.06 }}
    >
      {children}
    </motion.div>
  );
}

interface OverviewAnalytics {
  totalVendors: number;
  activeVendors: number;
  suspendedVendors: number;
  totalOrders: number;
  totalGmv: number;
  totalCustomers: number;
  revenueByVendor: {
    vendorId: string;
    name: string;
    slug: string;
    orders: number;
    revenue: number;
    customers: number;
  }[];
  hourlySeries: ChartPoint[];
}

/** Compare the last quarter of the series vs the first quarter for a trend signal. */
function quarterDelta(series: number[]): number | null {
  if (series.length < 4) return null;
  const q = Math.max(1, Math.floor(series.length / 4));
  const recent = series.slice(-q).reduce((a, b) => a + b, 0);
  const earlier = series.slice(0, q).reduce((a, b) => a + b, 0);
  if (earlier <= 0) return recent > 0 ? 100 : null;
  return ((recent - earlier) / earlier) * 100;
}

export default function AdminOverviewPage() {
  const { apiFetch, token } = useAuth();
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [analytics, setAnalytics] = useState<OverviewAnalytics | null>(null);
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    try {
      const data = await apiFetch<{ vendors: Vendor[]; analytics: OverviewAnalytics }>(
        '/api/admin/overview'
      );
      setVendors(data.vendors);
      setAnalytics(data.analytics);
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useWebSocket(['admin'], (evt) => {
    if (evt.type === 'vendor:created' || evt.type === 'vendor:updated' || evt.type === 'order:created') {
      void loadData();
    }
  }, () => token);

  const series = analytics?.hourlySeries || [];
  const revenueSpark = useMemo(() => series.map((p) => p.revenue), [series]);
  const orderSpark = useMemo(() => series.map((p) => p.orders), [series]);
  const revenueDelta = useMemo(() => quarterDelta(revenueSpark), [revenueSpark]);
  const orderDelta = useMemo(() => quarterDelta(orderSpark), [orderSpark]);

  return (
    <AdminLayout title="Dashboard Overview">
      <div className="space-y-6">
        {/* Top KPI Grid */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            index={0}
            icon={<Building2 className="w-4 h-4" />}
            label="Total Restaurants"
            value={analytics?.totalVendors ?? '—'}
            sub={`${analytics?.activeVendors ?? 0} active · ${analytics?.suspendedVendors ?? 0} suspended`}
            iconClassName="bg-sky-50 text-sky-600"
          />
          <StatCard
            index={1}
            icon={<ShoppingBag className="w-4 h-4" />}
            label="Platform Orders"
            value={analytics ? analytics.totalOrders.toLocaleString('en-IN') : '—'}
            delta={orderDelta}
            deltaLabel="recent trend"
            spark={orderSpark}
            sparkColor="#0F172A"
            iconClassName="bg-violet-50 text-violet-600"
          />
          <StatCard
            index={2}
            icon={<Wallet className="w-4 h-4" />}
            label="Gross Platform GMV"
            value={`₹${(analytics?.totalGmv ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`}
            delta={revenueDelta}
            deltaLabel="recent trend"
            spark={revenueSpark}
            sparkColor="#0F172A"
            iconClassName="bg-emerald-50 text-emerald-600"
          />
          <StatCard
            index={3}
            icon={<Users className="w-4 h-4" />}
            label="Total CRM Guests"
            value={analytics?.totalCustomers ?? '—'}
            sub="Isolated per restaurant"
            iconClassName="bg-rose-50 text-rose-600"
          />
        </div>

        {/* Graph Charts Row */}
        <SectionCard index={4}>
          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7">
              <RevenueOrdersChart
                title="Platform Order & GMV Velocity (24h)"
                subtitle="Hover points to inspect 3-hour transaction volume across all restaurants"
                data={analytics?.hourlySeries || []}
                currencySymbol="₹"
                accentColor="#0F172A"
              />
            </div>

            <div className="lg:col-span-5">
              <HorizontalDistributionChart
                title="Revenue by Restaurant Tenant"
                currencySymbol="₹"
                accentColor="#0D9488"
                items={(analytics?.revenueByVendor || []).map((r) => ({
                  label: r.name,
                  value: r.revenue,
                  sublabel: `${r.orders} orders · ${r.customers} CRM guests`,
                }))}
              />
            </div>
          </div>
        </SectionCard>

        {/* Quick Actions & Restaurant Snapshot */}
        <SectionCard index={5}>
          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 bg-white border border-slate-200/90 rounded-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <div>
                  <h2 className="font-display text-base font-bold text-slate-950">
                    Registered Tenants Snapshot
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {analytics?.totalVendors ?? 0} restaurants on the platform
                  </p>
                </div>
                <Link
                  to="/admin/vendors"
                  className="text-xs font-semibold text-slate-700 hover:text-slate-950 inline-flex items-center gap-1"
                >
                  Manage All Vendors
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
              <div className="divide-y divide-slate-100">
                {loading ? (
                  <div className="p-8 text-center text-sm text-slate-500">Loading...</div>
                ) : vendors.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">
                    No restaurant vendors registered yet.
                  </div>
                ) : (
                  vendors.slice(0, 5).map((v) => (
                    <div key={v.id} className="px-5 py-3.5 flex items-center justify-between gap-4">
                      <div className="flex items-center gap-3 min-w-0">
                        <BrandMark
                          name={v.settings.restaurantName}
                          logoUrl={v.settings.logoUrl}
                          primaryColor={v.settings.primaryColor}
                          secondaryColor={v.settings.secondaryColor}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-950 truncate">
                            {v.settings.restaurantName}
                          </p>
                          <p className="text-xs text-slate-500 truncate">
                            /r/{v.slug} · WhatsApp {v.entitlements.whatsappAlerts ? 'ON' : 'OFF'} · Email{' '}
                            {v.entitlements.emailAlerts ? 'ON' : 'OFF'}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1.5 text-xs font-semibold shrink-0 px-2 py-1 rounded-full border ${
                          v.status === 'active'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-red-50 text-red-700 border-red-200'
                        }`}
                      >
                        {v.status === 'active' ? 'Active' : 'Suspended'}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="lg:col-span-4 space-y-3">
              <Link
                to="/admin/vendors"
                className="group flex items-start gap-3 p-5 rounded-2xl border border-slate-200/90 bg-white hover:border-slate-300 hover:shadow-sm transition-all"
              >
                <span className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                  <Building2 className="w-4 h-4" />
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-1 text-base font-semibold text-slate-950">
                    Vendors &amp; Table QRs
                    <ArrowRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-slate-500 group-hover:translate-x-0.5 transition-all" />
                  </span>
                  <span className="block text-xs text-slate-600 mt-1">
                    Provision new restaurants, edit credentials, and download table QR codes.
                  </span>
                </span>
              </Link>
              <Link
                to="/admin/roles-permissions"
                className="group flex items-start gap-3 p-5 rounded-2xl border border-slate-200/90 bg-white hover:border-slate-300 hover:shadow-sm transition-all"
              >
                <span className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-4 h-4" />
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-1 text-base font-semibold text-slate-950">
                    Roles &amp; Feature Toggles
                    <ArrowRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-slate-500 group-hover:translate-x-0.5 transition-all" />
                  </span>
                  <span className="block text-xs text-slate-600 mt-1">
                    Control 9 sidebar pages and WhatsApp/Email alert entitlements per restaurant.
                  </span>
                </span>
              </Link>
              <Link
                to="/admin/settings"
                className="group flex items-start gap-3 p-5 rounded-2xl border border-slate-200/90 bg-white hover:border-slate-300 hover:shadow-sm transition-all"
              >
                <span className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                  <Settings className="w-4 h-4" />
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-1 text-base font-semibold text-slate-950">
                    Platform Brand Settings
                    <ArrowRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-slate-500 group-hover:translate-x-0.5 transition-all" />
                  </span>
                  <span className="block text-xs text-slate-600 mt-1">
                    Update company logo, name, location, contact info, and social media links.
                  </span>
                </span>
              </Link>
            </div>
          </div>
        </SectionCard>
      </div>
    </AdminLayout>
  );
}
