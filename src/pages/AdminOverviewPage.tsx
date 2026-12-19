import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowRight, Building2, Settings, ShieldCheck } from 'lucide-react';
import AdminLayout from './AdminLayout';
import { useAuth } from '../context/AuthContext';
import { useWebSocket } from '../hooks/useWebSocket';
import { BrandMark } from '../components/BrandMark';
import {
  HorizontalDistributionChart,
  RevenueOrdersChart,
  type ChartPoint,
} from '../components/AnalyticsCharts';
import type { Vendor } from '../shared/types';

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

  return (
    <AdminLayout title="Dashboard Overview">
      <div className="space-y-6">
        {/* Top KPI Grid */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <KpiCard index={0}>
            <p className="text-xs font-medium text-slate-500">Total Restaurants</p>
            <p className="font-mono text-2xl sm:text-3xl font-bold text-slate-950 mt-1 tabular-nums">
              {analytics?.totalVendors ?? '—'}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {analytics?.activeVendors ?? 0} Active · {analytics?.suspendedVendors ?? 0} Suspended
            </p>
          </KpiCard>
          <KpiCard index={1}>
            <p className="text-xs font-medium text-slate-500">Platform Orders</p>
            <p className="font-mono text-2xl sm:text-3xl font-bold text-slate-950 mt-1 tabular-nums">
              {analytics?.totalOrders ?? '—'}
            </p>
            <p className="text-xs text-slate-500 mt-1">QR &amp; POS combined</p>
          </KpiCard>
          <KpiCard index={2}>
            <p className="text-xs font-medium text-slate-500">Gross Platform GMV</p>
            <p className="font-mono text-2xl sm:text-3xl font-bold text-slate-950 mt-1 tabular-nums">
              ₹{(analytics?.totalGmv ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
            </p>
            <p className="text-xs text-slate-500 mt-1">Across all active tenants</p>
          </KpiCard>
          <KpiCard index={3}>
            <p className="text-xs font-medium text-slate-500">Total CRM Guests</p>
            <p className="font-mono text-2xl sm:text-3xl font-bold text-slate-950 mt-1 tabular-nums">
              {analytics?.totalCustomers ?? '—'}
            </p>
            <p className="text-xs text-slate-500 mt-1">Isolated per restaurant</p>
          </KpiCard>
        </div>

        {/* Graph Charts Row */}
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

        {/* Quick Actions & Restaurant Snapshot */}
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 bg-white border border-slate-200/90 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-slate-950">
                Registered Tenants Snapshot
              </h2>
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
                      className={`text-xs font-semibold shrink-0 ${
                        v.status === 'active' ? 'text-emerald-700' : 'text-red-700'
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
              className="block p-5 rounded-2xl border border-slate-200/90 bg-white hover:border-slate-300 transition-colors"
            >
              <Building2 className="w-5 h-5 text-slate-900 mb-2" />
              <h3 className="font-display text-base font-semibold text-slate-950">
                Vendors &amp; Table QRs
              </h3>
              <p className="text-xs text-slate-600 mt-1">
                Provision new restaurants, edit credentials, and download table QR codes.
              </p>
            </Link>
            <Link
              to="/admin/roles-permissions"
              className="block p-5 rounded-2xl border border-slate-200/90 bg-white hover:border-slate-300 transition-colors"
            >
              <ShieldCheck className="w-5 h-5 text-slate-900 mb-2" />
              <h3 className="font-display text-base font-semibold text-slate-950">
                Roles &amp; Feature Toggles
              </h3>
              <p className="text-xs text-slate-600 mt-1">
                Control 9 sidebar pages and WhatsApp/Email alert entitlements per restaurant.
              </p>
            </Link>
            <Link
              to="/admin/settings"
              className="block p-5 rounded-2xl border border-slate-200/90 bg-white hover:border-slate-300 transition-colors"
            >
              <Settings className="w-5 h-5 text-slate-900 mb-2" />
              <h3 className="font-display text-base font-semibold text-slate-950">
                Platform Brand Settings
              </h3>
              <p className="text-xs text-slate-600 mt-1">
                Update company logo, name, location, contact info, and social media links.
              </p>
            </Link>
          </div>
        </div>
      </div>
    </AdminLayout>
  );
}
