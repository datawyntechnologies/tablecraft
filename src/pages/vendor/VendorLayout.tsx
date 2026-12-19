import React, { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  BarChart3,
  BellRing,
  ChefHat,
  CreditCard,
  ExternalLink,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  QrCode,
  Settings,
  ShieldCheck,
  Star,
  Tag,
  Users,
  Utensils,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useVendorWorkspace } from '../../context/VendorWorkspaceContext';
import { BrandMark } from '../../components/BrandMark';
import { SIDEBAR_MODULES, SIDEBAR_PERMISSION_MAP, type SidebarModuleKey } from '../../shared/types';

const MODULE_ICONS: Record<SidebarModuleKey, React.ComponentType<{ className?: string }>> = {
  overview: LayoutDashboard,
  live_orders: ChefHat,
  pos_billing: CreditCard,
  menu: Utensils,
  qr_tables: QrCode,
  crm: Users,
  campaigns: Megaphone,
  offers: Tag,
  reviews: Star,
  analytics: BarChart3,
  users: ShieldCheck,
  settings: Settings,
};

interface VendorLayoutProps {
  moduleKey: SidebarModuleKey;
  title: string;
  children: React.ReactNode;
}

let savedVendorCollapsed = false;
let savedVendorHoverExpanded = false;

export default function VendorLayout({ moduleKey, title, children }: VendorLayoutProps) {
  const reduceMotion = useReducedMotion();
  const { user, logout, can } = useAuth();
  const {
    vendor,
    subscription,
    orders,
    loading,
    audioEnabled,
    setAudioEnabled,
    testSoundAlert,
    latestOrderAlert,
    dismissOrderAlert,
  } = useVendorWorkspace();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(savedVendorCollapsed);
  const [hoverExpanded, setHoverExpanded] = useState(savedVendorHoverExpanded);

  if (!user || user.role !== 'vendor') {
    return <Navigate to="/vendor/login" replace />;
  }

  if (loading && !vendor) {
    return (
      <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center">
        <div className="text-sm text-slate-500">Loading restaurant workspace...</div>
      </div>
    );
  }

  if (!vendor) {
    return <Navigate to="/vendor/login" replace />;
  }

  const isModuleEnabled = (key: SidebarModuleKey) =>
    (vendor.entitlements.sidebarModules[key] ?? (key === 'offers')) &&
    can(SIDEBAR_PERMISSION_MAP[key].perm, 'view');

  const enabledModules = SIDEBAR_MODULES.filter((m) => isModuleEnabled(m.key));

  // Strict route enforcement: block/redirect disabled modules cleanly
  if (!isModuleEnabled(moduleKey)) {
    const firstAllowed = enabledModules[0];
    if (firstAllowed && firstAllowed.path !== location.pathname) {
      return <Navigate to={firstAllowed.path} replace />;
    }
    return (
      <div className="min-h-screen bg-[#F6F7F9] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
          <h1 className="font-display text-xl font-bold text-slate-950">Module Access Disabled</h1>
          <p className="text-sm text-slate-600">
            No sidebar modules are currently enabled for {vendor.settings.restaurantName}. Please contact your Super Admin.
          </p>
          <button
            type="button"
            onClick={() => {
              savedVendorHoverExpanded = false;
              logout();
              navigate('/vendor/login');
            }}
            className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium cursor-pointer"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  const isExpanded = !collapsed || hoverExpanded;

  const activeOrderCount = orders.filter(
    (o) => o.status === 'placed' || o.status === 'preparing' || o.status === 'ready'
  ).length;

  const handleToggleCollapse = () => {
    const nextCollapsed = !collapsed;
    savedVendorCollapsed = nextCollapsed;
    savedVendorHoverExpanded = false;
    setCollapsed(nextCollapsed);
    setHoverExpanded(false);
  };

  const handleNavHover = () => {
    if (collapsed && !hoverExpanded) {
      savedVendorHoverExpanded = true;
      setHoverExpanded(true);
    }
  };

  const handleSidebarLeave = () => {
    if (hoverExpanded) {
      savedVendorHoverExpanded = false;
      setHoverExpanded(false);
    }
  };

  const handleLogout = () => {
    savedVendorHoverExpanded = false;
    logout();
    navigate('/vendor/login');
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-slate-900 flex">
      {/* Animated Collapsible Desktop Sidebar (hover icons to peek when closed) */}
      <motion.aside
        initial={false}
        animate={{ width: isExpanded ? 264 : 76 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        onMouseLeave={handleSidebarLeave}
        className="hidden lg:flex shrink-0 flex-col bg-white border-r border-slate-200/90 overflow-hidden sticky top-0 h-screen"
      >
        <div
          className={`h-16 border-b border-slate-200/80 flex items-center gap-2 ${
            isExpanded ? 'px-4 justify-between' : 'px-3 justify-center'
          }`}
        >
          {isExpanded && (
            <div className="flex items-center gap-2.5 min-w-0">
              <BrandMark
                name={vendor.settings.restaurantName}
                logoUrl={vendor.settings.logoUrl}
                primaryColor={vendor.settings.primaryColor}
                secondaryColor={vendor.settings.secondaryColor}
                size="sm"
              />
              <div className="min-w-0">
                <p className="font-display text-sm font-bold text-slate-950 truncate">
                  {vendor.settings.restaurantName}
                </p>
                <p className="text-[11px] text-slate-500 truncate">{vendor.settings.cuisineType}</p>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={handleToggleCollapse}
            aria-label={collapsed ? 'Pin sidebar open' : 'Collapse sidebar'}
            title={collapsed ? 'Pin sidebar open' : 'Collapse sidebar'}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>

        {/* Dynamic RBAC Sidebar Navigation */}
        <nav
          onMouseEnter={handleNavHover}
          onMouseMove={handleNavHover}
          className="flex-1 p-3 space-y-1 overflow-y-auto"
        >
          {enabledModules.map((mod) => {
            const Icon = MODULE_ICONS[mod.key];
            const active = location.pathname === mod.path;
            return (
              <Link
                key={mod.key}
                to={mod.path}
                title={!isExpanded ? mod.label : undefined}
                className={`flex items-center justify-between gap-2 px-[18px] py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'text-white shadow-xs'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-950'
                }`}
                style={active ? { backgroundColor: vendor.settings.primaryColor } : undefined}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  {isExpanded && <span className="truncate">{mod.label}</span>}
                </span>
                {isExpanded && mod.key === 'live_orders' && activeOrderCount > 0 && (
                  <span
                    className={`font-mono text-[11px] font-semibold px-1.5 py-0.5 rounded tabular-nums ${
                      active ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {activeOrderCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        {/* Bottom Storefront & Logout */}
        <div className="p-3 border-t border-slate-200/80 space-y-2">
          {isExpanded && (
            <a
              href={`/r/${vendor.slug}?table=T1`}
              target="_blank"
              rel="noreferrer"
              className="w-full flex items-center justify-between px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium text-slate-800 hover:bg-slate-100 whitespace-nowrap"
            >
              <span className="truncate">Live QR Menu (/r/{vendor.slug})</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            </a>
          )}
          <Link
            to="/vendor/subscription"
            title="Subscription & Billing"
            className={`w-full flex items-center ${isExpanded ? 'justify-start gap-2 px-3' : 'justify-center'} py-2 rounded-xl border text-xs font-medium whitespace-nowrap transition-colors ${
              location.pathname === '/vendor/subscription'
                ? 'border-[var(--tc-primary,#F97316)]/40 bg-[var(--tc-primary-soft,#FFF4EB)] text-[var(--tc-primary,#F97316)]'
                : 'border-slate-200 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <CreditCard className="w-3.5 h-3.5 shrink-0" />
            {isExpanded && <span>Subscription & Billing</span>}
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            title="Sign Out"
            className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            {isExpanded && <span>Sign Out</span>}
          </button>
        </div>
      </motion.aside>

      {/* Animated Mobile/Tablet Slide-In Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-50 lg:hidden bg-black/45 backdrop-blur-xs flex"
            onClick={() => setMobileOpen(false)}
          >
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-72 bg-white h-full flex flex-col border-r border-slate-200"
            >
              <div className="h-16 px-4 border-b border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-2.5 min-w-0">
                  <BrandMark
                    name={vendor.settings.restaurantName}
                    logoUrl={vendor.settings.logoUrl}
                    primaryColor={vendor.settings.primaryColor}
                    secondaryColor={vendor.settings.secondaryColor}
                    size="sm"
                  />
                  <span className="font-display text-sm font-bold truncate">
                    {vendor.settings.restaurantName}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  className="p-2 rounded-lg text-slate-500 hover:bg-slate-100"
                  aria-label="Close navigation"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
                {enabledModules.map((mod) => {
                  const Icon = MODULE_ICONS[mod.key];
                  const active = location.pathname === mod.path;
                  return (
                    <Link
                      key={mod.key}
                      to={mod.path}
                      onClick={() => setMobileOpen(false)}
                      className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-sm font-medium ${
                        active ? 'text-white' : 'text-slate-700 hover:bg-slate-100'
                      }`}
                      style={active ? { backgroundColor: vendor.settings.primaryColor } : undefined}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{mod.label}</span>
                      </span>
                      {mod.key === 'live_orders' && activeOrderCount > 0 && (
                        <span className="font-mono text-xs px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                          {activeOrderCount}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </nav>
              <div className="p-3 border-t border-slate-200 space-y-2">
                <a
                  href={`/r/${vendor.slug}?table=T1`}
                  target="_blank"
                  rel="noreferrer"
                  className="w-full flex items-center justify-between px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium text-slate-800"
                >
                  <span className="truncate">Live QR Menu</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                </a>
                <Link
                  to="/vendor/subscription"
                  onClick={() => setMobileOpen(false)}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-700"
                >
                  <CreditCard className="w-3.5 h-3.5 shrink-0" />
                  <span>Subscription & Billing</span>
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full py-2 px-3 rounded-xl border border-slate-200 text-xs font-medium text-slate-700"
                >
                  Sign Out
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <div className="flex-1 min-w-0 overflow-x-clip flex flex-col">
        <header className="h-16 bg-white/95 backdrop-blur-md border-b border-slate-200/80 px-4 sm:px-6 flex items-center justify-between gap-4 no-print sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 -ml-1 rounded-lg text-slate-700 hover:bg-slate-100 cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm text-slate-500 flex items-center gap-2 truncate">
              <span className="hidden sm:inline font-medium text-slate-700 truncate">
                {vendor.settings.restaurantName}
              </span>
              <span className="hidden sm:inline">/</span>
              <span className="font-display font-semibold text-slate-950 truncate">{title}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <span className="hidden md:inline text-xs text-slate-500 font-mono">
              Tax {vendor.settings.taxPercentage}% · {vendor.settings.currencySymbol}
            </span>

            <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-50 overflow-hidden">
              <button
                type="button"
                onClick={() => setAudioEnabled(!audioEnabled)}
                title={audioEnabled ? 'Mute new order sound alerts' : 'Enable new order sound alerts'}
                className={`inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium cursor-pointer transition-colors ${
                  audioEnabled ? 'text-emerald-800 bg-emerald-50/70' : 'text-slate-500 bg-slate-100'
                }`}
              >
                {audioEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">{audioEnabled ? 'Alerts ON' : 'Muted'}</span>
              </button>
              <button
                type="button"
                onClick={testSoundAlert}
                title="Test order alert sound"
                className="px-2 py-2 border-l border-slate-200 text-slate-600 hover:text-slate-950 hover:bg-white cursor-pointer"
                aria-label="Test order sound alert"
              >
                <BellRing className="w-3.5 h-3.5" />
              </button>
            </div>

            <a
              href={`/r/${vendor.slug}?table=T1`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium text-white whitespace-nowrap shrink-0"
              style={{ backgroundColor: vendor.settings.primaryColor }}
            >
              View QR Website
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </header>

        <main className="flex-1 min-w-0 p-4 sm:p-6 max-w-7xl w-full mx-auto">
          {/* Subscription status banner */}
          {subscription && subscription.mode !== 'grandfathered' && (
            <Link
              to="/vendor/subscription"
              className={`mb-4 flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs sm:text-sm font-medium transition-colors ${
                subscription.status === 'expired' || subscription.status === 'suspended' || subscription.status === 'cancelled' || subscription.mode === 'restricted'
                  ? 'bg-red-50 border-red-200 text-red-900 hover:bg-red-100'
                  : typeof subscription.daysRemaining === 'number' && subscription.daysRemaining <= 7
                    ? 'bg-amber-50 border-amber-200 text-amber-900 hover:bg-amber-100'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900 hover:bg-emerald-100'
              }`}
            >
              <span className="min-w-0 truncate">
                {subscription.mode === 'restricted' || subscription.status === 'expired'
                  ? `Subscription ${subscription.status === 'none' ? 'required' : subscription.status} — limited access. Tap to view details.`
                  : subscription.isDemo
                    ? `Demo access${subscription.daysRemaining !== undefined ? ` · ${subscription.daysRemaining} day${subscription.daysRemaining === 1 ? '' : 's'} left` : ''} — tap for details.`
                    : `Plan: ${subscription.planName || 'Custom'}${subscription.daysRemaining !== undefined ? ` · renews in ${subscription.daysRemaining} day${subscription.daysRemaining === 1 ? '' : 's'}` : ''}`}
              </span>
              <span className="shrink-0 font-bold underline underline-offset-2">Subscription</span>
            </Link>
          )}
          <motion.div
            key={location.pathname}
            initial={reduceMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="min-w-0"
          >
            {children}
          </motion.div>
        </main>
      </div>

      {/* Live Incoming Order Toast Notification across all dashboard pages */}
      <AnimatePresence>
        {latestOrderAlert && (
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.96 }}
            transition={{ duration: 0.2 }}
            className="fixed bottom-5 right-5 z-50 w-80 max-w-[calc(100vw-2.5rem)] bg-slate-950 text-white rounded-2xl shadow-2xl border border-slate-800 p-4 no-print"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
                  <BellRing className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wide text-amber-400">
                    New Order Placed
                  </p>
                  <p className="font-mono text-sm font-bold text-white truncate">
                    {latestOrderAlert.order.orderNumber} · {vendor.settings.currencySymbol}
                    {latestOrderAlert.order.total.toFixed(0)}
                  </p>
                  <p className="text-xs text-slate-300 truncate mt-0.5">
                    {latestOrderAlert.order.customerName}
                    {latestOrderAlert.order.tableNumber ? ` · ${latestOrderAlert.order.tableNumber}` : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={dismissOrderAlert}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                aria-label="Dismiss order alert"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="mt-3 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={dismissOrderAlert}
                className="px-2.5 py-1.5 rounded-lg text-xs text-slate-300 hover:text-white cursor-pointer"
              >
                Dismiss
              </button>
              <Link
                to="/vendor/orders"
                onClick={dismissOrderAlert}
                className="px-3 py-1.5 rounded-lg bg-white text-slate-950 text-xs font-semibold hover:bg-slate-100"
              >
                Open Live Orders
              </Link>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
