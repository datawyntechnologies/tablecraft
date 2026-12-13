import { useCallback, useEffect, useState } from 'react';
import { Bell, Mail, MessageSquare, Phone, ShieldCheck } from 'lucide-react';
import AdminLayout from './AdminLayout';
import { useAuth } from '../context/AuthContext';
import { BrandMark } from '../components/BrandMark';
import { SIDEBAR_MODULES, type SidebarModuleKey, type Vendor } from '../shared/types';

export default function AdminRolesPage() {
  const { apiFetch } = useAuth();
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');

  const loadVendors = useCallback(async () => {
    try {
      const data = await apiFetch<{ vendors: Vendor[] }>('/api/admin/vendors');
      setVendors(data.vendors);
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    loadVendors();
  }, [loadVendors]);

  const toggleModule = async (vendor: Vendor, modKey: SidebarModuleKey) => {
    const nextVal = !vendor.entitlements.sidebarModules[modKey];
    setSavingKey(`${vendor.id}-${modKey}`);
    setFeedback('');
    try {
      const data = await apiFetch<{ vendor: Vendor }>(`/api/admin/vendors/${vendor.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          entitlements: {
            sidebarModules: { [modKey]: nextVal },
          },
        }),
      });
      setVendors((prev) => prev.map((v) => (v.id === vendor.id ? data.vendor : v)));
      setFeedback(
        `${vendor.settings.restaurantName}: "${SIDEBAR_MODULES.find((m) => m.key === modKey)?.label}" set to ${nextVal ? 'Enabled' : 'Disabled'}.`
      );
    } finally {
      setSavingKey(null);
    }
  };

  const toggleChannel = async (
    vendor: Vendor,
    channel: 'whatsappAlerts' | 'emailAlerts' | 'collectPhone' | 'collectEmail'
  ) => {
    const nextVal = channel.startsWith('collect')
      ? !(vendor.entitlements[channel] ?? true)
      : !vendor.entitlements[channel];
    setSavingKey(`${vendor.id}-${channel}`);
    setFeedback('');
    try {
      const data = await apiFetch<{ vendor: Vendor }>(`/api/admin/vendors/${vendor.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          entitlements: {
            [channel]: nextVal,
          },
        }),
      });
      setVendors((prev) => prev.map((v) => (v.id === vendor.id ? data.vendor : v)));
      const labels: Record<string, string> = {
        whatsappAlerts: 'WhatsApp alerts',
        emailAlerts: 'Email alerts',
        collectPhone: 'Phone collection',
        collectEmail: 'Email collection',
      };
      setFeedback(
        `${vendor.settings.restaurantName}: ${labels[channel]} turned ${nextVal ? 'ON' : 'OFF'}.`
      );
    } finally {
      setSavingKey(null);
    }
  };

  return (
    <AdminLayout title="Roles & Permissions">
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-950 flex items-center gap-2.5">
              <ShieldCheck className="w-6 h-6 text-slate-900" />
              Roles, Sidebar Access &amp; Notification Entitlements
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Changes propagate immediately to logged-in vendor sessions, API route guards, and customer checkout pages.
            </p>
          </div>
          {feedback && (
            <div className="px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium">
              {feedback}
            </div>
          )}
        </div>

        {loading ? (
          <div className="space-y-4">
            {[1, 2].map((n) => (
              <div key={n} className="h-64 rounded-xl bg-white border border-slate-200 animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="space-y-6">
            {vendors.map((v) => (
              <section
                key={v.id}
                className="bg-white border border-slate-200 rounded-xl overflow-hidden"
              >
                {/* Vendor Header + Master Notification Toggles */}
                <div className="p-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-slate-50/70">
                  <div className="flex items-center gap-3">
                    <BrandMark
                      name={v.settings.restaurantName}
                      logoUrl={v.settings.logoUrl}
                      primaryColor={v.settings.primaryColor}
                      secondaryColor={v.settings.secondaryColor}
                      size="md"
                    />
                    <div>
                      <h2 className="font-display text-lg font-bold text-slate-950">
                        {v.settings.restaurantName}
                      </h2>
                      <p className="text-xs text-slate-500 font-mono">
                        /r/{v.slug} · {v.loginEmail}
                      </p>
                    </div>
                  </div>

                  {/* Master WhatsApp & Email Toggles */}
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      disabled={savingKey === `${v.id}-whatsappAlerts`}
                      onClick={() => toggleChannel(v, 'whatsappAlerts')}
                      className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                        v.entitlements.whatsappAlerts
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : 'bg-slate-100 border-slate-300 text-slate-600'
                      }`}
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      WhatsApp Alerts: {v.entitlements.whatsappAlerts ? 'ON' : 'OFF'}
                    </button>

                    <button
                      type="button"
                      disabled={savingKey === `${v.id}-emailAlerts`}
                      onClick={() => toggleChannel(v, 'emailAlerts')}
                      className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                        v.entitlements.emailAlerts
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : 'bg-slate-100 border-slate-300 text-slate-600'
                      }`}
                    >
                      <Mail className="w-3.5 h-3.5" />
                      Email Alerts: {v.entitlements.emailAlerts ? 'ON' : 'OFF'}
                    </button>

                    <button
                      type="button"
                      disabled={savingKey === `${v.id}-collectPhone`}
                      onClick={() => toggleChannel(v, 'collectPhone')}
                      className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                        (v.entitlements.collectPhone ?? true) || v.entitlements.whatsappAlerts
                          ? 'bg-sky-50 border-sky-200 text-sky-800'
                          : 'bg-slate-100 border-slate-300 text-slate-600'
                      }`}
                    >
                      <Phone className="w-3.5 h-3.5" />
                      Collect Phone: {(v.entitlements.collectPhone ?? true) || v.entitlements.whatsappAlerts ? 'ON' : 'OFF'}
                    </button>

                    <button
                      type="button"
                      disabled={savingKey === `${v.id}-collectEmail`}
                      onClick={() => toggleChannel(v, 'collectEmail')}
                      className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                        (v.entitlements.collectEmail ?? true) || v.entitlements.emailAlerts
                          ? 'bg-sky-50 border-sky-200 text-sky-800'
                          : 'bg-slate-100 border-slate-300 text-slate-600'
                      }`}
                    >
                      <Mail className="w-3.5 h-3.5" />
                      Collect Email: {(v.entitlements.collectEmail ?? true) || v.entitlements.emailAlerts ? 'ON' : 'OFF'}
                    </button>
                  </div>
                </div>

                {/* 9 Sidebar Modules Grid */}
                <div className="p-5">
                  <div className="flex items-center gap-2 text-xs font-medium text-slate-500 mb-3">
                    <Bell className="w-3.5 h-3.5" />
                    <span>Vendor Sidebar Pages &amp; Route Access</span>
                  </div>
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {SIDEBAR_MODULES.map((mod) => {
                      const enabled = v.entitlements.sidebarModules[mod.key] ?? (mod.key === 'offers');
                      const busy = savingKey === `${v.id}-${mod.key}`;
                      return (
                        <button
                          key={mod.key}
                          type="button"
                          disabled={busy}
                          onClick={() => toggleModule(v, mod.key)}
                          className={`text-left p-3.5 rounded-xl border transition-colors flex items-start justify-between gap-3 cursor-pointer ${
                            enabled
                              ? 'border-slate-300 bg-white hover:border-slate-400'
                              : 'border-slate-200 bg-slate-50 opacity-75 hover:opacity-100'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 truncate">{mod.label}</p>
                            <p className="text-xs text-slate-500 mt-0.5 line-clamp-1">{mod.description}</p>
                          </div>
                          <span
                            className={`shrink-0 px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold ${
                              enabled
                                ? 'bg-slate-900 text-white'
                                : 'bg-slate-200 text-slate-600'
                            }`}
                          >
                            {enabled ? 'ON' : 'OFF'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </AdminLayout>
  );
}
