import React, { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Building2,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShieldCheck,
  Tag,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePlatform } from '../context/PlatformContext';
import { BrandMark } from '../components/BrandMark';

let savedAdminCollapsed = false;
let savedAdminHoverExpanded = false;

export default function AdminLayout({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  const { user, logout } = useAuth();
  const { platform } = usePlatform();
  const reduceMotion = useReducedMotion();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(savedAdminCollapsed);
  const [hoverExpanded, setHoverExpanded] = useState(savedAdminHoverExpanded);

  if (!user || user.role !== 'super_admin') {
    return <Navigate to="/admin/login" replace />;
  }

  const isExpanded = !collapsed || hoverExpanded;

  const navItems = [
    { label: 'Overview', path: '/admin/dashboard', icon: LayoutDashboard },
    { label: 'Vendors & QR', path: '/admin/vendors', icon: Building2 },
    { label: 'SaaS & Billing', path: '/admin/saas', icon: CreditCard },
    { label: 'Offers & Popups', path: '/admin/offers', icon: Tag },
    { label: 'Roles & Permissions', path: '/admin/roles-permissions', icon: ShieldCheck },
    { label: 'Platform Settings', path: '/admin/settings', icon: Settings },
  ];

  const handleToggleCollapse = () => {
    const nextCollapsed = !collapsed;
    savedAdminCollapsed = nextCollapsed;
    savedAdminHoverExpanded = false;
    setCollapsed(nextCollapsed);
    setHoverExpanded(false);
  };

  const handleNavHover = () => {
    if (collapsed && !hoverExpanded) {
      savedAdminHoverExpanded = true;
      setHoverExpanded(true);
    }
  };

  const handleSidebarLeave = () => {
    if (hoverExpanded) {
      savedAdminHoverExpanded = false;
      setHoverExpanded(false);
    }
  };

  const handleLogout = () => {
    savedAdminHoverExpanded = false;
    logout();
    navigate('/admin/login');
  };

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-slate-900 flex">
      {/* Animated Collapsible Desktop Sidebar (hover icons to peek when closed) */}
      <motion.aside
        initial={false}
        animate={{ width: isExpanded ? 256 : 76 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        onMouseLeave={handleSidebarLeave}
        className="hidden lg:flex shrink-0 flex-col bg-slate-950 text-slate-100 border-r border-slate-800/80 overflow-hidden sticky top-0 h-screen"
      >
        <div
          className={`h-16 border-b border-slate-800/80 flex items-center gap-2 ${
            isExpanded ? 'px-4 justify-between' : 'px-3 justify-center'
          }`}
        >
          {isExpanded && (
            <Link to="/" className="flex items-center gap-2.5 min-w-0">
              <BrandMark
                name={platform.companyName}
                logoUrl={platform.logoUrl}
                primaryColor={platform.primaryColor || '#0F172A'}
                secondaryColor={platform.secondaryColor || '#0D9488'}
                size="sm"
              />
              <div className="min-w-0">
                <p className="font-display text-sm font-bold text-white truncate">
                  {platform.companyName}
                </p>
                <p className="text-[11px] text-slate-400 truncate">Super Admin</p>
              </div>
            </Link>
          )}

          <button
            type="button"
            onClick={handleToggleCollapse}
            aria-label={collapsed ? 'Pin sidebar open' : 'Collapse sidebar'}
            title={collapsed ? 'Pin sidebar open' : 'Collapse sidebar'}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>

        <nav
          onMouseEnter={handleNavHover}
          onMouseMove={handleNavHover}
          className="flex-1 p-3 space-y-1 overflow-y-auto"
        >
          {navItems.map((item) => {
            const active = location.pathname === item.path;
            return (
              <Link
                key={item.path}
                to={item.path}
                title={!isExpanded ? item.label : undefined}
                className={`flex items-center gap-3 px-[18px] py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white text-slate-950 shadow-xs'
                    : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                }`}
              >
                <item.icon className="w-4 h-4 shrink-0" />
                {isExpanded && <span className="truncate">{item.label}</span>}
              </Link>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-800/80 space-y-2.5">
          {isExpanded && (
            <div className="px-2 text-xs">
              <p className="font-semibold text-white truncate">{user.name}</p>
              <p className="text-slate-400 truncate">{user.email}</p>
            </div>
          )}
          <button
            type="button"
            onClick={handleLogout}
            title="Sign Out"
            className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl border border-slate-800 text-xs font-medium text-slate-300 hover:bg-slate-900 hover:text-white cursor-pointer transition-colors whitespace-nowrap"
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
            className="fixed inset-0 z-50 lg:hidden bg-black/50 backdrop-blur-xs flex"
            onClick={() => setMobileOpen(false)}
          >
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-72 bg-slate-950 text-slate-100 h-full flex flex-col border-r border-slate-800"
            >
              <div className="h-16 px-4 border-b border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-2.5 min-w-0">
                  <BrandMark
                    name={platform.companyName}
                    logoUrl={platform.logoUrl}
                    primaryColor={platform.primaryColor || '#0F172A'}
                    secondaryColor={platform.secondaryColor || '#0D9488'}
                    size="sm"
                  />
                  <span className="font-display text-sm font-bold text-white truncate">
                    {platform.companyName}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  className="p-2 rounded-lg text-slate-400 hover:text-white"
                  aria-label="Close navigation"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="flex-1 p-3 space-y-1">
                {navItems.map((item) => {
                  const active = location.pathname === item.path;
                  return (
                    <Link
                      key={item.path}
                      to={item.path}
                      onClick={() => setMobileOpen(false)}
                      className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium ${
                        active ? 'bg-white text-slate-950' : 'text-slate-300 hover:bg-slate-900'
                      }`}
                    >
                      <item.icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </nav>
              <div className="p-4 border-t border-slate-800">
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full py-2.5 px-3 rounded-xl border border-slate-800 text-xs font-medium text-slate-300 hover:bg-slate-900"
                >
                  Sign Out
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content Viewport */}
      <div className="flex-1 min-w-0 overflow-x-clip flex flex-col">
        <header className="h-16 bg-white/95 backdrop-blur-md border-b border-slate-200/80 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 -ml-1 rounded-lg text-slate-700 hover:bg-slate-100 cursor-pointer"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm text-slate-500 flex items-center gap-2 truncate">
              <span className="hidden sm:inline">{platform.companyName} Admin</span>
              <span className="hidden sm:inline">/</span>
              <span className="font-display font-semibold text-slate-950 truncate">{title}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <Link
              to="/vendor/login"
              className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap transition-colors"
            >
              Vendor Portal
            </Link>
          </div>
        </header>

        <main className="flex-1 min-w-0 p-4 sm:p-6 max-w-7xl w-full mx-auto">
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
    </div>
  );
}
