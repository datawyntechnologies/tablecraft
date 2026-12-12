import React, { createContext, useCallback, useContext, useState } from 'react';
import { apiUrl } from '../api';
import type { AuthSessionUser, Vendor } from '../shared/types';

interface AuthContextValue {
  token: string | null;
  user: AuthSessionUser | null;
  vendor: Vendor | null;
  loginSuperAdmin: (identifier: string, password: string) => Promise<AuthSessionUser>;
  loginVendor: (identifier: string, password: string) => Promise<{ user: AuthSessionUser; vendor: Vendor }>;
  logout: () => void;
  setVendorState: (vendor: Vendor) => void;
  apiFetch: <T = unknown>(url: string, init?: RequestInit) => Promise<T>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthSessionUser | null>(null);
  const [vendor, setVendor] = useState<Vendor | null>(null);

  const apiFetch = useCallback(
    async <T = unknown,>(url: string, init: RequestInit = {}): Promise<T> => {
      const headers = new Headers(init.headers);
      if (!headers.has('Content-Type') && init.body) {
        headers.set('Content-Type', 'application/json');
      }
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
      const res = await fetch(apiUrl(url), { ...init, headers });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
      }
      return data as T;
    },
    [token]
  );

  const loginSuperAdmin = useCallback(async (identifier: string, password: string) => {
    const res = await fetch(apiUrl('/api/auth/admin/login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Authentication failed');
    }
    setToken(data.token);
    setUser(data.user);
    setVendor(null);
    return data.user as AuthSessionUser;
  }, []);

  const loginVendor = useCallback(async (identifier: string, password: string) => {
    const res = await fetch(apiUrl('/api/auth/vendor/login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Authentication failed');
    }
    setToken(data.token);
    setUser(data.user);
    setVendor(data.vendor);
    return { user: data.user as AuthSessionUser, vendor: data.vendor as Vendor };
  }, []);

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
    setVendor(null);
  }, []);

  const setVendorState = useCallback((nextVendor: Vendor) => {
    setVendor(nextVendor);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        token,
        user,
        vendor,
        loginSuperAdmin,
        loginVendor,
        logout,
        setVendorState,
        apiFetch,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
