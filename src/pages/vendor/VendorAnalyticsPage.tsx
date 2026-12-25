import { useEffect } from 'react';
import VendorLayout from './VendorLayout';
import { useVendorWorkspace } from '../../context/VendorWorkspaceContext';
import { useAuth } from '../../context/AuthContext';

export default function VendorAnalyticsPage() {
  const { vendor, orders, bills, menuItems, ensureModules } = useVendorWorkspace();
  const { apiFetch, user } = useAuth();

  // Lazy-load bills + menu for category/payment analytics (orders are core).
  useEffect(() => {
    void ensureModules('bills', 'menu');
  }, [ensureModules]);

  // Record meaningful feature usage (sales analytics & reports view) — fire and forget.
  useEffect(() => {
    if (user?.role !== 'vendor') return;
    void apiFetch('/api/vendor/usage/ping', { method: 'POST', body: JSON.stringify({ featureKey: 'sales_analytics', action: 'viewed' }) }).catch(() => undefined);
    void apiFetch('/api/vendor/usage/ping', { method: 'POST', body: JSON.stringify({ featureKey: 'reports', action: 'viewed' }) }).catch(() => undefined);
  }, [user?.role, apiFetch]);

  if (!vendor) return null;
  const cur = vendor.settings.currencySymbol;
  const validOrders = orders.filter((o) => o.status !== 'cancelled');
  const totalSales = validOrders.reduce((s, o) => s + o.total, 0);
  const avgTicket = validOrders.length > 0 ? totalSales / validOrders.length : 0;

  // Category Mix
  const categoryRevenue: Record<string, number> = {};
  const dishCounts: Record<string, { qty: number; revenue: number }> = {};

  for (const ord of validOrders) {
    for (const item of ord.items) {
      const menuMatch = menuItems.find((m) => m.id === item.menuItemId);
      const cat = menuMatch?.category || 'Other';
      categoryRevenue[cat] = (categoryRevenue[cat] || 0) + item.lineTotal;
      if (!dishCounts[item.name]) dishCounts[item.name] = { qty: 0, revenue: 0 };
      dishCounts[item.name].qty += item.qty;
      dishCounts[item.name].revenue += item.lineTotal;
    }
  }

  const categoriesSorted = Object.entries(categoryRevenue).sort((a, b) => b[1] - a[1]);
  const maxCatRev = categoriesSorted[0]?.[1] || 1;
  const topDishes = Object.entries(dishCounts)
    .sort((a, b) => b[1].revenue - a[1].revenue)
    .slice(0, 6);

  const sourceCounts = {
    qr: validOrders.filter((o) => o.source === 'qr').length,
    pos_table: validOrders.filter((o) => o.source === 'pos_table').length,
    pos_walkin: validOrders.filter((o) => o.source === 'pos_walkin').length,
  };

  const paymentCounts: Record<string, number> = {};
  for (const b of bills) {
    paymentCounts[b.paymentMode] = (paymentCounts[b.paymentMode] || 0) + b.total;
  }

  return (
    <VendorLayout moduleKey="analytics" title="Analytics & Reports">
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-5 rounded-xl border border-slate-200 bg-white">
            <p className="text-xs font-medium text-slate-500">Gross Revenue</p>
            <p className="font-mono text-2xl font-bold text-slate-950 mt-1 tabular-nums">
              {cur}
              {totalSales.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
            </p>
          </div>
          <div className="p-5 rounded-xl border border-slate-200 bg-white">
            <p className="text-xs font-medium text-slate-500">Average Order Value</p>
            <p className="font-mono text-2xl font-bold text-slate-950 mt-1 tabular-nums">
              {cur}
              {avgTicket.toFixed(0)}
            </p>
          </div>
          <div className="p-5 rounded-xl border border-slate-200 bg-white">
            <p className="text-xs font-medium text-slate-500">QR Self-Orders</p>
            <p className="font-mono text-2xl font-bold text-slate-950 mt-1 tabular-nums">
              {sourceCounts.qr}
            </p>
          </div>
          <div className="p-5 rounded-xl border border-slate-200 bg-white">
            <p className="text-xs font-medium text-slate-500">POS Orders</p>
            <p className="font-mono text-2xl font-bold text-slate-950 mt-1 tabular-nums">
              {sourceCounts.pos_table + sourceCounts.pos_walkin}
            </p>
          </div>
        </div>

        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="font-display text-base font-bold text-slate-950">Revenue by Category</h2>
            <div className="space-y-3">
              {categoriesSorted.map(([cat, rev]) => (
                <div key={cat} className="space-y-1">
                  <div className="flex justify-between text-xs font-medium">
                    <span className="text-slate-800">{cat}</span>
                    <span className="font-mono tabular-nums text-slate-950">
                      {cur}
                      {rev.toFixed(0)}
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.max(4, (rev / maxCatRev) * 100)}%`,
                        backgroundColor: vendor.settings.primaryColor,
                      }}
                    />
                  </div>
                </div>
              ))}
              {categoriesSorted.length === 0 && (
                <p className="text-sm text-slate-500">No sales data yet.</p>
              )}
            </div>

            <div className="pt-4 border-t border-slate-200 space-y-4">
              <div>
                <h3 className="font-display text-sm font-bold text-slate-900 mb-2">
                  Fulfillment Modes
                </h3>
                <div className="grid grid-cols-3 gap-3 text-xs">
                  {[
                    {
                      label: 'Dine-In',
                      count: validOrders.filter((o) => !o.orderType || o.orderType === 'dine_in').length,
                    },
                    {
                      label: 'Takeaway',
                      count: validOrders.filter((o) => o.orderType === 'takeaway').length,
                    },
                    {
                      label: 'Delivery',
                      count: validOrders.filter((o) => o.orderType === 'delivery').length,
                    },
                  ].map((mode) => (
                    <div key={mode.label} className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex justify-between">
                      <span className="font-semibold text-slate-700">{mode.label}</span>
                      <span className="font-mono font-bold text-slate-950 tabular-nums">{mode.count}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="font-display text-sm font-bold text-slate-900 mb-2">
                  Settled Payment Modes
                </h3>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  {Object.entries(paymentCounts).map(([mode, amt]) => (
                    <div key={mode} className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex justify-between">
                      <span className="uppercase font-semibold text-slate-700">{mode}</span>
                      <span className="font-mono font-bold text-slate-950 tabular-nums">
                        {cur}
                        {amt.toFixed(0)}
                      </span>
                    </div>
                  ))}
                  {Object.keys(paymentCounts).length === 0 && (
                    <p className="text-slate-500 col-span-2">No settled bills yet.</p>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h2 className="font-display text-base font-bold text-slate-950">Top Selling Dishes</h2>
            </div>
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
                  <th className="py-2.5 px-4">Dish</th>
                  <th className="py-2.5 px-4 text-right">Qty Sold</th>
                  <th className="py-2.5 px-4 text-right">Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {topDishes.map(([dishName, stat]) => (
                  <tr key={dishName}>
                    <td className="py-3 px-4 font-medium text-slate-900">{dishName}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{stat.qty}</td>
                    <td className="py-3 px-4 text-right font-mono font-bold tabular-nums">
                      {cur}
                      {stat.revenue.toFixed(0)}
                    </td>
                  </tr>
                ))}
                {topDishes.length === 0 && (
                  <tr>
                    <td colSpan={3} className="py-8 text-center text-slate-500">
                      No dish sales recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </VendorLayout>
  );
}
