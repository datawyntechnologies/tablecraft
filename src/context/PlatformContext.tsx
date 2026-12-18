import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { apiUrl } from '../api';
import { useWebSocket } from '../hooks/useWebSocket';
import type { PlatformSettings, PublicPricingPayload, PublicVendorProfile } from '../shared/types';

const PLATFORM_STORAGE_KEY = 'tc_platform_cache_v1';
const VENDORS_STORAGE_KEY = 'tc_vendors_cache_v1';

const DEFAULT_PLATFORM: PlatformSettings = {
  companyName: 'TableCraft',
  logoUrl: '',
  tagline: 'Multi-Tenant Hospitality OS · QR Menus, Real-Time KOT, POS & CRM',
  location: '',
  address: '',
  primaryColor: '#F97316',
  secondaryColor: '#EA580C',
  contactEmail: 'hello@tablecraft.io',
  contactPhone: '+91 80 4123 8900',
  socialLinks: {
    website: 'https://tablecraft.io',
    instagram: '',
    twitter: '',
    linkedin: '',
    facebook: '',
  },
  updatedAt: '',
};

function readCachedPlatform(): PlatformSettings {
  try {
    if (typeof window === 'undefined') return DEFAULT_PLATFORM;
    const raw = sessionStorage.getItem(PLATFORM_STORAGE_KEY);
    if (!raw) return DEFAULT_PLATFORM;
    const parsed = JSON.parse(raw) as PlatformSettings;
    return parsed?.companyName ? parsed : DEFAULT_PLATFORM;
  } catch {
    return DEFAULT_PLATFORM;
  }
}

function mixHexWithWhite(hex: string, weight: number): string {
  const m = hex.trim().match(/^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/);
  if (!m) return '#FFF4EB';
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const num = parseInt(h, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  const mix = (c: number) => Math.round(c + (255 - c) * weight);
  return `#${((mix(r) << 16) | (mix(g) << 8) | mix(b)).toString(16).padStart(6, '0')}`;
}

function readCachedVendors(): PublicVendorProfile[] {
  try {
    if (typeof window === 'undefined') return [];
    const raw = sessionStorage.getItem(VENDORS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as PublicVendorProfile[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

interface PlatformContextValue {
  platform: PlatformSettings;
  vendors: PublicVendorProfile[];
  vendorsLoading: boolean;
  /** Public SaaS pricing/landing/demo configuration (GET /api/public/pricing). */
  saasPublic: PublicPricingPayload | null;
  setPlatform: (next: PlatformSettings) => void;
  refreshPlatform: () => Promise<void>;
  refreshVendors: () => Promise<void>;
}

const PlatformContext = createContext<PlatformContextValue>({
  platform: DEFAULT_PLATFORM,
  vendors: [],
  vendorsLoading: true,
  saasPublic: null,
  setPlatform: () => {},
  refreshPlatform: async () => {},
  refreshVendors: async () => {},
});

export function PlatformProvider({ children }: { children: React.ReactNode }) {
  const [platform, setPlatformState] = useState<PlatformSettings>(readCachedPlatform);
  const [vendors, setVendorsState] = useState<PublicVendorProfile[]>(readCachedVendors);
  const [vendorsLoading, setVendorsLoading] = useState<boolean>(() => readCachedVendors().length === 0);
  const [saasPublic, setSaasPublic] = useState<PublicPricingPayload | null>(null);

  const setPlatform = useCallback((next: PlatformSettings) => {
    setPlatformState(next);
    try {
      if (typeof window !== 'undefined') {
        sessionStorage.setItem(PLATFORM_STORAGE_KEY, JSON.stringify(next));
      }
    } catch {
      // ignore quota errors
    }
  }, []);

  const refreshPlatform = useCallback(async () => {
    try {
      const res = await fetch(apiUrl('/api/public/platform'));
      if (res.ok) {
        const data = await res.json();
        if (data.platformSettings) setPlatform(data.platformSettings);
      }
    } catch {
      // ignore offline fallback
    }
  }, [setPlatform]);

  const refreshVendors = useCallback(async () => {
    try {
      const res = await fetch(apiUrl('/api/public/vendors'));
      if (res.ok) {
        const data = await res.json();
        const nextList: PublicVendorProfile[] = Array.isArray(data.vendors) ? data.vendors : [];
        setVendorsState(nextList);
        try {
          if (typeof window !== 'undefined') {
            sessionStorage.setItem(VENDORS_STORAGE_KEY, JSON.stringify(nextList));
          }
        } catch {
          // ignore quota errors
        }
      }
    } catch {
      // ignore offline fallback
    } finally {
      setVendorsLoading(false);
    }
  }, []);

  const refreshSaasPublic = useCallback(async () => {
    try {
      const res = await fetch(apiUrl('/api/public/pricing'));
      if (res.ok) {
        const data = (await res.json()) as PublicPricingPayload;
        setSaasPublic(data);
      }
    } catch {
      // Pricing section simply stays hidden on failure — non-fatal.
    }
  }, []);

  useEffect(() => {
    void Promise.all([refreshPlatform(), refreshVendors(), refreshSaasPublic()]);
  }, [refreshPlatform, refreshVendors, refreshSaasPublic]);

  // Sync platform theme colors to global CSS variables used across the public site & dashboards
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement.style;
    const primary = platform.primaryColor || '#F97316';
    const secondary = platform.secondaryColor || '#EA580C';
    root.setProperty('--tc-primary', primary);
    root.setProperty('--tc-secondary', secondary);
    root.setProperty('--tc-primary-soft', mixHexWithWhite(primary, 0.92));
  }, [platform.primaryColor, platform.secondaryColor]);

  useWebSocket(['public:platform'], (evt) => {
    if (evt.type === 'platform:updated' && evt.payload) {
      setPlatform(evt.payload as PlatformSettings);
    } else if (evt.type === 'vendor:created' || evt.type === 'vendor:updated') {
      void refreshVendors();
    }
  });

  const value = useMemo(
    () => ({ platform, vendors, vendorsLoading, saasPublic, setPlatform, refreshPlatform, refreshVendors }),
    [platform, vendors, vendorsLoading, saasPublic, setPlatform, refreshPlatform, refreshVendors]
  );

  return (
    <PlatformContext.Provider value={value}>
      {children}
    </PlatformContext.Provider>
  );
}

export function usePlatform(): PlatformContextValue {
  return useContext(PlatformContext);
}
