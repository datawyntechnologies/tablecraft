import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useWebSocket } from '../hooks/useWebSocket';
import type {
  Bill,
  Campaign,
  Customer,
  DiningTable,
  MenuItem,
  NotificationLog,
  NotificationTemplate,
  Order,
  Vendor,
  VendorSubscriptionSummary,
} from '../shared/types';

export interface OrderAlertEvent {
  order: Order;
  receivedAt: number;
}

interface VendorWorkspaceValue {
  vendor: Vendor | null;
  subscription: VendorSubscriptionSummary | null;
  tables: DiningTable[];
  menuItems: MenuItem[];
  orders: Order[];
  bills: Bill[];
  customers: Customer[];
  templates: NotificationTemplate[];
  logs: NotificationLog[];
  campaigns: Campaign[];
  loading: boolean;
  /** True once the given bootstrap module has been fetched at least once. */
  isModuleReady: (key: VendorModuleKey) => boolean;
  /** Fetch any not-yet-loaded bootstrap modules in a single request.
   *  Safe to call on every render/mount — already-loaded keys are skipped. */
  ensureModules: (...keys: VendorModuleKey[]) => Promise<void>;
  audioEnabled: boolean;
  setAudioEnabled: (v: boolean) => void;
  testSoundAlert: () => void;
  latestOrderAlert: OrderAlertEvent | null;
  dismissOrderAlert: () => void;
  reload: () => Promise<void>;
}

const VendorWorkspaceContext = createContext<VendorWorkspaceValue | null>(null);

const MAX_ORDERS_IN_MEMORY = 300;
const MAX_BILLS_IN_MEMORY = 250;
const MAX_LOGS_IN_MEMORY = 150;
const SOUND_PREF_KEY = 'tc_vendor_sound_alert';

/** Bootstrap module keys — must match the server's `modules` query values. */
export type VendorModuleKey = 'orders' | 'tables' | 'menu' | 'bills' | 'customers' | 'comms';
/** Modules fetched on initial load: layout badge (orders) + tables (tiny,
 *  shared by orders/POS/QR/overview). Everything else is lazy. */
const INITIAL_MODULES: VendorModuleKey[] = ['orders', 'tables'];

interface BootstrapResponse {
  vendor: Vendor;
  tables?: DiningTable[];
  menuItems?: MenuItem[];
  orders?: Order[];
  bills?: Bill[];
  customers?: Customer[];
  templates?: NotificationTemplate[];
  logs?: NotificationLog[];
  campaigns?: Campaign[];
  subscription?: VendorSubscriptionSummary;
}

let sharedAudioCtx: AudioContext | null = null;
let lastChimeAt = 0;

function getAudioContext(): AudioContext | null {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioCtx();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function unlockVendorAudio(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
}

function scheduleBellNotes(ctx: AudioContext): void {
  const t0 = ctx.currentTime + 0.01;
  const notes = [
    { freq: 880, start: 0, dur: 0.16, peak: 0.22 },
    { freq: 1174.66, start: 0.14, dur: 0.18, peak: 0.24 },
    { freq: 1318.5, start: 0.29, dur: 0.28, peak: 0.22 },
  ];

  for (const n of notes) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(n.freq, t0 + n.start);
    gain.gain.setValueAtTime(0.001, t0 + n.start);
    gain.gain.linearRampToValueAtTime(n.peak, t0 + n.start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + n.start + n.dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0 + n.start);
    osc.stop(t0 + n.start + n.dur + 0.02);
  }
}

function playChime(force = false): void {
  try {
    const now = Date.now();
    if (!force && now - lastChimeAt < 900) return;
    lastChimeAt = now;

    const ctx = getAudioContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      ctx
        .resume()
        .then(() => {
          scheduleBellNotes(ctx);
        })
        .catch(() => {});
    } else {
      scheduleBellNotes(ctx);
    }
  } catch {
    // ignore browser audio restriction
  }
}

