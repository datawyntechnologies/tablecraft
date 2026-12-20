import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  Eye,
  EyeOff,
  Lock,
  Mail,
  ShieldCheck,
  UtensilsCrossed,
} from 'lucide-react';
import { apiUrl } from '../api';
import { useAuth } from '../context/AuthContext';
import { usePlatform } from '../context/PlatformContext';
import { defaultLoginBranding } from '../shared/login-branding';
import type { LoginBranding, PublicLoginBrandingResponse } from '../shared/types';

const EASE = [0.16, 1, 0.3, 1] as const;

/** Renders the heading with the configured highlight segment accent-colored. */
function Headline({ heading, highlight, accent }: { heading: string; highlight?: string; accent: string }) {
  if (highlight && heading.includes(highlight)) {
    const idx = heading.indexOf(highlight);
    return (
      <>
        {heading.slice(0, idx)}
        <span style={{ color: accent }}>{highlight}</span>
        {heading.slice(idx + highlight.length)}
      </>
    );
  }
  return (
    <>
      {heading}
      {highlight ? (
        <>
          {' '}
          <span style={{ color: accent }}>{highlight}</span>
        </>
      ) : null}
    </>
  );
}

export default function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { login } = useAuth();
  const { platform } = usePlatform();
  const reduceMotion = useReducedMotion();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [branding, setBranding] = useState<LoginBranding>(() => defaultLoginBranding());

  // Tenant resolution: ?vendor=<slug> (or ?tenant=) selects a vendor-specific
  // login URL. Without it the platform-wide Super Admin branding is shown.
  // Branding is cosmetic only — it never influences authentication or roles.
  const vendorParam = (searchParams.get('vendor') || searchParams.get('tenant') || '').trim();

  useEffect(() => {
    let cancelled = false;
    const qs = vendorParam ? `?vendor=${encodeURIComponent(vendorParam)}` : '';
    fetch(apiUrl(`/api/public/login-branding${qs}`))
      .then((r) => (r.ok ? r.json() : null))
      .then((data: PublicLoginBrandingResponse | null) => {
        if (!cancelled && data?.branding) setBranding(data.branding);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [vendorParam]);

  const brandName = branding.brandName || platform.companyName || 'TableCraft';
  const logoUrl = branding.logoUrl || platform.logoUrl || '';
  const left = branding.leftSection || {};
  const card = branding.loginCard || {};
  const accent = branding.primaryColor || '#F47521';
  const buttonColor = branding.buttonColor || branding.primaryColor || '#F47521';
  const pageBg = branding.backgroundColor || '#0B1220';
  const leftBg = left.backgroundImageUrl || defaultLoginBranding().leftSection?.backgroundImageUrl || '';
  const overlayOpacity = left.overlayOpacity ?? 55;

  const brandLockup = useMemo(
    () => (
      <span className="flex items-center gap-2.5">
        {logoUrl ? (
          <img src={logoUrl} alt="" className="w-9 h-9 rounded-xl object-cover border border-white/20" />
        ) : (
          <span className="w-9 h-9 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center text-white">
            <UtensilsCrossed className="w-[18px] h-[18px]" />
          </span>
        )}
        <span className="font-display text-lg font-bold tracking-tight text-white">{brandName}</span>
      </span>
    ),
    [logoUrl, brandName]
  );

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

  const headingText = left.heading || 'Welcome';
  const headline = (
    <Headline heading={headingText} highlight={left.highlightedText} accent={accent} />
  );

  return (
    <div
      className="min-h-screen w-full max-w-full overflow-x-clip text-slate-900 flex"
      style={{ backgroundColor: pageBg }}
    >
      {/* ================= LEFT — branding panel (desktop) ================= */}
      <aside
        className="hidden lg:flex relative flex-1 flex-col justify-between p-10 xl:p-14 overflow-hidden"
        aria-label="Brand showcase"
      >
        {leftBg && (
          <>
            <img
              src={leftBg}
              alt=""
              aria-hidden="true"
              className="absolute inset-0 w-full h-full object-cover"
            />
            <div
              className="absolute inset-0 bg-slate-950"
              style={{ opacity: overlayOpacity / 100 }}
              aria-hidden="true"
            />
          </>
        )}
        {!leftBg && <div className="absolute inset-0 bg-slate-950" aria-hidden="true" />}

        {/* Decorative accent shapes */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
          <div
            className="absolute -top-32 -right-32 w-[420px] h-[420px] rounded-full blur-3xl"
            style={{ backgroundColor: accent, opacity: 0.14 }}
          />
          <div className="absolute bottom-0 left-0 w-2/3 h-1/2 bg-gradient-to-t from-black/60 to-transparent" />
        </div>

        {left.decorativeImageUrl && (
          <img
            src={left.decorativeImageUrl}
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute bottom-10 left-10 w-44 h-44 rounded-2xl object-cover border border-white/15 shadow-2xl hidden xl:block"
          />
        )}

        <motion.div {...enter()} className="relative z-10">{brandLockup}</motion.div>

        <motion.div {...enter(0.08)} className="relative z-10 max-w-xl pb-6">
          <h1 className="font-display text-4xl xl:text-[2.9rem] font-bold leading-[1.12] tracking-tight text-white">
            {headline}
          </h1>
          {left.tagline && (
            <p className="mt-4 text-lg font-semibold tracking-wide" style={{ color: accent }}>
              {left.tagline}
            </p>
          )}
          {left.description && (
            <p className="mt-3 text-sm xl:text-base text-slate-300/90 leading-relaxed max-w-md">
              {left.description}
            </p>
          )}
        </motion.div>
      </aside>

      {/* ================= RIGHT — login ================= */}
      <main className="relative flex-1 flex flex-col items-center justify-center px-4 sm:px-6 py-8 sm:py-12">
        <motion.div {...enter(0.05)} className="w-full max-w-md">
          {/* Compact brand row — mobile/tablet */}
          <div className="lg:hidden flex items-center justify-center gap-2.5 mb-6">
            {brandLockup}
          </div>

          <div className="bg-white rounded-3xl shadow-2xl shadow-black/30 border border-slate-200/60 p-6 sm:p-9">
            <div className="mb-7 text-center">
              {card.logoUrl || logoUrl ? (
                <img
                  src={card.logoUrl || logoUrl}
                  alt=""
                  className="w-12 h-12 rounded-2xl object-cover mx-auto mb-4 border border-slate-200"
                />
              ) : (
                <span
                  className="w-12 h-12 rounded-2xl mx-auto mb-4 flex items-center justify-center text-white"
                  style={{ backgroundColor: accent }}
                >
                  <UtensilsCrossed className="w-6 h-6" />
                </span>
              )}
              <h2 className="font-display text-2xl font-bold text-slate-950">
                {card.heading || 'Sign in to your account'}
              </h2>
              <p className="text-sm text-slate-500 mt-1.5">
                {card.description || 'Access your restaurant dashboard.'}
              </p>
            </div>

            {error && (
              <motion.div
                role="alert"
                initial={reduceMotion ? false : { opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                className="mb-5 px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700"
              >
                {error}
              </motion.div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4 text-left">
              <div>
                <label htmlFor="identifier" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Email or username
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="identifier"
                    type="text"
                    required
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="you@restaurant.com"
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-300 focus:border-slate-400 transition"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="password" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full pl-10 pr-11 py-2.5 rounded-xl bg-slate-50 border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-300 focus:border-slate-400 transition"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-white text-sm font-semibold shadow-lg transition-all disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer hover:brightness-110"
                style={{ backgroundColor: buttonColor, boxShadow: `0 10px 25px -8px ${buttonColor}80` }}
              >
                {submitting ? (
                  <>
                    <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                    Verifying credentials…
                  </>
                ) : (
                  <>
                    {card.buttonLabel || 'Sign in'}
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>

            <div className="mt-6 pt-5 border-t border-slate-100 flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
              <ShieldCheck className="w-3.5 h-3.5" style={{ color: accent }} />
              {card.securityMessage || 'Secure & Trusted'}
            </div>
          </div>

          <div className="mt-6 flex items-center justify-center gap-4 text-xs text-slate-400">
            <Link to="/" className="hover:text-white transition-colors">
              Back to website
            </Link>
            <span className="text-slate-600">·</span>
            <span>Your role is detected automatically after sign in.</span>
          </div>
        </motion.div>
      </main>
    </div>
  );
}
