import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiUrl } from '../api';
import type { AuthSessionUser, PermissionModuleKey, Vendor, VendorPermissions, VendorUser } from '../shared/types';

interface AuthContextValue {
  token: string | null;
  user: AuthSessionUser | null;
  vendor: Vendor | null;
  permissions: VendorPermissions | null;
  roleName: string | null;
  vendorUser: VendorUser | null;
  isVendorOwner: boolean;
  can: (perm: PermissionModuleKey, action: string) => boolean;
  loginSuperAdmin: (identifier: string, password: string) => Promise<AuthSessionUser>;
  loginVendor: (identifier: string, password: string) => Promise<{ user: AuthSessionUser; vendor: Vendor }>;
  /** Unified login — the server determines the role; no client-side role selection. */
  login: (identifier: string, password: string) => Promise<{ user: AuthSessionUser; vendor: Vendor | null }>;
  logout: () => void;
  setVendorState: (vendor: Vendor) => void;
  apiFetch: <T = unknown>(url: string, init?: RequestInit) => Promise<T>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const SESSION_STORAGE_KEY = 'tc_auth_session_v1';

interface StoredSession {
  token: string;
  user: AuthSessionUser;
  vendor: Vendor | null;
}

function readStoredSession(): StoredSession | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredSession;
    if (!parsed?.token || !parsed?.user) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeStoredSession(session: StoredSession | null): void {
  try {
    if (typeof window === 'undefined') return;
    if (session) {
      sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
    } else {
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [initialSession] = useState<StoredSession | null>(readStoredSession);
  const [token, setToken] = useState<string | null>(initialSession?.token ?? null);
  const [user, setUser] = useState<AuthSessionUser | null>(initialSession?.user ?? null);
  const [vendor, setVendor] = useState<Vendor | null>(initialSession?.vendor ?? null);
  const [permissions, setPermissions] = useState<VendorPermissions | null>(null);
  const [roleName, setRoleName] = useState<string | null>(null);
  const [vendorUser, setVendorUser] = useState<VendorUser | null>(null);

  // Revalidate the persisted session against the server on reload
  useEffect(() => {
    if (!initialSession?.token) return;
    let cancelled = false;
    fetch(apiUrl('/api/auth/me'), {
      headers: { Authorization: `Bearer ${initialSession.token}` },
    })
      .then(async (res) => {
        if (cancelled) return;
        if (!res.ok) {
          writeStoredSession(null);
          setToken(null);
          setUser(null);
          setVendor(null);
          return;
        }
        const data = (await res.json()) as {
          user: AuthSessionUser;
          vendor?: Vendor;
          permissions?: VendorPermissions;
          roleName?: string;
          vendorUser?: VendorUser;
        };
        setUser(data.user);
        if (data.vendor) setVendor(data.vendor);
        setPermissions(data.permissions || null);
        setRoleName(data.roleName || null);
        setVendorUser(data.vendorUser || null);
        writeStoredSession({ token: initialSession.token, user: data.user, vendor: data.vendor ?? null });
      })
      .catch(() => {
        // Network failure: keep the cached session so the dashboard still renders
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
        if (res.status === 401) {
          // Token expired or was invalidated — drop the dead session so the
          // vendor/admin layout guards redirect to login instead of leaving
          // the user on a page that looks signed in but fails every request.
          setToken(null);
          setUser(null);
          setVendor(null);
          setPermissions(null);
          setRoleName(null);
          setVendorUser(null);
          writeStoredSession(null);
        }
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
    setPermissions(null);
    setRoleName(null);
    setVendorUser(null);
    writeStoredSession({ token: data.token, user: data.user, vendor: null });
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
    setPermissions(data.permissions || null);
    setRoleName(data.roleName || null);
    setVendorUser(data.vendorUser || null);
    writeStoredSession({ token: data.token, user: data.user, vendor: data.vendor });
    return { user: data.user as AuthSessionUser, vendor: data.vendor as Vendor };
  }, []);

  const login = useCallback(async (identifier: string, password: string) => {
    const res = await fetch(apiUrl('/api/auth/login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Authentication failed');
    }
    const nextUser = data.user as AuthSessionUser;
    const nextVendor = (data.vendor as Vendor | undefined) ?? null;
    setToken(data.token);
    setUser(nextUser);
    setVendor(nextVendor);
    setPermissions(data.permissions || null);
    setRoleName(data.roleName || null);
    setVendorUser(data.vendorUser || null);
    writeStoredSession({ token: data.token, user: nextUser, vendor: nextVendor });
    return { user: nextUser, vendor: nextVendor };
  }, []);

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
    setVendor(null);
    setPermissions(null);
    setRoleName(null);
    setVendorUser(null);
    writeStoredSession(null);
  }, []);

  const setVendorState = useCallback((nextVendor: Vendor) => {
    setVendor(nextVendor);
  }, []);

  const isVendorOwner = user?.role === 'vendor' && !user.vendorUserId;

  const can = useCallback(
    (perm: PermissionModuleKey, action: string): boolean => {
      if (user?.role !== 'vendor') return true;
      if (!user.vendorUserId) return true; // owner account
      return (permissions?.[perm] || []).includes(action);
    },
    [user, permissions]
  );

  return (
    <AuthContext.Provider
      value={{
        token,
        user,
        vendor,
        permissions,
        roleName,
        vendorUser,
        isVendorOwner,
        can,
        loginSuperAdmin,
        loginVendor,
        login,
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