export function VendorWorkspaceProvider({ children }: { children: React.ReactNode }) {
  const { user, vendor: authVendor, setVendorState, apiFetch, token } = useAuth();
  const [vendor, setVendor] = useState<Vendor | null>(authVendor);
  const [subscription, setSubscription] = useState<VendorSubscriptionSummary | null>(null);
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [bills, setBills] = useState<Bill[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [templates, setTemplates] = useState<NotificationTemplate[]>([]);
  const [logs, setLogs] = useState<NotificationLog[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadedModules, setLoadedModules] = useState<ReadonlySet<VendorModuleKey>>(
    () => new Set()
  );
  const inflightModulesRef = useRef<Set<VendorModuleKey>>(new Set());
  // Synchronously-tracked keys already fetched (or in-flight) this session.
  // Mirrors loadedModules but updates immediately, closing the gap between
  // fetch completion and the setLoadedModules re-render that could otherwise
  // allow a duplicate bootstrap request.
  const fetchedModulesRef = useRef<Set<VendorModuleKey>>(new Set());
  const [latestOrderAlert, setLatestOrderAlert] = useState<OrderAlertEvent | null>(null);
  const alertTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [audioEnabled, setAudioEnabledState] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(SOUND_PREF_KEY);
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const audioRef = useRef(audioEnabled);
  audioRef.current = audioEnabled;

  const setAudioEnabled = useCallback((next: boolean) => {
    setAudioEnabledState(next);
    audioRef.current = next;
    try {
      localStorage.setItem(SOUND_PREF_KEY, next ? '1' : '0');
    } catch {
      // ignore storage error
    }
    if (next) {
      unlockVendorAudio();
      playChime(true);
    }
  }, []);

  const testSoundAlert = useCallback(() => {
    unlockVendorAudio();
    playChime(true);
  }, []);

  const dismissOrderAlert = useCallback(() => {
    if (alertTimerRef.current) {
      clearTimeout(alertTimerRef.current);
      alertTimerRef.current = null;
    }
    setLatestOrderAlert(null);
  }, []);

  // Unlock browser AudioContext automatically on first user gesture anywhere in dashboard
  useEffect(() => {
    const unlock = () => {
      unlockVendorAudio();
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // Micro-batch buffers for high-concurrency order/CRM/bill/log bursts
  const pendingOrdersRef = useRef<Map<string, Order>>(new Map());
  const pendingBillsRef = useRef<Map<string, Bill>>(new Map());
  const pendingCustomersRef = useRef<Map<string, Customer>>(new Map());
  const pendingLogsRef = useRef<Map<string, NotificationLog>>(new Map());
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flushPendingWsUpdates = useCallback(() => {
    flushTimerRef.current = null;

    if (pendingOrdersRef.current.size > 0) {
      const batch = new Map(pendingOrdersRef.current);
      pendingOrdersRef.current.clear();
      setOrders((prev) => {
        const merged = new Map<string, Order>();
        for (const o of prev) {
          merged.set(o.id, batch.get(o.id) || o);
          batch.delete(o.id);
        }
        const newOnes = Array.from(batch.values()).sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
        return [...newOnes, ...Array.from(merged.values())].slice(0, MAX_ORDERS_IN_MEMORY);
      });
    }

    if (pendingBillsRef.current.size > 0) {
      const batch = new Map(pendingBillsRef.current);
      pendingBillsRef.current.clear();
      setBills((prev) => {
        const next: Bill[] = [];
        for (const b of batch.values()) {
          if (!prev.some((existing) => existing.id === b.id)) next.push(b);
        }
        return [...next, ...prev].slice(0, MAX_BILLS_IN_MEMORY);
      });
    }

    if (pendingCustomersRef.current.size > 0) {
      const batch = new Map(pendingCustomersRef.current);
      pendingCustomersRef.current.clear();
      setCustomers((prev) => {
        const merged = new Map<string, Customer>();
        for (const c of prev) {
          merged.set(c.id, batch.get(c.id) || c);
          batch.delete(c.id);
        }
        for (const c of batch.values()) {
          merged.set(c.id, c);
        }
        return Array.from(merged.values()).sort((a, b) => b.totalSpend - a.totalSpend);
      });
    }

    if (pendingLogsRef.current.size > 0) {
      const batch = new Map(pendingLogsRef.current);
      pendingLogsRef.current.clear();
      setLogs((prev) => {
        const next: NotificationLog[] = [];
        for (const l of batch.values()) {
          if (!prev.some((existing) => existing.id === l.id)) next.push(l);
        }
        return [...next, ...prev].slice(0, MAX_LOGS_IN_MEMORY);
      });
    }
  }, []);

  const scheduleFlush = useCallback(() => {
    if (flushTimerRef.current) return;
    flushTimerRef.current = setTimeout(flushPendingWsUpdates, 100);
  }, [flushPendingWsUpdates]);

  useEffect(() => {
    return () => {
      if (flushTimerRef.current) clearTimeout(flushTimerRef.current);
      if (alertTimerRef.current) clearTimeout(alertTimerRef.current);
    };
  }, []);

  /** Merge a bootstrap (sub)response into workspace state. Only keys present
   *  in the payload are touched, so partial module responses never wipe
   *  already-loaded collections. */
  const applyBootstrapData = useCallback((data: BootstrapResponse) => {
    if (data.vendor) {
      setVendor(data.vendor);
      setVendorState(data.vendor);
    }
    if (data.subscription !== undefined) setSubscription(data.subscription || null);
    if (data.tables !== undefined) setTables(data.tables);
    if (data.menuItems !== undefined) setMenuItems(data.menuItems);
    if (data.orders !== undefined) setOrders(data.orders.slice(0, MAX_ORDERS_IN_MEMORY));
    if (data.bills !== undefined) setBills(data.bills.slice(0, MAX_BILLS_IN_MEMORY));
    if (data.customers !== undefined) setCustomers(data.customers);
    if (data.templates !== undefined) setTemplates(data.templates);
    if (data.logs !== undefined) setLogs(data.logs.slice(0, MAX_LOGS_IN_MEMORY));
    if (data.campaigns !== undefined) setCampaigns(data.campaigns);
  }, [setVendorState]);

  const markModulesLoaded = useCallback((keys: VendorModuleKey[]) => {
    setLoadedModules((prev) => {
      const next = new Set(prev);
      for (const k of keys) next.add(k);
      return next;
    });
  }, []);

  const fetchBootstrapModules = useCallback(
    async (keys: VendorModuleKey[]) => {
      const unique = Array.from(new Set(keys));
      if (unique.length === 0) return;
      const qs = unique.map(encodeURIComponent).join(',');
      for (const k of unique) fetchedModulesRef.current.add(k);
      try {
        const data = await apiFetch<BootstrapResponse>(`/api/vendor/bootstrap?modules=${qs}`);
        applyBootstrapData(data);
        markModulesLoaded(unique);
      } catch (err) {
        for (const k of unique) fetchedModulesRef.current.delete(k);
        throw err;
      }
    },
    [apiFetch, applyBootstrapData, markModulesLoaded]
  );

  const ensureModules = useCallback(
    async (...keys: VendorModuleKey[]) => {
      if (!user || user.role !== 'vendor') return;
      const missing = keys.filter(
        (k) =>
          !fetchedModulesRef.current.has(k) &&
          !inflightModulesRef.current.has(k)
      );
      if (missing.length === 0) return;
      for (const k of missing) inflightModulesRef.current.add(k);
      try {
        await fetchBootstrapModules(missing);
      } finally {
        for (const k of missing) inflightModulesRef.current.delete(k);
      }
    },
    [user, loadedModules, fetchBootstrapModules]
  );

  const isModuleReady = useCallback(
    (key: VendorModuleKey) => loadedModules.has(key),
    [loadedModules]
  );

  const reload = useCallback(async () => {
    if (!user || user.role !== 'vendor') return;
    // Refresh only the modules already loaded — never pulls collections the
    // current session hasn't needed. Falls back to the initial pack.
    const keys =
      loadedModules.size > 0
        ? Array.from(loadedModules)
        : INITIAL_MODULES;
    try {
      await fetchBootstrapModules(keys);
    } finally {
      setLoading(false);
    }
  }, [user, loadedModules, fetchBootstrapModules]);

  useEffect(() => {
    void ensureModules(...INITIAL_MODULES)
      .catch(() => {
        // Initial pack failure: pages render empty states; WS/polling still live.
      })
      .finally(() => setLoading(false));
  }, [ensureModules]);

  const rooms = useMemo(() => (user?.vendorId ? [`vendor:${user.vendorId}`] : []), [user?.vendorId]);

  useWebSocket(rooms, (evt) => {
    switch (evt.type) {
      case 'vendor:updated': {
        const nextV = evt.payload as Vendor;
        setVendor(nextV);
        setVendorState(nextV);
        break;
      }
      case 'order:created': {
        const ord = evt.payload as Order;
        pendingOrdersRef.current.set(ord.id, ord);
        scheduleFlush();
        if (audioRef.current) playChime(false);
        setLatestOrderAlert({ order: ord, receivedAt: Date.now() });
        if (alertTimerRef.current) clearTimeout(alertTimerRef.current);
        alertTimerRef.current = setTimeout(() => {
          setLatestOrderAlert(null);
        }, 10_000);
        break;
      }
      case 'order:updated': {
        const ord = evt.payload as Order;
        pendingOrdersRef.current.set(ord.id, ord);
        scheduleFlush();
        break;
      }
      case 'order:deleted': {
        const p = evt.payload as { orderId?: string };
        const id = evt.orderId || p.orderId;
        if (id) {
          pendingOrdersRef.current.delete(id);
          setOrders((prev) => prev.filter((o) => o.id !== id));
        }
        break;
      }
      case 'table:updated': {
        const payload = evt.payload as DiningTable | { deletedId?: string };
        if ('deletedId' in payload && payload.deletedId) {
          setTables((prev) => prev.filter((t) => t.id !== payload.deletedId));
        } else {
          const tbl = payload as DiningTable;
          setTables((prev) => {
            const exists = prev.some((t) => t.id === tbl.id);
            return exists ? prev.map((t) => (t.id === tbl.id ? tbl : t)) : [...prev, tbl];
          });
        }
        break;
      }
      case 'menu:updated': {
        const p = evt.payload as { action: string; item?: MenuItem; itemId?: string };
        if (p.action === 'created' && p.item) {
          setMenuItems((prev) => (prev.some((m) => m.id === p.item!.id) ? prev : [p.item!, ...prev]));
        } else if (p.action === 'updated' && p.item) {
          setMenuItems((prev) => prev.map((m) => (m.id === p.item!.id ? p.item! : m)));
        } else if (p.action === 'deleted' && p.itemId) {
          setMenuItems((prev) => prev.filter((m) => m.id !== p.itemId));
        }
        break;
      }
      case 'bill:created': {
        const bill = evt.payload as Bill;
        pendingBillsRef.current.set(bill.id, bill);
        scheduleFlush();
        break;
      }
      case 'bill:deleted': {
        const p = evt.payload as { billIds?: string[] };
        if (p.billIds && p.billIds.length > 0) {
          const ids = new Set(p.billIds);
          setBills((prev) => prev.filter((b) => !ids.has(b.id)));
        }
        break;
      }
      case 'crm:updated': {
        const cust = evt.payload as Customer;
        pendingCustomersRef.current.set(cust.id, cust);
        scheduleFlush();
        break;
      }
      case 'crm:deleted': {
        const p = evt.payload as { customerId?: string };
        if (p.customerId) {
          setCustomers((prev) => prev.filter((c) => c.id !== p.customerId));
        }
        break;
      }
      case 'notification:logged': {
        const log = evt.payload as NotificationLog;
        pendingLogsRef.current.set(log.id, log);
        scheduleFlush();
        break;
      }
      case 'campaign:created': {
        const camp = evt.payload as Campaign;
        setCampaigns((prev) => (prev.some((c) => c.id === camp.id) ? prev : [camp, ...prev]));
        break;
      }
    }
  }, () => token);

  const value = useMemo<VendorWorkspaceValue>(
    () => ({
      vendor,
      subscription,
      tables,
      menuItems,
      orders,
      bills,
      customers,
      templates,
      logs,
      campaigns,
      loading,
      isModuleReady,
      ensureModules,
      audioEnabled,
      setAudioEnabled,
      testSoundAlert,
      latestOrderAlert,
      dismissOrderAlert,
      reload,
    }),
    [
      vendor,
      subscription,
      tables,
      menuItems,
      orders,
      bills,
      customers,
      templates,
      logs,
      campaigns,
      loading,
      isModuleReady,
      ensureModules,
      audioEnabled,
      setAudioEnabled,
      testSoundAlert,
      latestOrderAlert,
      dismissOrderAlert,
      reload,
    ]
  );

  return (
    <VendorWorkspaceContext.Provider value={value}>
      {children}
    </VendorWorkspaceContext.Provider>
  );
}

export function useVendorWorkspace(): VendorWorkspaceValue {
  const ctx = useContext(VendorWorkspaceContext);
  if (!ctx) {
    throw new Error('useVendorWorkspace must be used inside VendorWorkspaceProvider');
  }
  return ctx;
}
