import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Lock, Shield, Store } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePlatform } from '../context/PlatformContext';

interface LoginPageProps {
  portal: 'vendor' | 'admin';
}

export default function LoginPage({ portal }: LoginPageProps) {
  const navigate = useNavigate();
  const { loginSuperAdmin, loginVendor } = useAuth();
  const { platform } = usePlatform();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const isAdmin = portal === 'admin';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (isAdmin) {
        await loginSuperAdmin(identifier, password);
        navigate('/admin/dashboard');
      } else {
        const { vendor } = await loginVendor(identifier, password);
        // Navigate to first enabled sidebar module
        const mod = vendor.entitlements.sidebarModules;
        if (mod.overview) navigate('/vendor/dashboard');
        else if (mod.live_orders) navigate('/vendor/orders');
        else if (mod.pos_billing) navigate('/vendor/pos');
        else navigate('/vendor/settings');
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-slate-50 flex flex-col justify-between p-4 sm:p-6">
      <div className="max-w-5xl w-full mx-auto flex flex-wrap items-center justify-between gap-2 min-w-0">
        <Link
          to="/"
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900 transition-colors"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span className="truncate">Back to {platform.companyName}</span>
        </Link>
        <Link
          to={isAdmin ? '/vendor/login' : '/admin/login'}
          className="text-sm font-medium text-slate-600 hover:text-slate-900 transition-colors"
        >
          {isAdmin ? 'Switch to Vendor Login' : 'Switch to Super Admin Login'}
        </Link>
      </div>

      <div className="max-w-4xl w-full mx-auto my-8 grid md:grid-cols-12 gap-6 sm:gap-8 items-start">
        <div className="md:col-span-12 lg:col-span-7 lg:col-start-3 min-w-0 bg-white border border-slate-200 rounded-2xl p-5 sm:p-8">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
              {isAdmin ? <Shield className="w-5 h-5" /> : <Store className="w-5 h-5" />}
            </div>
            <div>
              <h1 className="font-display text-2xl font-bold text-slate-950">
                {isAdmin ? 'Super Admin Portal' : 'Restaurant Vendor Login'}
              </h1>
              <p className="text-sm text-slate-600">
                {isAdmin
                  ? 'Manage platform tenants, module RBAC, and notification entitlements.'
                  : 'Sign in to access your isolated POS, KOT, QR Menu, and CRM console.'}
              </p>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-5 px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="identifier" className="block text-sm font-medium text-slate-700 mb-1.5">
                Email or Username
              </label>
              <input
                id="identifier"
                type="text"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder={isAdmin ? 'admin@tablecraft.io' : 'you@restaurant.com'}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>

            <div>
              <label htmlFor="password" className="block text-sm font-medium text-slate-700 mb-1.5">
                Password
              </label>
              <div className="relative">
                <input
                  id="password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
                <Lock className="w-4 h-4 text-slate-400 absolute right-3.5 top-3" />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {submitting ? 'Verifying credentials...' : isAdmin ? 'Sign In to Super Admin' : 'Sign In to Restaurant Dashboard'}
            </button>
          </form>
        </div>
      </div>

      <div className="text-center text-xs text-slate-500">
        TableCraft Multi-Tenant Restaurant Platform
      </div>
    </div>
  );
}
