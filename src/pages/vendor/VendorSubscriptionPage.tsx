import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  CalendarClock,
  CreditCard,
  Crown,
  Infinity as InfinityIcon,
  LogOut,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useVendorWorkspace } from '../../context/VendorWorkspaceContext';
import { BrandMark } from '../../components/BrandMark';
import type { PlanRecommendation, SaasNotification } from '../../shared/types';

const STATUS_STYLE: Record<string, { label: string; cls: string }> = {
  active: { label: 'Active', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  trial: { label: 'Free Trial', cls: 'bg-sky-50 text-sky-700 border-sky-200' },
  expired: { label: 'Expired', cls: 'bg-red-50 text-red-700 border-red-200' },
  suspended: { label: 'Suspended', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  cancelled: { label: 'Cancelled', cls: 'bg-stone-100 text-stone-600 border-stone-200' },
  none: { label: 'No Subscription', cls: 'bg-stone-100 text-stone-600 border-stone-200' },
};

const LIMIT_LABELS: Record<string, string> = {
  tables: 'Tables',
  staff_users: 'Staff Users',
  menu_items: 'Menu Items',
  branches: 'Branches',
  restaurants: 'Restaurants',
};

const LIMIT_USAGE_KEYS: Record<string, keyof NonNullable<ReturnType<typeof useVendorWorkspace>['subscription']>['usage']> = {
  tables: 'tables',
  staff_users: 'staff_users',
  menu_items: 'menu_items',
  branches: 'branches',
  restaurants: 'restaurants',
};

function fmtDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function VendorSubscriptionPage() {
  const { user, logout, vendor: authVendor, apiFetch } = useAuth();
  const { vendor, subscription, loading } = useVendorWorkspace();
  const navigate = useNavigate();
  const [saasNotifications, setSaasNotifications] = useState<SaasNotification[]>([]);
  const [recommendations, setRecommendations] = useState<PlanRecommendation[]>([]);

  useEffect(() => {
    if (user?.role !== 'vendor') return;
    apiFetch<{ notifications: SaasNotification[] }>('/api/vendor/saas-notifications')
      .then((d) => setSaasNotifications(d.notifications))
      .catch(() => setSaasNotifications([]));
    apiFetch<{ recommendations: PlanRecommendation[] }>('/api/vendor/upgrade-recommendations')
      .then((d) => setRecommendations(d.recommendations || []))
      .catch(() => setRecommendations([]));
  }, [user?.role, apiFetch]);

  const dismissRecommendation = async (id: string) => {
    setRecommendations((prev) => prev.filter((r) => r.id !== id));
    try {
      await apiFetch(`/api/vendor/upgrade-recommendations/${id}/dismiss`, { method: 'POST' });
    } catch {
      // Re-fetch on failure so the card doesn't silently diverge from the server.
      apiFetch<{ recommendations: PlanRecommendation[] }>('/api/vendor/upgrade-recommendations')
        .then((d) => setRecommendations(d.recommendations || []))
        .catch(() => undefined);
    }
  };

  if (!user || user.role !== 'vendor') {
    return <Navigate to="/vendor/login" replace />;
  }
  const v = vendor || authVendor;
  if (!v) {
    return (
      <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center">
        <div className="text-sm text-slate-500">Loading subscription…</div>
      </div>
    );
  }

  const sub = subscription;
  const statusKey = sub?.status || 'none';
  const status = STATUS_STYLE[statusKey] || STATUS_STYLE.none;
  const modeLabel =
    sub?.mode === 'grandfathered'
      ? 'Legacy Full Access'
      : sub?.mode === 'restricted'
        ? 'Restricted'
        : 'Subscription Plan';

  const endDate = sub?.isDemo
    ? sub.demoExpiresAt
    : sub?.currentPeriodEnd || sub?.trialEndsAt;

  const limitEntries = Object.entries(sub?.limits || {}).filter(
    ([, limit]) => limit !== undefined
  );

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-slate-900">
      <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-20">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            to="/vendor/dashboard"
            className="p-2 -ml-1 rounded-lg text-slate-600 hover:bg-slate-100"
            aria-label="Back to dashboard"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <BrandMark
            name={v.settings.restaurantName}
            logoUrl={v.settings.logoUrl}
            primaryColor={v.settings.primaryColor}
            secondaryColor={v.settings.secondaryColor}
            size="sm"
          />
          <div className="min-w-0">
            <p className="font-display text-sm font-bold text-slate-950 truncate">
              {v.settings.restaurantName}
            </p>
            <p className="text-[11px] text-slate-500">Subscription & Billing</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            logout();
            navigate('/vendor/login');
          }}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign Out
        </button>
      </header>

      <main className="max-w-4xl mx-auto p-4 sm:p-6 space-y-6">
        {/* Status card */}
        <section className="rounded-3xl bg-white border border-slate-200/80 p-6 sm:p-8 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-widest text-slate-400">Current Plan</p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-950 flex items-center gap-2.5">
                <Crown className="w-6 h-6 text-[var(--tc-primary,#F97316)]" />
                {sub?.planName || (sub?.mode === 'grandfathered' ? 'Full Access' : 'No Active Plan')}
              </h1>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold border ${status.cls}`}>
                  {status.label}
                </span>
                <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-600">
                  {modeLabel}
                </span>
                {sub?.isTrial && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-sky-50 text-sky-700 border border-sky-200">
                    <Sparkles className="w-3 h-3" /> Trial
                  </span>
                )}
                {sub?.isDemo && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-violet-50 text-violet-700 border border-violet-200">
                    Demo Account
                  </span>
                )}
              </div>
            </div>
            <div className="text-right text-xs text-slate-500 space-y-1">
              {sub?.billingInterval && (
                <p className="flex items-center gap-1.5 justify-end">
                  <CreditCard className="w-3.5 h-3.5" />
                  {sub.billingInterval.replace('_', '-')} billing
                </p>
              )}
              <p className="flex items-center gap-1.5 justify-end">
                <CalendarClock className="w-3.5 h-3.5" />
                {sub?.isDemo ? 'Demo ends' : 'Renews / ends'}:{' '}
                <span className="font-semibold text-slate-800">{fmtDate(endDate)}</span>
              </p>
              {typeof sub?.daysRemaining === 'number' && sub.daysRemaining >= 0 && (
                <p className="font-semibold text-slate-800">
                  {sub.daysRemaining} day{sub.daysRemaining === 1 ? '' : 's'} remaining
                </p>
              )}
            </div>
          </div>

          {sub?.mode === 'restricted' && (
            <div className="mt-5 rounded-2xl bg-amber-50 border border-amber-200 p-4 text-xs sm:text-sm text-amber-900">
              <strong>Subscription required.</strong> Your account doesn't have an active plan, so most
              modules are disabled. Overview and Settings remain available. Please contact your
              platform administrator to activate or extend your subscription.
            </div>
          )}
          {sub?.mode === 'grandfathered' && (
            <div className="mt-5 rounded-2xl bg-emerald-50 border border-emerald-200 p-4 text-xs sm:text-sm text-emerald-900">
              Your restaurant is on a legacy full-access arrangement — all modules are enabled with
              no plan limits. Contact your administrator if you'd like to move to a formal plan.
            </div>
          )}
          {sub?.status === 'expired' && (
            <div className="mt-5 rounded-2xl bg-red-50 border border-red-200 p-4 text-xs sm:text-sm text-red-900">
              <strong>Subscription expired.</strong> Renew with your administrator to restore full
              access to orders, menu, POS and other modules.
            </div>
          )}
        </section>

        {/* Upgrade recommendations (Module 9.5) */}
        {recommendations.length > 0 && (
          <section className="rounded-3xl bg-white border border-slate-200/80 p-6 sm:p-8 shadow-xs space-y-3">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-950">Recommended Upgrades</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Based on your current plan limits and usage. Upgrades never happen automatically — contact your administrator.
              </p>
            </div>
            {recommendations.map((r) => (
              <div key={r.id} className="rounded-2xl border border-indigo-100 bg-indigo-50/50 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-slate-900">{r.message}</p>
                    {r.usage !== undefined && r.usage !== null && r.limit !== undefined && r.limit !== null && (
                      <p className="text-xs text-slate-600">
                        Current usage: <span className="font-semibold">{r.usage}</span>
                        {r.limit === 'unlimited' ? ' (unlimited)' : ` / ${r.limit}`}
                        {r.percent !== undefined && r.percent !== null ? ` · ${r.percent}%` : ''}
                      </p>
                    )}
                    {r.suggestedPlanName && (
                      <p className="text-xs text-indigo-700 font-medium">
                        Suggested plan: {r.suggestedPlanName}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void dismissRecommendation(r.id)}
                    className="shrink-0 text-[11px] font-medium text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            ))}
            <p className="text-[11px] text-slate-400">
              To upgrade, contact your TableCraft administrator — they can assign a higher plan from the SaaS dashboard.
            </p>
          </section>
        )}

        {/* SaaS notifications (renewal / demo reminders) */}
        {saasNotifications.length > 0 && (
          <section className="rounded-3xl bg-white border border-slate-200/80 p-6 sm:p-8 shadow-xs space-y-3">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-slate-500" />
              <h2 className="font-display text-lg font-bold text-slate-950">Notifications</h2>
            </div>
            <div className="space-y-2">
              {saasNotifications.slice(0, 10).map((n) => {
                const p = (n.payload || {}) as Record<string, unknown>;
                const isExpiry = n.kind === 'subscription_expiry_notice' || n.kind === 'demo_expired';
                return (
                  <div key={n.id} className={`rounded-2xl border p-3.5 text-xs sm:text-sm ${isExpiry ? 'bg-red-50/60 border-red-200 text-red-900' : 'bg-sky-50/60 border-sky-200 text-sky-900'}`}>
                    <p className="font-semibold">
                      {n.kind === 'subscription_expiry_notice' ? 'Subscription ending' :
                       n.kind === 'subscription_renewal_reminder' ? `Renewal reminder — ${p.reminderDays ?? ''} day(s) before` :
                       n.kind === 'demo_expired' ? 'Demo expired' : 'Demo expiring soon'}
                    </p>
                    <p className="mt-0.5 opacity-80">
                      {p.planName ? `${p.planName} plan · ` : ''}
                      {p.renewalDate || p.expiresAt ? `ends ${fmtDate(String(p.renewalDate || p.expiresAt))}` : ''}
                      {typeof p.daysUntilRenewal === 'number' ? ` · ${p.daysUntilRenewal} day(s) left` : typeof p.daysRemaining === 'number' ? ` · ${p.daysRemaining} day(s) left` : ''}
                    </p>
                    <p className="mt-0.5 text-[11px] opacity-60">{fmtDate(n.createdAt)}</p>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Limits & usage */}
        {limitEntries.length > 0 && (
          <section className="rounded-3xl bg-white border border-slate-200/80 p-6 sm:p-8 shadow-xs space-y-5">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-950">Plan Limits & Usage</h2>
              <p className="text-xs text-slate-500 mt-0.5">Current usage against your plan allowances.</p>
            </div>
            {limitEntries.map(([key, limit]) => {
              const usageKey = LIMIT_USAGE_KEYS[key];
              const used = usageKey && sub?.usage ? sub.usage[usageKey] : 0;
              const unlimited = limit === 'unlimited';
              const numeric = typeof limit === 'number' ? limit : 0;
              const pct = unlimited ? 0 : numeric > 0 ? Math.min(100, Math.round((used / numeric) * 100)) : 0;
              return (
                <div key={key}>
                  <div className="flex items-center justify-between text-xs sm:text-sm mb-1.5">
                    <span className="font-semibold text-slate-700">
                      {LIMIT_LABELS[key] || key.replace(/_/g, ' ')}
                    </span>
                    <span className="text-slate-500 tabular-nums">
                      {used}
                      {unlimited ? (
                        <span className="inline-flex items-center gap-1 ml-1.5 text-emerald-600 font-semibold">
                          <InfinityIcon className="w-3.5 h-3.5" /> Unlimited
                        </span>
                      ) : (
                        <> / {numeric}</>
                      )}
                    </span>
                  </div>
                  {!unlimited && (
                    <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${pct >= 90 ? 'bg-red-500' : pct >= 70 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                        style={{ width: `${Math.max(pct, used > 0 ? 4 : 0)}%` }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </section>
        )}

        {loading && !sub && (
          <p className="text-center text-xs text-slate-400">Loading subscription details…</p>
        )}
      </main>
    </div>
  );
}
