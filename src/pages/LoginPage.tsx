import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  ChefHat,
  Eye,
  EyeOff,
  Lock,
  Mail,
  QrCode,
  ReceiptText,
  ShieldCheck,
  Store,
  TrendingUp,
  UtensilsCrossed,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePlatform } from '../context/PlatformContext';

const EASE = [0.16, 1, 0.3, 1] as const;

const BENEFITS = [
  { icon: QrCode, label: 'QR dine-in menus & live KOT' },
  { icon: ReceiptText, label: 'POS billing with UPI, card & cash' },
  { icon: ChefHat, label: 'Kitchen & order management' },
  { icon: TrendingUp, label: 'CRM, campaigns & analytics' },
];

export default function LoginPage() {
  const navigate = useNavigate();
  const { login } = useAuth();
  const { platform } = usePlatform();
  const reduceMotion = useReducedMotion();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!identifier.trim() || !password) {
      setError('Enter your email/username and password.');
      return;
    }
    setSubmitting(true);
    try {
      const { user, vendor } = await login(identifier.trim(), password);
      if (user.role === 'super_admin') {
        navigate('/admin/dashboard', { replace: true });
        return;
      }
      if (vendor) {
        // Navigate to first enabled sidebar module
        const mod = vendor.entitlements.sidebarModules;
        if (mod.overview) navigate('/vendor/dashboard', { replace: true });
        else if (mod.live_orders) navigate('/vendor/orders', { replace: true });
        else if (mod.pos_billing) navigate('/vendor/pos', { replace: true });
        else navigate('/vendor/settings', { replace: true });
        return;
      }
      navigate('/', { replace: true });
    } catch (err) {
      setError((err as Error).message || 'Authentication failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const enter = (delay = 0) => ({
    initial: reduceMotion ? (false as const) : { opacity: 0, y: 14 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.28, ease: EASE, delay: reduceMotion ? 0 : delay },
  });

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-slate-950 text-white flex flex-col">
      {/* Top bar */}
      <header className="relative z-10 flex items-center justify-between px-5 sm:px-8 py-5">
        <Link to="/" className="flex items-center gap-2.5 group">
          <span className="w-9 h-9 rounded-xl bg-white/10 border border-white/10 flex items-center justify-center text-white group-hover:bg-white/15 transition-colors">
            <UtensilsCrossed className="w-[18px] h-[18px]" />
          </span>
          <span className="font-display text-lg font-bold tracking-tight">{platform.companyName}</span>
        </Link>
        <Link
          to="/"
          className="text-sm text-slate-400 hover:text-white transition-colors inline-flex items-center gap-1.5"
        >
          Back to website
          <ArrowRight className="w-3.5 h-3.5 rotate-180" />
        </Link>
      </header>

      <div className="relative flex-1 flex items-center justify-center px-4 sm:px-6 py-8 sm:py-12">
        {/* Ambient background */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
          <div className="absolute -top-40 -left-40 w-[480px] h-[480px] rounded-full bg-orange-500/15 blur-3xl" />
          <div className="absolute -bottom-40 -right-40 w-[480px] h-[480px] rounded-full bg-teal-500/10 blur-3xl" />
          <div
            className="absolute inset-0 opacity-[0.04]"
            style={{
              backgroundImage:
                'linear-gradient(rgba(255,255,255,.6) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.6) 1px, transparent 1px)',
              backgroundSize: '56px 56px',
            }}
          />
        </div>

        <div className="relative w-full max-w-5xl grid lg:grid-cols-2 gap-8 lg:gap-14 items-center">
          {/* Left — brand panel */}
          <motion.div {...enter()} className="hidden lg:block space-y-8">
            <div>
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/5 border border-white/10 text-xs font-medium text-slate-300 mb-6">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                Secure multi-tenant workspace
              </div>
              <h1 className="font-display text-4xl xl:text-[2.75rem] font-bold leading-[1.12] tracking-tight">
                Everything Your Restaurant Needs.{' '}
                <span className="bg-gradient-to-r from-orange-400 to-amber-300 bg-clip-text text-transparent">
                  In One Platform.
                </span>
              </h1>
              <p className="mt-4 text-slate-400 text-base leading-relaxed max-w-md">
                {platform.tagline || 'QR menus, real-time KOT, POS billing, CRM and subscription management — built for modern restaurants.'}
              </p>
            </div>

            <ul className="space-y-3.5">
              {BENEFITS.map((b) => (
                <li key={b.label} className="flex items-center gap-3 text-sm text-slate-300">
                  <span className="w-8 h-8 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center shrink-0">
                    <b.icon className="w-4 h-4 text-orange-300" />
                  </span>
                  {b.label}
                </li>
              ))}
            </ul>

            {/* Abstract dashboard preview */}
            <div className="rounded-2xl border border-white/10 bg-white/[0.04] backdrop-blur-sm p-4 space-y-3 max-w-md">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-red-400/70" />
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400/70" />
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400/70" />
                <span className="ml-2 text-[11px] text-slate-500 font-mono">tablecraft · dashboard</span>
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                {[
                  { label: 'Orders today', value: '42' },
                  { label: 'Active tables', value: '18' },
                  { label: 'Revenue', value: '₹1.2L' },
                ].map((s) => (
                  <div key={s.label} className="rounded-xl bg-white/[0.06] border border-white/10 px-3 py-2.5">
                    <div className="text-[10px] text-slate-400">{s.label}</div>
                    <div className="text-sm font-bold text-white mt-0.5">{s.value}</div>
                  </div>
                ))}
              </div>
              <div className="space-y-1.5 pt-1">
                {[80, 55, 90, 40].map((w, i) => (
                  <div key={i} className="h-1.5 rounded-full bg-white/[0.07] overflow-hidden">
                    <div className="h-full rounded-full bg-gradient-to-r from-orange-400 to-amber-300" style={{ width: `${w}%` }} />
                  </div>
                ))}
              </div>
            </div>
          </motion.div>

          {/* Right — login card */}
          <motion.div {...enter(0.08)}>
            <div className="w-full max-w-md mx-auto bg-white/[0.06] backdrop-blur-xl border border-white/10 rounded-3xl shadow-2xl shadow-black/40 p-6 sm:p-8">
              <div className="mb-7">
                <div className="flex items-center gap-3 mb-5 lg:hidden">
                  <span className="w-10 h-10 rounded-xl bg-white/10 border border-white/10 flex items-center justify-center">
                    <Store className="w-5 h-5 text-orange-300" />
                  </span>
                  <div>
                    <h2 className="font-display text-lg font-bold text-white">{platform.companyName}</h2>
                    <p className="text-xs text-slate-400">Restaurant workspace sign in</p>
                  </div>
                </div>
                <h2 className="font-display text-2xl font-bold text-white hidden lg:block">Welcome back</h2>
                <p className="text-sm text-slate-400 mt-1.5">
                  Sign in with your restaurant or admin credentials.
                </p>
              </div>

              {error && (
                <motion.div
                  role="alert"
                  initial={reduceMotion ? false : { opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mb-5 px-4 py-3 rounded-xl bg-red-500/10 border border-red-400/30 text-sm text-red-200"
                >
                  {error}
                </motion.div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label htmlFor="identifier" className="block text-xs font-medium text-slate-300 mb-1.5">
                    Email or username
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="identifier"
                      type="text"
                      required
                      autoComplete="username"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="you@restaurant.com"
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-white/[0.07] border border-white/15 text-white text-sm placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-orange-400/40 focus:border-orange-400/60 transition"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="password" className="block text-xs font-medium text-slate-300 mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full pl-10 pr-11 py-2.5 rounded-xl bg-white/[0.07] border border-white/15 text-white text-sm placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-orange-400/40 focus:border-orange-400/60 transition"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <p className="text-[11px] text-slate-500 text-right">Session expires in 12h</p>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-400 hover:to-amber-400 text-slate-950 text-sm font-semibold shadow-lg shadow-orange-500/25 transition-all disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                >
                  {submitting ? (
                    <>
                      <span className="w-4 h-4 border-2 border-slate-950/30 border-t-slate-950 rounded-full animate-spin" />
                      Verifying credentials…
                    </>
                  ) : (
                    <>
                      Sign in
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>

              <p className="mt-6 text-center text-[11px] text-slate-500">
                Your role is detected automatically after sign in.
              </p>
            </div>

            <p className="mt-6 text-center text-xs text-slate-500">
              {platform.companyName} Multi-Tenant Restaurant Platform
            </p>
          </motion.div>
        </div>
      </div>
    </div>
  );
}
