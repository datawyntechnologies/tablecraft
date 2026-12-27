import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { apiUrl } from '../api';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Banknote,
  Bell,
  Bike,
  Check,
  CheckCircle2,
  ChefHat,
  ChevronRight,
  ClipboardList,
  Clock,
  Copy,
  CreditCard,
  Home,
  LayoutGrid,
  MapPin,
  MessageSquare,
  Minus,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Smartphone,
  Star,
  Store,
  Tag,
  TicketPercent,
  Trash2,
  Truck,
  Utensils,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { BrandMark, DishVisual } from '../components/BrandMark';
import { ComboItemsList } from '../components/ComboItemsList';
import { OfferPopupModal } from '../components/OfferPopupModal';
import type { PublicComboInfo } from '../components/PublicProductModal';
import { SeoHead } from '../components/SeoHead';
import { useWebSocket } from '../hooks/useWebSocket';
import { optimizedImageUrl } from '../shared/image';
import type {
  Bill,
  DietaryType,
  MenuItem,
  MenuModifier,
  Order,
  OrderComboComponent,
  OrderStatus,
  OrderType,
  PaymentIntentResponse,
  PublicVendorProfile,
  PublicOffer,
  PublicOfferStatus,
  CustomerOfferHistoryItem,
  ReviewSummary,
  SpecialOffer,
} from '../shared/types';

interface PublicTableOption {
  id: string;
  number: string;
  label: string;
  zone: string;
}

/** Resolved name/price for combo components — includes combo-only products
 *  that are intentionally absent from the public `menuItems` list. */
interface ComboPartInfo {
  name: string;
  price: number | null;
  available: boolean;
}

interface CartItem {
  key: string;
  dish: MenuItem;
  qty: number;
  modifiers: MenuModifier[];
  notes: string;
}

function getTrackerSteps(orderType?: OrderType): { key: OrderStatus; label: string; subtitle: string }[] {
  if (orderType === 'delivery') {
    return [
      { key: 'placed', label: 'Order Placed', subtitle: 'Confirmed with restaurant' },
      { key: 'preparing', label: 'Preparing Your Food', subtitle: 'Freshly cooked & packed' },
      { key: 'ready', label: 'Out for Delivery', subtitle: 'Rider is on the way' },
      { key: 'completed', label: 'Delivered', subtitle: 'Enjoy your meal' },
    ];
  }
  if (orderType === 'takeaway') {
    return [
      { key: 'placed', label: 'Order Placed', subtitle: 'Sent to kitchen queue' },
      { key: 'preparing', label: 'Preparing Your Food', subtitle: 'Packing your takeaway' },
      { key: 'ready', label: 'Ready for Pickup', subtitle: 'Collect at pickup counter' },
      { key: 'completed', label: 'Picked Up', subtitle: 'Thank you for visiting' },
    ];
  }
  return [
    { key: 'placed', label: 'Order Placed', subtitle: 'Sent directly to kitchen' },
    { key: 'preparing', label: 'Preparing Your Food', subtitle: 'Chefs are firing your dishes' },
    { key: 'ready', label: 'Ready / Served', subtitle: 'Arriving at your table' },
    { key: 'completed', label: 'Completed', subtitle: 'Thank you for dining with us' },
  ];
}

const ORDER_STATUS_META: Record<OrderStatus, { label: string; badge: string }> = {
  placed: { label: 'Order Placed', badge: 'bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-200' },
  preparing: { label: 'Preparing', badge: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300' },
  ready: { label: 'Ready', badge: 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300' },
  completed: { label: 'Completed', badge: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300' },
  cancelled: { label: 'Cancelled', badge: 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300' },
};

function DietarySquare({ dietary }: { dietary: DietaryType }) {
  const isNonVeg = dietary === 'non_veg';
  const color = isNonVeg ? '#DC2626' : '#16A34A';
  return (
    <span
      title={
        dietary === 'veg'
          ? 'Vegetarian'
          : dietary === 'non_veg'
            ? 'Non-Vegetarian'
            : dietary === 'vegan'
              ? 'Vegan'
              : 'Gluten Free'
      }
      className="inline-flex items-center justify-center w-4 h-4 rounded-[3px] border bg-white/95 dark:bg-stone-950/95 shrink-0"
      style={{ borderColor: color }}
    >
      <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: color }} />
    </span>
  );
}

interface PublicReview {
  id: string;
  customerName: string;
  rating: number;
  message: string;
  vendorReply?: string;
  createdAt: string;
}

type StorefrontCacheEntry = {
  vendor: PublicVendorProfile;
  menuItems: MenuItem[];
  comboParts: Record<string, ComboPartInfo>;
  tables: PublicTableOption[];
  reviews: PublicReview[];
  reviewSummary: ReviewSummary;
};

const storefrontMemoryCache = new Map<string, StorefrontCacheEntry>();

const LazyPaymentGatewayModal = React.lazy(() =>
  import('../components/PaymentGatewayModal').then((m) => ({ default: m.PaymentGatewayModal }))
);
const LazyPublicProductModal = React.lazy(() =>
  import('../components/PublicProductModal').then((m) => ({ default: m.PublicProductModal }))
);

export default function PublicQrMenuPage() {
  const { vendorSlug = '' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const tableQueryParam = searchParams.get('table')?.trim() || '';
  const initialTable = tableQueryParam ? tableQueryParam.toUpperCase() : 'T1';
  const orderParam = searchParams.get('order') || '';
  const modeParam = searchParams.get('mode') as OrderType | null;
  const promoParam = searchParams.get('promo') || '';

  // Prerendered shell bootstrap: the server inlines the public storefront
  // payload into /r/:slug HTML so the menu can paint before the client-side
  // API waterfall finishes. loadStorefront still refetches in the background.
  const bootStorefront = (
    window as unknown as {
      __TC_STOREFRONT__?: { slug?: string; data?: StorefrontCacheEntry };
    }
  ).__TC_STOREFRONT__;
  if (
    bootStorefront?.data &&
    bootStorefront.slug === vendorSlug.toLowerCase() &&
    !storefrontMemoryCache.has(vendorSlug.toLowerCase())
  ) {
    storefrontMemoryCache.set(vendorSlug.toLowerCase(), bootStorefront.data);
  }

  const cachedStorefront = storefrontMemoryCache.get(vendorSlug.toLowerCase());
  const [vendor, setVendor] = useState<PublicVendorProfile | null>(cachedStorefront?.vendor || null);
  const [menuItems, setMenuItems] = useState<MenuItem[]>(cachedStorefront?.menuItems || []);
  const [comboParts, setComboParts] = useState<Record<string, ComboPartInfo>>(
    cachedStorefront?.comboParts || {}
  );
  const [tables, setTables] = useState<PublicTableOption[]>(cachedStorefront?.tables || []);
  const [reviews, setReviews] = useState<PublicReview[]>(cachedStorefront?.reviews || []);
  const [reviewSummary, setReviewSummary] = useState<ReviewSummary>(
    cachedStorefront?.reviewSummary || { average: 0, count: 0 }
  );
  const [loading, setLoading] = useState(!cachedStorefront);
  const [notFoundError, setNotFoundError] = useState('');
  const [showSplash, setShowSplash] = useState(!cachedStorefront);

  // Filters
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState('All');
  const [dietaryFilter, setDietaryFilter] = useState<'all' | DietaryType>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'single' | 'combo'>('all');
  const [detailDish, setDetailDish] = useState<MenuItem | null>(null);
  const [showMobileFilterBar, setShowMobileFilterBar] = useState(false);
  const [catDrawerOpen, setCatDrawerOpen] = useState(false);
  const reduceMotion = useReducedMotion();
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Order Mode (Dine-In, Takeaway, Delivery) & Payment Mode (Cash, Card, UPI)
  const [orderType, setOrderType] = useState<OrderType>(
    modeParam === 'takeaway' || modeParam === 'delivery' ? modeParam : 'dine_in'
  );
  const [selectedTableNumber, setSelectedTableNumber] = useState(initialTable);
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'card' | 'upi'>('upi');

  // Offers & Offer Popup
  const [appliedPromoCode, setAppliedPromoCode] = useState(promoParam.toUpperCase());
  const [manualPromoInput, setManualPromoInput] = useState(promoParam.toUpperCase());
  const [promoFeedback, setPromoFeedback] = useState('');
  const [offerPopupOpen, setOfferPopupOpen] = useState(false);
  // Offers sheet — bell/Offer pill/Offers tab open a list of every active
  // offer where the guest claims a code by copying it.
  const [offersOpen, setOffersOpen] = useState(false);
  const [copiedOfferCode, setCopiedOfferCode] = useState('');
  // Server-computed per-offer usage for the current guest — drives the bell
  // badge so redeemed/exhausted offers stop counting as "new".
  const [offerStatuses, setOfferStatuses] = useState<PublicOfferStatus[]>([]);
  // Offer Center payload — full offer cards + this guest's redemption history,
  // fetched lazily when the sheet opens (identity = session + guest details).
  const [offerCenterOffers, setOfferCenterOffers] = useState<PublicOffer[]>([]);
  const [offerCenterHistory, setOfferCenterHistory] = useState<CustomerOfferHistoryItem[]>([]);
  const [offerCenterLoading, setOfferCenterLoading] = useState(false);
  const [offerCenterLoaded, setOfferCenterLoaded] = useState(false);
  const [offerCenterError, setOfferCenterError] = useState('');
  const [offerToast, setOfferToast] = useState('');
  const offerToastTimer = useRef<number>(0);

  // Cart & Checkout
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [expandedCartKey, setExpandedCartKey] = useState<string | null>(null);
  const [customerName, setCustomerName] = useState(() =>
    typeof window !== 'undefined' ? sessionStorage.getItem('tc_guest_name') || '' : ''
  );
  const [customerPhone, setCustomerPhone] = useState(() =>
    typeof window !== 'undefined' ? sessionStorage.getItem('tc_guest_phone') || '' : ''
  );
  const [customerEmail, setCustomerEmail] = useState(() =>
    typeof window !== 'undefined' ? sessionStorage.getItem('tc_guest_email') || '' : ''
  );
  const [placingOrder, setPlacingOrder] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const [gatewayIntent, setGatewayIntent] = useState<PaymentIntentResponse | null>(null);
  const [gatewayModalOpen, setGatewayModalOpen] = useState(false);
  // Lazy-mounted overlays: chunks load on first open, stay mounted afterwards
  // so enter/exit animations behave exactly as before.
  const [payModalMounted, setPayModalMounted] = useState(false);
  const [productModalMounted, setProductModalMounted] = useState(false);
  useEffect(() => {
    if (gatewayModalOpen) setPayModalMounted(true);
  }, [gatewayModalOpen]);
  useEffect(() => {
    if (detailDish) setProductModalMounted(true);
  }, [detailDish]);

  // Active Live Order Tracker
  const [trackedOrder, setTrackedOrder] = useState<Order | null>(null);
  const [ratingStars, setRatingStars] = useState(0);
  const [ratingText, setRatingText] = useState('');
  const [ratingBusy, setRatingBusy] = useState(false);
  const [ratingError, setRatingError] = useState('');
  const [ratingDone, setRatingDone] = useState(false);

  // Standalone feedback form (lands as pending in vendor dashboard)
  const [fbName, setFbName] = useState('');
  const [fbRating, setFbRating] = useState(0);
  const [fbMessage, setFbMessage] = useState('');
  const [fbPhone, setFbPhone] = useState('');
  const [fbBusy, setFbBusy] = useState(false);
  const [fbError, setFbError] = useState('');
  const [fbDone, setFbDone] = useState(false);
  const [fbDoneOrderId, setFbDoneOrderId] = useState<string | null>(null);

  // Customer-initiated order cancellation
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelDetails, setCancelDetails] = useState('');
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelError, setCancelError] = useState('');

  // Persistent customer session & "My Orders" recovery. The session token is
  // server-issued, vendor-scoped, and survives browser restarts via
  // localStorage (the API is cross-origin, so a header carries it; an
  // HttpOnly cookie is also set for same-origin deployments).
  const customerSessionKey = `tc_cs_${vendorSlug.toLowerCase()}`;
  const trackTokensKey = `tc_tracks_${vendorSlug.toLowerCase()}`;
  const sessionTokenRef = useRef('');
  // Single-flight guard: exactly one session bootstrap request per page load,
  // shared by the mount effect and order placement, so concurrent first-time
  // requests can never mint competing sessions in this browser.
  const sessionPromiseRef = useRef<Promise<void> | null>(null);
  const [myOrders, setMyOrders] = useState<Order[]>([]);
  const [myOrdersOpen, setMyOrdersOpen] = useState(false);
  const [myOrdersLoading, setMyOrdersLoading] = useState(false);
  const [myOrdersError, setMyOrdersError] = useState('');

  // Sync URL query params (table, mode, promo) whenever a Table QR is scanned/navigated
  useEffect(() => {
    if (tableQueryParam) {
      const normalized = tableQueryParam.toUpperCase();
      const matched = tables.find((t) => t.number.toUpperCase() === normalized);
      setSelectedTableNumber(matched ? matched.number : normalized);
      if (!modeParam || modeParam === 'dine_in') {
        setOrderType('dine_in');
      }
    } else if (tables.length > 0 && !tables.some((t) => t.number === selectedTableNumber)) {
      setSelectedTableNumber(tables[0].number);
    }
    if (modeParam === 'dine_in' || modeParam === 'takeaway' || modeParam === 'delivery') {
      setOrderType(modeParam);
    }
    if (promoParam) {
      setAppliedPromoCode(promoParam.toUpperCase());
      setManualPromoInput(promoParam.toUpperCase());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tableQueryParam, modeParam, promoParam, tables]);

  const loadStorefront = useCallback(async () => {
    try {
      const res = await fetch(apiUrl(`/api/public/vendors/${encodeURIComponent(vendorSlug)}`));
      const data = await res.json();
      if (!res.ok) {
        setNotFoundError(data.error || 'Restaurant not found.');
        return;
      }
      const nextMenu = data.menuItems || [];
      const nextComboParts = (data.comboParts || {}) as Record<string, ComboPartInfo>;
      const nextTables = data.tables || [];
      const nextReviews = data.reviews || [];
      const nextSummary = data.reviewSummary || { average: 0, count: 0 };
      setVendor(data.vendor);
      setMenuItems(nextMenu);
      setComboParts(nextComboParts);
      setTables(nextTables);
      setReviews(nextReviews);
      setReviewSummary(nextSummary);
      if (data.vendor) {
        storefrontMemoryCache.set(vendorSlug.toLowerCase(), {
          vendor: data.vendor,
          menuItems: nextMenu,
          comboParts: nextComboParts,
          tables: nextTables,
          reviews: nextReviews,
          reviewSummary: nextSummary,
        });
      }

      const ot = data.vendor?.settings?.orderTypes;
      if (ot) {
        setOrderType((cur) => {
          if (cur === 'dine_in' && ot.dineIn) return 'dine_in';
          if (cur === 'takeaway' && ot.takeaway) return 'takeaway';
          if (cur === 'delivery' && ot.delivery) return 'delivery';
          if (ot.dineIn) return 'dine_in';
          if (ot.takeaway) return 'takeaway';
          return 'delivery';
        });
      }

      const pm = data.vendor?.settings?.paymentMethods;
      if (pm) {
        setPaymentMethod((cur) => {
          if (cur === 'upi' && pm.upi) return 'upi';
          if (cur === 'card' && pm.card) return 'card';
          if (cur === 'cash' && pm.cash) return 'cash';
          if (pm.upi) return 'upi';
          if (pm.card) return 'card';
          return 'cash';
        });
      }
    } catch {
      setNotFoundError('Unable to load menu.');
    } finally {
      setLoading(false);
    }
  }, [vendorSlug]);

  useEffect(() => {
    loadStorefront();
  }, [loadStorefront]);

  // Fetch per-offer usage status for the guest identity stored in
  // sessionStorage — the bell badge only counts offers still redeemable.
  const loadOfferStatuses = useCallback(async () => {
    if (!vendorSlug) return;
    try {
      const name = sessionStorage.getItem('tc_guest_name');
      const phone = sessionStorage.getItem('tc_guest_phone');
      const email = sessionStorage.getItem('tc_guest_email');
      const res = await fetch(
        apiUrl(`/api/public/vendors/${encodeURIComponent(vendorSlug)}/offer-statuses`),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...sessionHeaders() },
          credentials: 'include',
          body: JSON.stringify({
            name: name || undefined,
            phone: phone || undefined,
            email: email || undefined,
          }),
        }
      );
      if (!res.ok) return;
      const data = (await res.json()) as { statuses?: PublicOfferStatus[] };
      setOfferStatuses(data.statuses || []);
    } catch {
      // Badge is decorative — silently keep the previous count on failure.
    }
  }, [vendorSlug]);

  useEffect(() => {
    void loadOfferStatuses();
  }, [loadOfferStatuses, vendor?.id]);

  useEffect(() => {
    if (!vendor) return;
    const timer = setTimeout(() => setShowSplash(false), 150);
    return () => clearTimeout(timer);
  }, [vendor]);

  // Timed dwell + interaction trigger for offer popup
  useEffect(() => {
    const popupCfg = vendor?.settings.offerPopup;
    if (!vendor || !popupCfg?.enabled) return;
    const sessionKey = `tc_popup_shown_${vendor.slug}`;
    if (typeof window !== 'undefined' && sessionStorage.getItem(sessionKey)) return;

    const minDelayMs = Math.max(10, popupCfg.delaySeconds || 10) * 1000;
    let timerDone = false;
    let userInteracted = false;

    const tryOpen = () => {
      if (!timerDone || !userInteracted) return;
      if (typeof window !== 'undefined') {
        if (sessionStorage.getItem(sessionKey)) return;
        sessionStorage.setItem(sessionKey, '1');
      }
      setOfferPopupOpen(true);
    };

    const timer = setTimeout(() => {
      timerDone = true;
      tryOpen();
    }, minDelayMs);

    const markIntent = () => {
      userInteracted = true;
      tryOpen();
    };

    window.addEventListener('scroll', markIntent, { passive: true, once: true });
    window.addEventListener('pointerdown', markIntent, { passive: true, once: true });

    return () => {
      clearTimeout(timer);
      window.removeEventListener('scroll', markIntent);
      window.removeEventListener('pointerdown', markIntent);
    };
  }, [vendor]);

  const persistSessionToken = (token?: string) => {
    if (!token) return;
    sessionTokenRef.current = token;
    try {
      localStorage.setItem(customerSessionKey, token);
    } catch {
      /* storage unavailable */
    }
  };

  const sessionHeaders = (): Record<string, string> => {
    const headers: Record<string, string> = {};
    if (sessionTokenRef.current) headers['x-customer-session'] = sessionTokenRef.current;
    return headers;
  };

  // Fetch this customer's orders for the "My Orders" sheet.
  const loadMyOrders = useCallback(
    async (showLoading = true) => {
      if (!vendorSlug) return;
      if (showLoading) {
        setMyOrdersLoading(true);
        setMyOrdersError('');
      }
      try {
        const res = await fetch(
          apiUrl(`/api/public/vendors/${encodeURIComponent(vendorSlug)}/orders`),
          { headers: sessionHeaders(), credentials: 'include' }
        );
        const data = (await res.json().catch(() => ({}))) as { orders?: Order[]; error?: string };
        if (res.status === 401) {
          setMyOrders([]);
          return;
        }
        if (!res.ok) throw new Error(data.error || 'Could not load your orders.');
        setMyOrders(data.orders || []);
      } catch (err) {
        setMyOrdersError((err as Error).message || 'Could not load your orders.');
      } finally {
        if (showLoading) setMyOrdersLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [vendorSlug]
  );

  // Create or recover the persistent customer session, then silently prefetch
  // this customer's orders so "My Orders" is instant when opened. Deduped via
  // sessionPromiseRef — order placement awaits the same promise.
  const ensureCustomerSession = useCallback(() => {
    if (!sessionPromiseRef.current) {
      sessionPromiseRef.current = (async () => {
        try {
          const stored =
            typeof window !== 'undefined' ? localStorage.getItem(customerSessionKey) || '' : '';
          const headers: Record<string, string> = { 'Content-Type': 'application/json' };
          if (stored) headers['x-customer-session'] = stored;
          const res = await fetch(
            apiUrl(`/api/public/vendors/${encodeURIComponent(vendorSlug)}/session`),
            { method: 'POST', headers, credentials: 'include', body: '{}' }
          );
          const data = (await res.json().catch(() => ({}))) as { token?: string };
          const token = data.token || (res.ok ? stored : '');
          // A token minted by order placement always wins over a slower
          // bootstrap response — the browser converges on one session.
          if (token && !sessionTokenRef.current) {
            persistSessionToken(token);
          }
          void loadMyOrders(false);
        } catch {
          /* session bootstrap is best-effort; ordering still works without it */
        }
      })();
    }
    return sessionPromiseRef.current;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vendorSlug, customerSessionKey, loadMyOrders]);

  useEffect(() => {
    if (vendor) void ensureCustomerSession();
  }, [vendor?.id, ensureCustomerSession]);

  // ---- Offer Center ----
  const showOfferToast = useCallback((msg: string) => {
    setOfferToast(msg);
    window.clearTimeout(offerToastTimer.current);
    offerToastTimer.current = window.setTimeout(() => setOfferToast(''), 2600);
  }, []);

  const guestIdentityBody = useCallback(() => {
    const name = sessionStorage.getItem('tc_guest_name');
    const phone = sessionStorage.getItem('tc_guest_phone');
    const email = sessionStorage.getItem('tc_guest_email');
    return {
      name: name || undefined,
      phone: phone || undefined,
      email: email || undefined,
    };
  }, []);

  const loadOfferCenter = useCallback(async () => {
    if (!vendorSlug) return;
    setOfferCenterLoading(true);
    setOfferCenterError('');
    try {
      const res = await fetch(
        apiUrl(`/api/public/vendors/${encodeURIComponent(vendorSlug)}/offers`),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...sessionHeaders() },
          credentials: 'include',
          body: JSON.stringify(guestIdentityBody()),
        }
      );
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'Could not load offers.');
      }
      const data = (await res.json()) as {
        offers?: PublicOffer[];
        history?: CustomerOfferHistoryItem[];
      };
      setOfferCenterOffers(data.offers || []);
      setOfferCenterHistory(data.history || []);
      setOfferCenterLoaded(true);
    } catch (err) {
      setOfferCenterError((err as Error).message || 'Could not load offers.');
    } finally {
      setOfferCenterLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vendorSlug, guestIdentityBody]);

  const openOffers = useCallback(() => {
    setOffersOpen(true);
    // Ensure the persistent session exists so claims/statuses resolve to the
    // same identity used at checkout.
    void ensureCustomerSession().then(() => loadOfferCenter());
  }, [ensureCustomerSession, loadOfferCenter]);

  // Record an offer claim server-side (Offer Center "saved" state + vendor
  // claim analytics). Claiming never consumes a redemption slot.
  const recordOfferClaim = useCallback(
    async (code: string) => {
      try {
        await fetch(
          apiUrl(`/api/public/vendors/${encodeURIComponent(vendorSlug)}/offers/claim`),
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...sessionHeaders() },
            credentials: 'include',
            body: JSON.stringify({
              code,
              name: customerName.trim() || undefined,
              phone: customerPhone.trim() || undefined,
              email: customerEmail.trim() || undefined,
            }),
          }
        );
      } catch {
        /* claim is best-effort — checkout validation remains authoritative */
      }
      void loadOfferCenter();
      void loadOfferStatuses();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [vendorSlug, customerName, customerPhone, customerEmail, loadOfferCenter, loadOfferStatuses]
  );

  // Copy a coupon code AND record the claim server-side.
  const claimAndCopyOffer = useCallback(
    async (offer: { code: string }) => {
      await copyOfferCode(offer.code);
      showOfferToast('Coupon code copied successfully!');
      await recordOfferClaim(offer.code);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [recordOfferClaim, showOfferToast]
  );

  // Secure cross-device recovery: /r/:slug?track=<token> resolves a single
  // order through its tracking token, then normalizes to ?order=<id>.
  const trackParam = searchParams.get('track') || '';
  useEffect(() => {
    if (!trackParam || !/^tkt_[A-Za-z0-9_-]{20,64}$/.test(trackParam)) return;
    let cancelled = false;
    fetch(apiUrl(`/api/public/orders/track/${encodeURIComponent(trackParam)}`), {
      credentials: 'include',
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled || !d?.order) return;
        setTrackedOrder(d.order as Order);
        setSearchParams(
          {
            ...(orderType === 'dine_in' ? { table: selectedTableNumber, mode: 'dine_in' } : { mode: orderType }),
            order: (d.order as Order).id,
          },
          { replace: true }
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackParam]);

  const openMyOrders = () => {
    setMyOrdersOpen(true);
    void loadMyOrders();
  };

  const viewMyOrder = (order: Order) => {
    setTrackedOrder(order);
    setSearchParams({
      ...(orderType === 'dine_in' ? { table: selectedTableNumber, mode: 'dine_in' } : { mode: orderType }),
      order: order.id,
    });
    setMyOrdersOpen(false);
    setTimeout(() => {
      document.getElementById('live-order-tracker')?.scrollIntoView({ behavior: 'smooth' });
    }, 150);
  };

  const trackTokenFor = (orderId: string): string => {
    try {
      const map = JSON.parse(localStorage.getItem(trackTokensKey) || '{}') as Record<string, string>;
      return map[orderId] || '';
    } catch {
      return '';
    }
  };

  const copyTrackLink = async (orderId: string) => {
    const token = trackTokenFor(orderId);
    if (!token || !vendor) return;
    const url = `${window.location.origin}/r/${vendor.slug}?track=${encodeURIComponent(token)}`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      /* clipboard unavailable */
    }
  };

  useEffect(() => {
    if (!orderParam) return;
    const headers: Record<string, string> = {};
    if (sessionTokenRef.current) headers['x-customer-session'] = sessionTokenRef.current;
    fetch(apiUrl(`/api/public/orders/${encodeURIComponent(orderParam)}`), {
      headers,
      credentials: 'include',
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.order) setTrackedOrder(d.order);
      })
      .catch(() => { });
  }, [orderParam]);

  const wsRooms = useMemo(() => {
    const r = [`public:${vendorSlug}`];
    if (trackedOrder?.id) r.push(`order:${trackedOrder.id}`);
    // Live status updates for every order in "My Orders" (capped to keep the
    // room list small; the list itself is capped server-side at 50).
    for (const o of myOrders.slice(0, 8)) {
      if (o.id !== trackedOrder?.id) r.push(`order:${o.id}`);
    }
    return r;
  }, [vendorSlug, trackedOrder?.id, myOrders]);

  useWebSocket(wsRooms, (evt) => {
    if (evt.type === 'vendor:updated') {
      const updated = evt.payload as {
        id: string;
        slug: string;
        status: 'active' | 'suspended';
        settings: PublicVendorProfile['settings'];
        entitlements: {
          whatsappAlerts: boolean;
          emailAlerts: boolean;
          collectPhone?: boolean;
          collectEmail?: boolean;
        };
      };
      setVendor({
        id: updated.id,
        slug: updated.slug,
        status: updated.status,
        settings: updated.settings,
        activeChannels: {
          whatsapp: Boolean(updated.entitlements.whatsappAlerts && updated.settings.vendorWhatsappEnabled),
          email: Boolean(updated.entitlements.emailAlerts && updated.settings.vendorEmailEnabled),
          adminWhatsappEnabled: updated.entitlements.whatsappAlerts,
          adminEmailEnabled: updated.entitlements.emailAlerts,
          collectPhone: updated.entitlements.collectPhone === true || updated.entitlements.whatsappAlerts,
          collectEmail: updated.entitlements.collectEmail === true || updated.entitlements.emailAlerts,
        },
      });
    } else if (evt.type === 'menu:updated' || evt.type === 'review:updated') {
      loadStorefront();
    } else if (evt.type === 'order:updated') {
      const updated = evt.payload as Order;
      if (trackedOrder && evt.orderId === trackedOrder.id) {
        setTrackedOrder(updated);
      }
      setMyOrders((prev) => prev.map((o) => (o.id === evt.orderId ? updated : o)));
    } else if (evt.type === 'order:deleted' && evt.orderId) {
      setMyOrders((prev) => prev.filter((o) => o.id !== evt.orderId));
      if (trackedOrder?.id === evt.orderId) setTrackedOrder(null);
    }
  });

  // Build circular categories with dish thumbnails matching the visual mockups
  const categoryTiles = useMemo(() => {
    const dishCats = Array.from(new Set(menuItems.map((m) => m.category)));
    const orderedSaved = (vendor?.settings.menuCategories || []).filter((c) =>
      dishCats.includes(c)
    );
    const remaining = dishCats.filter((c) => !orderedSaved.includes(c));
    const uniqueCats = [...orderedSaved, ...remaining];
    const firstImg = menuItems.find((m) => m.imageUrl)?.imageUrl || vendor?.settings.heroBannerUrl || '';
    return [
      { name: 'All', imageUrl: firstImg },
      ...uniqueCats.map((cat) => {
        const match = menuItems.find((m) => m.category === cat && m.imageUrl);
        return { name: cat, imageUrl: match?.imageUrl || firstImg };
      }),
    ];
  }, [menuItems, vendor?.settings.heroBannerUrl, vendor?.settings.menuCategories]);

  // While a modal overlay (offer popup, cart, product/payment sheets, splash)
  // is open, taps/Escape belong to that modal — they must not also dismiss
  // the category panel.
  const modalOverlayOpen = Boolean(
    showSplash || detailDish || offerPopupOpen || cartOpen || gatewayModalOpen
  );

  // Close the compact category panel on Escape or on any pointer-down outside
  // the panel/toggle. The panel stays open while the customer keeps filtering.
  useEffect(() => {
    if (!catDrawerOpen || modalOverlayOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCatDrawerOpen(false);
    };
    const onPointerDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest('[data-cat-panel], [data-cat-toggle]')) return;
      setCatDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [catDrawerOpen, modalOverlayOpen]);

  const selectCategory = useCallback(
    (name: string) => {
      setActiveCategory(name);
      document
        .getElementById('menu-catalog')
        ?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    },
    [reduceMotion]
  );

  const filteredDishes = useMemo(() => {
    return menuItems.filter((item) => {
      const catOk = activeCategory === 'All' || item.category === activeCategory;
      const dietOk = dietaryFilter === 'all' || item.dietary === dietaryFilter;
      const typeOk = typeFilter === 'all' || (item.productType || 'single') === typeFilter;
      const q = search.trim().toLowerCase();
      const qOk =
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q);
      return catOk && dietOk && typeOk && qOk;
    });
  }, [menuItems, activeCategory, dietaryFilter, typeFilter, search]);

  // Resolve a combo's components for display. Components may be combo-only
  // products, which never appear in `menuItems` — those resolve via the
  // server-provided `comboParts` lookup instead.
  const comboComponentsFor = useCallback(
    (dish: MenuItem): OrderComboComponent[] =>
      (dish.comboItems || []).map((c) => {
        const m = menuItems.find((x) => x.id === c.menuItemId);
        const p = comboParts[c.menuItemId];
        return {
          menuItemId: c.menuItemId,
          name: m?.name || p?.name || 'Item',
          qty: c.qty,
          unitPrice: m?.price ?? p?.price ?? null,
        };
      }),
    [menuItems, comboParts]
  );

  const comboInfoFor = useCallback(
    (dish: MenuItem): PublicComboInfo | null => {
      if ((dish.productType || 'single') !== 'combo') return null;
      const parts = comboComponentsFor(dish);
      if (parts.length === 0) return null;
      // "Original" value is only shown when every component has an individual
      // price — otherwise we must not display misleading savings.
      const allPriced = parts.every((p) => p.unitPrice != null);
      const original = allPriced ? parts.reduce((s, p) => s + (p.unitPrice ?? 0) * p.qty, 0) : null;
      // A combo is only orderable while every component is still on the menu
      // and available — mirrors the server-side snapshot validation.
      const unavailable = (dish.comboItems || []).some((c) => {
        const m = menuItems.find((x) => x.id === c.menuItemId);
        if (m) {
          return m.available === false || (m.productType || 'single') === 'combo';
        }
        const p = comboParts[c.menuItemId];
        return !p || p.available === false;
      });
      return {
        parts,
        original,
        savings: original != null ? Math.max(0, original - (dish.price ?? 0)) : 0,
        unavailable,
      };
    },
    [comboComponentsFor, menuItems, comboParts]
  );

  const isDishOrderable = useCallback(
    (dish: MenuItem) => {
      if (!dish.available) return false;
      const combo = comboInfoFor(dish);
      return !(combo && combo.unavailable);
    },
    [comboInfoFor]
  );

  const addToCart = (dish: MenuItem) => {
    if (!isDishOrderable(dish)) return;
    setCart((prev) => {
      const existing = prev.find((c) => c.dish.id === dish.id && c.modifiers.length === 0 && !c.notes);
      if (existing) {
        return prev.map((c) => (c.key === existing.key ? { ...c, qty: c.qty + 1 } : c));
      }
      const key = `${dish.id}::${Date.now().toString(36)}::${Math.random().toString(36).slice(2, 5)}`;
      return [...prev, { key, dish, qty: 1, modifiers: [], notes: '' }];
    });
  };

  // Adds a dish with an explicit quantity and pre-selected modifiers — used by
  // the product detail modal. Merges into an identical existing line when one
  // exists (same dish + same modifier set + no notes).
  const addToCartWithOptions = (dish: MenuItem, qty: number, modifiers: MenuModifier[]) => {
    if (!isDishOrderable(dish)) return;
    const safeQty = Math.max(1, Math.min(20, Math.floor(qty) || 1));
    setCart((prev) => {
      const modIds = new Set(modifiers.map((m) => m.id));
      const existing = prev.find(
        (c) =>
          c.dish.id === dish.id &&
          !c.notes &&
          c.modifiers.length === modifiers.length &&
          c.modifiers.every((m) => modIds.has(m.id))
      );
      if (existing) {
        return prev.map((c) =>
          c.key === existing.key ? { ...c, qty: Math.min(99, c.qty + safeQty) } : c
        );
      }
      const key = `${dish.id}::${Date.now().toString(36)}::${Math.random().toString(36).slice(2, 5)}`;
      return [...prev, { key, dish, qty: safeQty, modifiers: [...modifiers], notes: '' }];
    });
  };

  const getDishQtyInCart = (dishId: string) =>
    cart.filter((c) => c.dish.id === dishId).reduce((sum, c) => sum + c.qty, 0);

  const incrementDishQty = (dish: MenuItem) => {
    addToCart(dish);
  };

  const decrementDishQty = (dishId: string) => {
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.dish.id === dishId);
      if (idx === -1) return prev;
      return prev
        .map((c, i) => (i === idx ? { ...c, qty: c.qty - 1 } : c))
        .filter((c) => c.qty > 0);
    });
  };

  const removeCartItemByKey = (cartKey: string) => {
    setCart((prev) => prev.filter((c) => c.key !== cartKey));
  };

  const toggleCartItemModifier = (cartKey: string, mod: MenuModifier) => {
    setCart((prev) =>
      prev.map((c) => {
        if (c.key !== cartKey) return c;
        const exists = c.modifiers.some((m) => m.id === mod.id);
        return {
          ...c,
          modifiers: exists ? c.modifiers.filter((m) => m.id !== mod.id) : [...c.modifiers, mod],
        };
      })
    );
  };

  const updateCartItemNotes = (cartKey: string, notes: string) => {
    setCart((prev) => prev.map((c) => (c.key === cartKey ? { ...c, notes } : c)));
  };

  const activeOffers: SpecialOffer[] = useMemo(
    () => (vendor?.settings.specialOffers || []).filter((o) => o.active),
    [vendor?.settings.specialOffers]
  );

  // Offers the current guest can still redeem — drives the bell badge so a
  // used-up offer stops counting as unread/new.
  const usableOfferCount = useMemo(() => {
    if (offerStatuses.length === 0) {
      return activeOffers.length + (vendor?.settings.offerPopup?.enabled ? 1 : 0);
    }
    return offerStatuses.filter(
      (s) =>
        s.active &&
        (s.customerRemaining === undefined || s.customerRemaining > 0) &&
        (s.totalRemaining === undefined || s.totalRemaining > 0)
    ).length;
  }, [offerStatuses, activeOffers.length, vendor?.settings.offerPopup?.enabled]);

  const allPromoPool = useMemo(() => {
    const list: {
      code: string;
      discountType: 'percent' | 'flat';
      discountValue: number;
      minOrder: number;
      maxDiscount?: number;
      title: string;
    }[] = [...activeOffers];
    const pop = vendor?.settings.offerPopup;
    if (pop?.enabled && pop.code) {
      if (!list.some((o) => o.code.toUpperCase() === pop.code.toUpperCase())) {
        list.push({
          code: pop.code,
          discountType: pop.discountType,
          discountValue: pop.discountValue,
          minOrder: pop.minOrder,
          maxDiscount: pop.maxDiscount,
          title: pop.title,
        });
      }
    }
    return list;
  }, [activeOffers, vendor?.settings.offerPopup]);

  // Unified list for the offers sheet: every active offer plus the
  // promotional popup offer (when enabled and it has a code).
  const sheetOffers = useMemo(() => {
    const list: SpecialOffer[] = [...activeOffers];
    const pop = vendor?.settings.offerPopup;
    if (pop?.enabled && pop.code && !list.some((o) => o.code.toUpperCase() === pop.code.toUpperCase())) {
      list.unshift({
        id: 'popup-offer',
        title: pop.title || 'Special Offer',
        subtitle: pop.description || '',
        code: pop.code,
        discountType: pop.discountType,
        discountValue: pop.discountValue,
        minOrder: pop.minOrder,
        maxDiscount: pop.maxDiscount,
        perCustomerLimit: pop.perCustomerLimit,
        totalLimit: pop.totalLimit,
        maxClaims: pop.maxClaims,
        startsAt: pop.startsAt,
        expiresAt: pop.expiresAt,
        accentColor: undefined,
        imageUrl: pop.imageUrl || undefined,
        active: true,
      });
    }
    return list;
  }, [activeOffers, vendor?.settings.offerPopup]);

  const copyOfferCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      // Clipboard API unavailable (insecure context) — select fallback.
      const ta = document.createElement('textarea');
      ta.value = code;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
      } catch {
        /* ignore */
      }
      ta.remove();
    }
    setCopiedOfferCode(code);
    window.setTimeout(() => setCopiedOfferCode(''), 2000);
  };

  // ---- Offer Center view model ----
  // Server payload when loaded; otherwise the locally-known active offers so
  // the sheet still works if the offers endpoint is unreachable.
  const offerCenterItems = useMemo<PublicOffer[]>(() => {
    if (offerCenterLoaded) return offerCenterOffers;
    return sheetOffers.map((o) => ({
      code: o.code,
      title: o.title,
      description: o.subtitle || undefined,
      discountType: o.discountType,
      discountValue: o.discountValue,
      minOrder: o.minOrder || 0,
      maxDiscount: o.maxDiscount,
      perCustomerLimit: o.perCustomerLimit,
      totalLimit: o.totalLimit,
      maxClaims: o.maxClaims,
      startsAt: o.startsAt,
      expiresAt: o.expiresAt,
      totalUsed: 0,
      customerUsed: 0,
      claimed: false,
      state: 'available' as const,
    }));
  }, [offerCenterLoaded, offerCenterOffers, sheetOffers]);

  const ocAvailable = offerCenterItems.filter((o) => o.state === 'available');
  const ocClaimed = offerCenterItems.filter((o) => o.state === 'claimed');
  const ocUsed = offerCenterItems.filter((o) => o.state === 'used');
  const ocExpired = offerCenterItems.filter(
    (o) => o.state === 'expired' || o.state === 'fully_redeemed' || o.state === 'scheduled'
  );
  // History entries whose offer is no longer in the pool (deleted/disabled).
  const ocUsedCodes = new Set(ocUsed.map((o) => o.code.toUpperCase()));
  const ocExtraHistory = offerCenterHistory.filter(
    (h) => !ocUsedCodes.has((h.code || '').toUpperCase())
  );

  const fmtOfferDate = (iso?: string) => {
    if (!iso) return '';
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
      ? ''
      : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  };

  const offerStateChip = (o: PublicOffer) => {
    const map: Record<string, { label: string; cls: string }> = {
      available: { label: 'Available', cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300' },
      claimed: { label: 'Claimed', cls: 'bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300' },
      used: { label: 'Already Used', cls: 'bg-stone-100 text-stone-500 dark:bg-stone-800 dark:text-stone-400' },
      expired: { label: 'Expired', cls: 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300' },
      fully_redeemed: { label: 'Fully Redeemed', cls: 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300' },
      scheduled: { label: 'Coming Soon', cls: 'bg-stone-100 text-stone-500 dark:bg-stone-800 dark:text-stone-400' },
    };
    const chip = map[o.state] || map.available;
    return (
      <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold ${chip.cls}`}>
        {chip.label}
      </span>
    );
  };

  const renderOfferCenterCard = (o: PublicOffer) => {
    const usable = o.state === 'available' || o.state === 'claimed';
    const isApplied = appliedPromoCode.toUpperCase() === o.code.toUpperCase();
    const isCopied = copiedOfferCode === o.code;
    return (
      <div
        key={`${o.code}-${o.state}`}
        className={`rounded-2xl border p-3.5 bg-white dark:bg-[#1C1917] space-y-3 ${
          isApplied
            ? 'border-emerald-500 ring-1 ring-emerald-500/30'
            : usable
              ? 'border-stone-200/80 dark:border-stone-800'
              : 'border-stone-200/60 dark:border-stone-800/60 opacity-80'
        }`}
      >
        <div className="flex items-start gap-3 min-w-0">
          <div
            className="w-11 h-11 rounded-xl text-white flex items-center justify-center shrink-0 font-mono text-xs font-bold"
            style={{ backgroundColor: primary }}
          >
            <TicketPercent className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
              <p className="font-display text-sm font-bold text-stone-950 dark:text-white truncate">
                {o.title}
              </p>
              {offerStateChip(o)}
            </div>
            {o.description && (
              <p className="text-[11px] text-stone-500 dark:text-stone-400 line-clamp-2 mt-0.5">
                {o.description}
              </p>
            )}
            <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-1">
              {o.discountType === 'percent' ? `${o.discountValue}% off` : `${cur}${o.discountValue} off`}
              {o.maxDiscount && o.maxDiscount > 0 ? ` · up to ${cur}${o.maxDiscount}` : ''}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-stone-500 dark:text-stone-400">
          {o.minOrder > 0 && (
            <p>
              Min Order: <span className="font-semibold text-stone-700 dark:text-stone-200">{cur}{o.minOrder}</span>
            </p>
          )}
          {o.expiresAt && (
            <p>
              Valid Until: <span className="font-semibold text-stone-700 dark:text-stone-200">{fmtOfferDate(o.expiresAt)}</span>
            </p>
          )}
          {o.totalRemaining !== undefined && (
            <p>
              Remaining: <span className="font-semibold text-stone-700 dark:text-stone-200">{o.totalRemaining}</span>
              {o.totalLimit !== undefined ? ` of ${o.totalLimit}` : ''}
            </p>
          )}
          {o.perCustomerLimit !== undefined && o.customerRemaining !== undefined && (
            <p>
              Your uses left: <span className="font-semibold text-stone-700 dark:text-stone-200">{o.customerRemaining}</span>
              {' '}of {o.perCustomerLimit}
            </p>
          )}
          {o.claims !== undefined && (
            <p>
              Claimed by: <span className="font-semibold text-stone-700 dark:text-stone-200">{o.claims}</span>
              {o.remainingClaims !== undefined ? ` · ${o.remainingClaims} left` : ''}
            </p>
          )}
        </div>

        {!usable && o.reason && (
          <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/10 rounded-lg px-2.5 py-1.5">
            {o.reason}
          </p>
        )}

        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0 py-2 px-3 rounded-xl bg-[#FAF6F0] dark:bg-stone-800/80 border border-dashed border-stone-300 dark:border-stone-700 text-center">
            <span className="font-mono font-bold tracking-wider text-sm text-stone-950 dark:text-white">
              {o.code}
            </span>
          </div>
          <button
            type="button"
            disabled={!usable}
            onClick={() => void claimAndCopyOffer(o)}
            className={`inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold transition-colors shrink-0 ${
              isCopied
                ? 'bg-emerald-600 text-white'
                : usable
                  ? 'bg-[#FAF6F0] dark:bg-stone-800 text-stone-900 dark:text-stone-100 hover:bg-stone-200 dark:hover:bg-stone-700 cursor-pointer'
                  : 'bg-stone-100 dark:bg-stone-800/60 text-stone-400 cursor-not-allowed'
            }`}
          >
            {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {isCopied ? 'Copied' : 'Copy Coupon'}
          </button>
          {usable && (
            <button
              type="button"
              onClick={() => {
                if (isApplied) {
                  setAppliedPromoCode('');
                  setManualPromoInput('');
                  setPromoFeedback('');
                } else {
                  applyPromoCode(o.code);
                }
                setOffersOpen(false);
              }}
              className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors shrink-0 ${
                isApplied ? 'bg-emerald-600 text-white' : 'text-white'
              }`}
              style={isApplied ? undefined : { backgroundColor: primary }}
            >
              {isApplied ? 'Applied' : 'Apply'}
            </button>
          )}
        </div>
      </div>
    );
  };

  const otConfig = vendor?.settings.orderTypes || {
    dineIn: true,
    takeaway: true,
    delivery: true,
    deliveryFee: 40,
    freeDeliveryAbove: 600,
    estimatedPickupMins: 15,
    estimatedDeliveryMins: 35,
  };

  const pmConfig = vendor?.settings.paymentMethods || {
    cash: true,
    card: true,
    upi: true,
    upiId: '',
  };

  const cartCount = cart.reduce((s, c) => s + c.qty, 0);
  const cartSubtotal = cart.reduce(
    (s, c) => s + ((c.dish.price ?? 0) + c.modifiers.reduce((ms, m) => ms + m.price, 0)) * c.qty,
    0
  );

  const matchedOffer = useMemo(
    () => allPromoPool.find((o) => o.code.toUpperCase() === appliedPromoCode.toUpperCase()),
    [allPromoPool, appliedPromoCode]
  );

  const promoEligible = matchedOffer ? cartSubtotal >= matchedOffer.minOrder : false;
  const discountAmount =
    matchedOffer && promoEligible
      ? (() => {
          const raw =
            matchedOffer.discountType === 'percent'
              ? (cartSubtotal * matchedOffer.discountValue) / 100
              : Math.min(cartSubtotal, matchedOffer.discountValue);
          const capped =
            matchedOffer.maxDiscount && matchedOffer.maxDiscount > 0
              ? Math.min(raw, matchedOffer.maxDiscount)
              : raw;
          return Number(capped.toFixed(2));
        })()
      : 0;

  const taxableSubtotal = Math.max(0, cartSubtotal - discountAmount);
  const taxPct = vendor?.settings.taxPercentage ?? 5;
  const cartTax = Number(((taxableSubtotal * taxPct) / 100).toFixed(2));
  const deliveryFee =
    orderType === 'delivery' && cartCount > 0
      ? otConfig.freeDeliveryAbove > 0 && cartSubtotal >= otConfig.freeDeliveryAbove
        ? 0
        : otConfig.deliveryFee
      : 0;
  const cartTotal = Number((taxableSubtotal + cartTax + deliveryFee).toFixed(2));

  const applyPromoCode = async (code: string) => {
    const clean = code.trim().toUpperCase();
    if (!clean) return;
    const found = allPromoPool.find((o) => o.code.toUpperCase() === clean);
    if (!found) {
      setPromoFeedback(`Promo code "${clean}" is not valid for this restaurant.`);
      return;
    }
    setAppliedPromoCode(clean);
    setManualPromoInput(clean);
    // Server-side validation covers validity windows, per-customer and total
    // redemption limits — the local pool only knows the raw discount config.
    try {
      const res = await fetch(
        apiUrl(`/api/public/vendors/${encodeURIComponent(vendorSlug)}/offers/validate`),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...sessionHeaders() },
          credentials: 'include',
          body: JSON.stringify({
            code: clean,
            subtotal: cartSubtotal,
            name: customerName.trim() || undefined,
            phone: customerPhone.trim() || undefined,
            email: customerEmail.trim() || undefined,
          }),
        }
      );
      const v = (await res.json().catch(() => ({}))) as {
        valid?: boolean;
        reason?: string;
        discountAmount?: number;
      };
      if (!res.ok || v.valid === false) {
        setAppliedPromoCode('');
        setManualPromoInput('');
        setPromoFeedback(v.reason || `Promo code "${clean}" is not valid for this restaurant.`);
        void loadOfferStatuses();
        return;
      }
      setPromoFeedback(
        cartSubtotal >= found.minOrder
          ? `Offer ${clean} applied!`
          : `Offer ${clean} saved — add ${vendor?.settings.currencySymbol || '₹'}${(found.minOrder - cartSubtotal).toFixed(0)} more to unlock.`
      );
    } catch {
      setPromoFeedback(
        cartSubtotal >= found.minOrder
          ? `Offer ${clean} applied!`
          : `Offer ${clean} saved — add ${vendor?.settings.currencySymbol || '₹'}${(found.minOrder - cartSubtotal).toFixed(0)} more to unlock.`
      );
    }
  };

  useEffect(() => {
    setRatingStars(0);
    setRatingText('');
    setRatingError('');
    setRatingDone(false);
    setCancelOpen(false);
    setCancelReason('');
    setCancelDetails('');
    setCancelError('');
  }, [trackedOrder?.id]);

  const submitOrderRating = async () => {
    if (!trackedOrder || ratingStars < 1 || ratingBusy) return;
    setRatingBusy(true);
    setRatingError('');
    try {
      const res = await fetch(
        apiUrl(`/api/public/orders/${encodeURIComponent(trackedOrder.id)}/rating`),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...sessionHeaders() },
          credentials: 'include',
          body: JSON.stringify({ rating: ratingStars, review: ratingText.trim() || undefined }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setRatingError((data as { error?: string }).error || 'Could not submit rating. Please try again.');
        return;
      }
      if ((data as { order?: Order }).order) {
        setTrackedOrder((data as { order: Order }).order);
      }
      setRatingDone(true);
    } catch {
      setRatingError('Network error. Please try again.');
    } finally {
      setRatingBusy(false);
    }
  };

  const submitFeedback = async () => {
    if (!vendor || fbRating < 1 || fbBusy || trackedOrder?.status !== 'completed') return;
    setFbBusy(true);
    setFbError('');
    try {
      const res = await fetch(apiUrl(`/api/public/vendors/${encodeURIComponent(vendor.slug)}/reviews`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: fbName.trim(),
          rating: fbRating,
          message: fbMessage.trim(),
          phone: fbPhone.trim() || undefined,
          orderId: trackedOrder.id,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFbError((data as { error?: string }).error || 'Could not submit feedback. Please try again.');
        return;
      }
      setFbDone(true);
      setFbDoneOrderId(trackedOrder.id);
      setFbName('');
      setFbRating(0);
      setFbMessage('');
      setFbPhone('');
    } catch {
      setFbError('Network error. Please try again.');
    } finally {
      setFbBusy(false);
    }
  };

  // Reviews are only accepted for a completed, not-yet-reviewed order.
  const reviewEligible =
    trackedOrder?.status === 'completed' &&
    !trackedOrder.rating &&
    trackedOrder.id !== fbDoneOrderId;

  const CANCEL_REASONS = [
    'Changed my mind',
    'Ordered by mistake',
    'Waiting too long',
    'Delivery address issue',
    'Payment issue',
    'Other',
  ];

  const submitOrderCancellation = async () => {
    if (!trackedOrder || !cancelReason || cancelBusy) return;
    setCancelBusy(true);
    setCancelError('');
    try {
      const res = await fetch(
        apiUrl(`/api/public/orders/${encodeURIComponent(trackedOrder.id)}/cancel`),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...sessionHeaders() },
          credentials: 'include',
          body: JSON.stringify({
            reason: cancelReason,
            details: cancelDetails.trim() || undefined,
          }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as { order?: Order; error?: string };
      if (!res.ok) {
        setCancelError(data.error || 'Could not cancel order. Please try again.');
        return;
      }
      if (data.order) {
        setTrackedOrder(data.order);
      }
      // Cancellation releases the offer slot — refresh badge counts.
      void loadOfferStatuses();
      setCancelOpen(false);
    } catch {
      setCancelError('Network error. Please try again.');
    } finally {
      setCancelBusy(false);
    }
  };

  const finalizeCheckoutSuccess = (order: Order, trackingToken?: string) => {
    setTrackedOrder(order);
    // Keep the per-order tracking token so the customer can recover this
    // order on another device via a secure link (never the order id alone).
    if (trackingToken) {
      try {
        const map = JSON.parse(localStorage.getItem(trackTokensKey) || '{}') as Record<string, string>;
        map[order.id] = trackingToken;
        localStorage.setItem(trackTokensKey, JSON.stringify(map));
      } catch {
        /* storage unavailable */
      }
    }
    if (typeof window !== 'undefined') {
      if (customerName.trim()) sessionStorage.setItem('tc_guest_name', customerName.trim());
      if (customerPhone.trim()) sessionStorage.setItem('tc_guest_phone', customerPhone.trim());
      if (customerEmail.trim()) sessionStorage.setItem('tc_guest_email', customerEmail.trim());
    }
    // Redemption consumed — refresh badge counts without a page reload.
    void loadOfferStatuses();
    // Surface the new order in "My Orders" immediately.
    setMyOrders((prev) => [order, ...prev.filter((o) => o.id !== order.id)]);
    setSearchParams({
      ...(orderType === 'dine_in' ? { table: selectedTableNumber, mode: 'dine_in' } : { mode: orderType }),
      order: order.id,
    });
    setCart([]);
    setCartOpen(false);
    setGatewayModalOpen(false);
    setGatewayIntent(null);
    setTimeout(() => {
      document.getElementById('live-order-tracker')?.scrollIntoView({ behavior: 'smooth' });
    }, 150);
  };

  const placeOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vendor || cart.length === 0) return;
    if (orderType === 'delivery' && !deliveryAddress.trim()) {
      setCheckoutError('Please enter your delivery address.');
      return;
    }
    setCheckoutError('');
    setPlacingOrder(true);
    // Ensure the persistent customer session exists before submitting so the
    // order is linked server-side and concurrent first-time requests share
    // one session promise instead of racing.
    await ensureCustomerSession();
    const orderPayload = {
      orderType,
      tableNumber: orderType === 'dine_in' ? selectedTableNumber : undefined,
      deliveryAddress: orderType === 'delivery' ? deliveryAddress.trim() : undefined,
      paymentMethod,
      promoCode: promoEligible ? appliedPromoCode : undefined,
      customerName,
      customerPhone: vendor.activeChannels.collectPhone ? customerPhone.trim() || undefined : undefined,
      customerEmail: vendor.activeChannels.collectEmail ? customerEmail.trim() || undefined : undefined,
      items: cart.map((c) => ({
        menuItemId: c.dish.id,
        qty: c.qty,
        modifierIds: c.modifiers.map((m) => m.id),
        notes: c.notes,
      })),
    };

    try {
      if (paymentMethod === 'upi' || paymentMethod === 'card') {
        const res = await fetch(apiUrl(`/api/public/vendors/${encodeURIComponent(vendor.slug)}/payment-intent`), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...sessionHeaders() },
          credentials: 'include',
          body: JSON.stringify(orderPayload),
        });
        const intentData = (await res.json()) as PaymentIntentResponse & { error?: string; sessionToken?: string };
        if (!res.ok) {
          throw new Error(intentData.error || 'Could not start payment gateway.');
        }
        persistSessionToken(intentData.sessionToken);
        setGatewayIntent(intentData);
        setGatewayModalOpen(true);
        return;
      }

      const res = await fetch(apiUrl(`/api/public/vendors/${encodeURIComponent(vendor.slug)}/orders`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...sessionHeaders() },
        credentials: 'include',
        body: JSON.stringify(orderPayload),
      });
      const data = (await res.json()) as { order?: Order; bill?: Bill | null; trackingToken?: string; sessionToken?: string; error?: string };
      if (!res.ok || !data.order) {
        throw new Error(data.error || 'Could not place order.');
      }
      persistSessionToken(data.sessionToken);
      finalizeCheckoutSuccess(data.order, data.trackingToken);
    } catch (err) {
      setCheckoutError((err as Error).message);
    } finally {
      setPlacingOrder(false);
    }
  };

  // Restaurant Schema.org JSON-LD for SEO
  const restaurantStructuredData = useMemo(() => {
    if (!vendor) return null;
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const currencyCode =
      vendor.settings.currencySymbol === '$' ? 'USD' : vendor.settings.currencySymbol === '€' ? 'EUR' : 'INR';
    return {
      '@context': 'https://schema.org',
      '@type': 'Restaurant',
      name: vendor.settings.restaurantName,
      description: vendor.settings.seo?.metaDescription || vendor.settings.tagline,
      servesCuisine: vendor.settings.cuisineType,
      telephone: vendor.settings.phone,
      email: vendor.settings.supportEmail,
      address: {
        '@type': 'PostalAddress',
        streetAddress: vendor.settings.address,
      },
      openingHours: vendor.settings.openingHours,
      url: `${origin}/r/${vendor.slug}`,
      image: vendor.settings.heroBannerUrl.startsWith('/')
        ? `${origin}${vendor.settings.heroBannerUrl}`
        : vendor.settings.heroBannerUrl,
      paymentAccepted: [
        pmConfig.cash ? 'Cash' : '',
        pmConfig.card ? 'Credit Card' : '',
        pmConfig.upi ? 'UPI' : '',
      ]
        .filter(Boolean)
        .join(', '),
      hasMenu: {
        '@type': 'Menu',
        hasMenuItem: menuItems.slice(0, 20).map((m) => ({
          '@type': 'MenuItem',
          name: m.name,
          description: m.description,
          offers: {
            '@type': 'Offer',
            price: String(m.price ?? ''),
            priceCurrency: currencyCode,
          },
        })),
      },
    };
  }, [vendor, menuItems, pmConfig.cash, pmConfig.card, pmConfig.upi]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FAF6F0] flex items-center justify-center p-6">
        <div className="text-sm font-medium text-stone-600">Loading digital menu...</div>
      </div>
    );
  }

  if (notFoundError || !vendor) {
    return (
      <div className="min-h-screen bg-[#FAF6F0] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-stone-200 rounded-3xl p-8 text-center space-y-4 shadow-sm">
          <h1 className="font-display text-xl font-bold text-stone-950">Storefront Unavailable</h1>
          <p className="text-sm text-stone-600">{notFoundError || 'Restaurant not found.'}</p>
          <Link
            to="/"
            className="inline-block px-5 py-2.5 rounded-xl bg-[var(--tc-primary)] text-white text-sm font-bold"
          >
            Return Home
          </Link>
        </div>
      </div>
    );
  }

  const isDark = vendor.settings.themeMode === 'dark';
  const cur = vendor.settings.currencySymbol;
  const primary = vendor.settings.primaryColor || '#F97316';
  const secondary = vendor.settings.secondaryColor || '#EA580C';
  const trackerSteps = getTrackerSteps(trackedOrder?.orderType);
  const popupCfg = vendor.settings.offerPopup;

  const availableOrderModes: {
    key: OrderType;
    label: string;
    sub: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
      ...(otConfig.dineIn
        ? [{ key: 'dine_in' as const, label: 'Dine-In', sub: `Table ${selectedTableNumber}`, icon: UtensilsCrossed }]
        : []),
      ...(otConfig.takeaway
        ? [{ key: 'takeaway' as const, label: 'Takeaway', sub: `~${otConfig.estimatedPickupMins}m`, icon: Store }]
        : []),
      ...(otConfig.delivery
        ? [{ key: 'delivery' as const, label: 'Delivery', sub: `~${otConfig.estimatedDeliveryMins}m`, icon: Bike }]
        : []),
    ];

  const availablePayments: {
    key: 'cash' | 'card' | 'upi';
    label: string;
    desc: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
      ...(pmConfig.upi
        ? [{ key: 'upi' as const, label: 'UPI', desc: 'Instant scan / ID', icon: Smartphone }]
        : []),
      ...(pmConfig.card
        ? [{ key: 'card' as const, label: 'Card', desc: 'Debit / Credit', icon: CreditCard }]
        : []),
      ...(pmConfig.cash
        ? [
          {
            key: 'cash' as const,
            label: 'Cash',
            desc:
              orderType === 'delivery'
                ? 'Pay on delivery'
                : orderType === 'takeaway'
                  ? 'Pay at counter'
                  : 'Pay at table',
            icon: Banknote,
          },
        ]
        : []),
    ];

  const etaMinutes =
    trackedOrder?.orderType === 'delivery'
      ? otConfig.estimatedDeliveryMins
      : otConfig.estimatedPickupMins;

  const trackerTimeLabel = trackedOrder
    ? new Date(trackedOrder.updatedAt || trackedOrder.createdAt).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    })
    : '';

  return (
    <div
      className={`min-h-screen w-full max-w-full overflow-x-clip transition-colors ${isDark ? 'dark bg-[#121110] text-stone-100' : 'bg-[#FAF6F0] text-stone-900'
        }`}
    >
      <SeoHead
        seo={vendor.settings.seo}
        siteName={vendor.settings.restaurantName}
        defaultTitle={`${vendor.settings.restaurantName} — ${vendor.settings.cuisineType}`}
        defaultDescription={vendor.settings.tagline}
        structuredData={restaurantStructuredData}
      />

      {/* Brief Branded Splash Overlay */}
      <AnimatePresence>
        {showSplash && (
          <motion.div
            initial={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22 }}
            onClick={() => setShowSplash(false)}
            className="fixed inset-0 z-50 flex flex-col items-center justify-center p-6 text-white cursor-pointer"
            style={{
              background: `linear-gradient(155deg, ${primary} 0%, ${secondary} 100%)`,
            }}
          >
            <motion.div
              initial={{ scale: 0.94, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.2 }}
              className="flex flex-col items-center text-center space-y-4 max-w-sm"
            >
              <BrandMark
                name={vendor.settings.restaurantName}
                logoUrl={vendor.settings.logoUrl}
                primaryColor={primary}
                secondaryColor={secondary}
                size="xl"
              />
              <div>
                <p className="font-display text-3xl font-bold tracking-tight">
                  {vendor.settings.restaurantName}
                </p>
                <p className="text-sm text-white/90 mt-1">{vendor.settings.cuisineType}</p>
              </div>
              <p className="font-mono text-xs bg-white/15 px-3.5 py-1.5 rounded-full">
                Dine-In · Takeaway · Delivery
              </p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Mobile Top App Bar (matches Zepto / Burger King mockup) */}
      <header className="md:hidden sticky top-0 z-30 w-full max-w-full overflow-hidden h-14 bg-[#FAF6F0]/95 dark:bg-[#171615]/95 backdrop-blur-md border-b border-stone-200/70 dark:border-stone-800 px-3">
        <div className="h-full flex items-center justify-between gap-2 min-w-0">
          <Link
            to="/"
            aria-label="Back to restaurants"
            className="w-10 h-10 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 flex items-center justify-center shrink-0 shadow-xs"
          >
            <BrandMark
              name={vendor.settings.restaurantName}
              logoUrl={vendor.settings.logoUrl}
              primaryColor={primary}
              secondaryColor={secondary}
              size="sm"
            />
          </Link>

          <div className="min-w-0 flex-1 text-center">
            <p className="text-[10px] text-stone-500 dark:text-stone-400 leading-none">
              Welcome to
            </p>
            <p className="font-display font-bold text-sm text-stone-950 dark:text-white truncate leading-tight mt-0.5">
              {vendor.settings.restaurantName}
            </p>
            <p className="text-[10px] text-stone-500 dark:text-stone-400 truncate leading-none mt-0.5">
              {vendor.settings.tagline}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={openMyOrders}
              aria-label="My orders"
              className="w-10 h-10 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 flex items-center justify-center relative cursor-pointer shadow-xs"
            >
              <ClipboardList className="w-4 h-4 text-stone-800 dark:text-stone-200" />
              {myOrders.length > 0 && (
                <span className="absolute top-1 right-1 min-w-4 h-4 px-0.5 rounded-full bg-[var(--tc-primary)] text-white text-[9px] font-bold flex items-center justify-center">
                  {myOrders.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={openOffers}
              aria-label="View special offers"
              className="w-10 h-10 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 flex items-center justify-center relative cursor-pointer shadow-xs"
            >
              <Bell className="w-4 h-4 text-stone-800 dark:text-stone-200" />
              {usableOfferCount > 0 && (
                <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[var(--tc-primary)] text-white text-[9px] font-bold flex items-center justify-center">
                  {usableOfferCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setCartOpen(true)}
              aria-label="Open cart"
              className="w-10 h-10 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 flex items-center justify-center relative cursor-pointer shadow-xs"
            >
              <ShoppingCart className="w-4 h-4 text-stone-800 dark:text-stone-200" />
              {cartCount > 0 && (
                <span
                  className="absolute top-1 right-1 w-4 h-4 rounded-full text-white text-[9px] font-bold flex items-center justify-center tabular-nums"
                  style={{ backgroundColor: primary }}
                >
                  {cartCount}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Desktop Header Bar (matches Restaurant Menu Desktop mockup) */}
      <header className="hidden md:block sticky top-0 z-30 h-16 bg-white/95 dark:bg-[#171615]/95 backdrop-blur-md border-b border-stone-200/80 dark:border-stone-800 px-6 lg:px-8">
        <div className="max-w-7xl mx-auto h-full flex items-center justify-between gap-6">
          {/* Left: Brand */}
          <div className="flex items-center gap-3 min-w-0 shrink-0">
            <Link
              to="/"
              aria-label="Back to home"
              className="w-8 h-8 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 flex items-center justify-center text-stone-500"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <BrandMark
              name={vendor.settings.restaurantName}
              logoUrl={vendor.settings.logoUrl}
              primaryColor={primary}
              secondaryColor={secondary}
              size="sm"
            />
            <span className="font-display font-bold text-lg text-stone-950 dark:text-white whitespace-nowrap">
              {vendor.settings.restaurantName}
            </span>
          </div>

          {/* Center: Mode Switcher Tabs (Dine-In / Takeaway / Delivery) */}
          <div className="flex items-center gap-6">
            {availableOrderModes.map((mode) => {
              const active = orderType === mode.key;
              return (
                <button
                  key={mode.key}
                  type="button"
                  onClick={() => setOrderType(mode.key)}
                  className={`py-1.5 text-sm font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${active
                      ? 'text-stone-950 dark:text-white'
                      : 'border-transparent text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white'
                    }`}
                  style={active ? { borderColor: primary } : undefined}
                >
                  <span>{mode.label}</span>
                  {mode.key === 'dine_in' && active && (
                    <span className="text-xs font-mono text-stone-500 dark:text-stone-400">
                      ({selectedTableNumber})
                    </span>
                  )}
                </button>
              );
            })}

            {orderType === 'dine_in' && tables.length > 0 && (
              <select
                aria-label="Select dining table"
                value={selectedTableNumber}
                onChange={(e) => setSelectedTableNumber(e.target.value)}
                className="px-2.5 py-1 rounded-lg border border-stone-200 dark:border-stone-700 bg-[#FAF6F0] dark:bg-stone-900 text-xs font-mono text-stone-800 dark:text-stone-200"
              >
                {tables.map((t) => (
                  <option key={t.id} value={t.number}>
                    {t.number} — {t.label}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Right: My Orders + Offer Pill + Cart Summary Button */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={openMyOrders}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 hover:bg-stone-50 dark:hover:bg-stone-800 text-xs font-bold text-stone-900 dark:text-white cursor-pointer whitespace-nowrap shadow-xs"
            >
              <ClipboardList className="w-3.5 h-3.5" style={{ color: primary }} />
              <span>My Orders</span>
              {myOrders.length > 0 && (
                <span className="font-mono tabular-nums text-[10px] text-stone-500 dark:text-stone-400">
                  {myOrders.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={openOffers}
              aria-label="Open Offer Center"
              className="relative w-10 h-10 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 hover:bg-stone-50 dark:hover:bg-stone-800 flex items-center justify-center cursor-pointer shadow-xs"
            >
              <Bell className="w-4 h-4 text-stone-800 dark:text-stone-200" />
              {usableOfferCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-4 h-4 px-0.5 rounded-full bg-[var(--tc-primary)] text-white text-[9px] font-bold flex items-center justify-center">
                  {usableOfferCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 hover:bg-stone-50 dark:hover:bg-stone-800 text-xs font-bold text-stone-900 dark:text-white cursor-pointer whitespace-nowrap shadow-xs"
            >
              <ShoppingCart className="w-4 h-4" style={{ color: primary }} />
              <span className="font-mono tabular-nums">
                {cartCount} · {cur}
                {cartTotal.toFixed(0)}
              </span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl w-full min-w-0 mx-auto px-3 sm:px-6 lg:px-8 pb-24 pt-3 sm:pt-5 space-y-5 sm:space-y-6">
        {/* Search Input + Filter Button Row — sticks below the mobile app bar
            (h-14) while scrolling on phones; desktop stays in normal flow. */}
        <section className="flex items-center gap-2.5 min-w-0 sticky top-14 z-20 -mx-3 px-3 pb-2 bg-[#FAF6F0]/95 dark:bg-[#121110]/95 backdrop-blur-md shadow-[0_6px_16px_-8px_rgba(0,0,0,0.15)] md:static md:z-auto md:mx-0 md:px-0 md:pb-0 md:bg-transparent md:backdrop-blur-none md:shadow-none">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-3.5" />
            <input
              ref={searchInputRef}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search your favorite meal or dishes...`}
              className="w-full h-11 pl-10 pr-9 rounded-2xl border border-stone-200/80 dark:border-stone-800 bg-white dark:bg-[#1C1917] text-sm shadow-xs focus:outline-none focus:ring-2 focus:ring-[var(--tc-primary)]"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-2.5 p-1 text-stone-400 hover:text-stone-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setShowMobileFilterBar((s) => !s)}
            aria-label="Toggle dietary filters"
            className={`w-11 h-11 rounded-2xl border flex items-center justify-center shrink-0 cursor-pointer shadow-xs transition-colors ${showMobileFilterBar || dietaryFilter !== 'all'
                ? 'text-white border-transparent'
                : 'bg-white dark:bg-[#1C1917] border-stone-200/80 dark:border-stone-800 text-stone-700 dark:text-stone-200'
              }`}
            style={
              showMobileFilterBar || dietaryFilter !== 'all'
                ? { backgroundColor: primary }
                : undefined
            }
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>
        </section>

        {/* Dark Photographic Hero Promo Banner Card (Matches BOTH Mockups) */}
        <section className="w-full max-w-full rounded-3xl overflow-hidden bg-[#141416] text-white relative shadow-md min-h-[200px] sm:min-h-[250px] lg:min-h-[270px] flex items-center">
          <img
            src={optimizedImageUrl(vendor.settings.heroBannerUrl, 1280)}
            alt={vendor.settings.restaurantName}
            fetchPriority="high"
            decoding="async"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover object-center"
          />
          <div
            className="absolute inset-0 bg-gradient-to-r from-[#121110]/95 via-[#121110]/70 to-[#121110]/20"
            aria-hidden="true"
          />

          <div className="relative z-10 w-full min-w-0 p-5 sm:p-8 lg:p-10 max-w-xl space-y-2.5 sm:space-y-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-block px-2.5 py-0.5 rounded-full bg-[var(--tc-primary)] text-white text-[10px] font-bold uppercase tracking-wider">
                {vendor.settings.cuisineType}
              </span>
              {tableQueryParam && orderType === 'dine_in' && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/90 text-white text-[10px] font-bold uppercase tracking-wider">
                  <CheckCircle2 className="w-3 h-3" />
                  Table {selectedTableNumber}
                  {(() => {
                    const m = tables.find((t) => t.number.toUpperCase() === selectedTableNumber.toUpperCase());
                    return m?.zone ? ` · ${m.zone}` : '';
                  })()}
                </span>
              )}
            </div>
            <h1 className="font-display text-2xl sm:text-4xl font-bold leading-[1.1] text-balance">
              {vendor.settings.restaurantName}
            </h1>
            <p className="text-xs sm:text-sm text-stone-200 line-clamp-2 max-w-md leading-relaxed">
              {vendor.settings.tagline}
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <a
                href="#menu-catalog"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-white text-xs sm:text-sm font-bold shadow-sm hover:brightness-105 transition-all"
                style={{ backgroundColor: primary }}
              >
                <span>Order Now</span>
                <ArrowRight className="w-4 h-4" />
              </a>
              <span className="text-[11px] font-mono text-stone-300">
                {vendor.settings.openingHours}
              </span>
            </div>
          </div>
        </section>

        {/* Mobile / Tablet Order Mode Quick Bar (Dine-In, Takeaway, Delivery + Table) */}
        <section
          id="order-mode-bar"
          className="md:hidden w-full max-w-full overflow-hidden rounded-2xl bg-white dark:bg-[#1C1917] border border-stone-200/80 dark:border-stone-800 p-3 space-y-2.5 shadow-xs"
        >
          <div className="grid grid-cols-3 gap-2">
            {availableOrderModes.map((mode) => {
              const active = orderType === mode.key;
              return (
                <button
                  key={mode.key}
                  type="button"
                  onClick={() => setOrderType(mode.key)}
                  className={`min-w-0 min-h-[46px] px-2 py-1.5 rounded-xl border text-center transition-colors cursor-pointer ${active
                      ? 'text-white border-transparent shadow-xs'
                      : 'bg-[#FAF6F0] dark:bg-stone-800/70 border-stone-200/70 dark:border-stone-700 text-stone-800 dark:text-stone-200'
                    }`}
                  style={active ? { backgroundColor: primary } : undefined}
                >
                  <div className="flex items-center justify-center gap-1 font-display text-xs font-bold whitespace-nowrap min-w-0">
                    <mode.icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{mode.label}</span>
                  </div>
                  <p
                    className={`text-[10px] truncate ${active ? 'text-white/90' : 'text-stone-500 dark:text-stone-400'
                      }`}
                  >
                    {mode.sub}
                  </p>
                </button>
              );
            })}
          </div>

          {orderType === 'dine_in' && tables.length > 0 && (
            <div className="flex items-center justify-between gap-2 text-xs min-w-0">
              <label htmlFor="mobile-table-select" className="text-stone-600 dark:text-stone-400 font-medium shrink-0">
                Table:
              </label>
              <select
                id="mobile-table-select"
                value={selectedTableNumber}
                onChange={(e) => setSelectedTableNumber(e.target.value)}
                className="flex-1 min-w-0 max-w-full px-2.5 py-1.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#FAF6F0] dark:bg-stone-900 font-mono text-xs truncate"
              >
                {tables.map((t) => (
                  <option key={t.id} value={t.number}>
                    {t.number} — {t.label}
                  </option>
                ))}
              </select>
            </div>
          )}
        </section>

        {/* Live In-Browser Order Tracker (Vertical Timeline matching Track Your Order Mockup) */}
        {trackedOrder && (
          <section
            id="live-order-tracker"
            className="w-full max-w-full overflow-hidden rounded-3xl border border-stone-200/80 dark:border-stone-800 bg-white dark:bg-[#1C1917] p-4 sm:p-7 shadow-sm space-y-5"
          >
            <div className="flex items-center justify-between gap-3 border-b border-stone-100 dark:border-stone-800 pb-4 min-w-0">
              <div className="min-w-0">
                <h2 className="font-display text-lg sm:text-xl font-bold text-stone-950 dark:text-white">
                  Track Your Order
                </h2>
                <p className="font-mono text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                  #{trackedOrder.orderNumber} ·{' '}
                  {trackedOrder.orderType === 'delivery'
                    ? 'Delivery'
                    : trackedOrder.orderType === 'takeaway'
                      ? 'Takeaway'
                      : `Dine-In (Table ${trackedOrder.tableNumber || selectedTableNumber})`}{' '}
                  · {trackedOrder.paymentMode?.toUpperCase() || 'CASH'}
                  {trackedOrder.paymentLast4 ? ` ·••• ${trackedOrder.paymentLast4}` : ''}
                </p>
                {trackedOrder.paymentTransactionId && (
                  <p className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400 mt-0.5">
                    Ref: {trackedOrder.paymentTransactionId}
                  </p>
                )}
              </div>
              <div className="text-right">
                <span className="font-mono text-lg font-bold tabular-nums text-stone-950 dark:text-white">
                  {cur}
                  {trackedOrder.total.toFixed(2)}
                </span>
                <p className="text-[11px] text-stone-500 dark:text-stone-400">
                  {trackedOrder.paymentStatus === 'paid' ? 'Paid & Verified' : 'Pay on service'}
                </p>
              </div>
            </div>

            {trackedOrder.status === 'cancelled' ? (
              <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300 space-y-1">
                {trackedOrder.cancelledBy === 'customer' ? (
                  <p>
                    You cancelled this order
                    {trackedOrder.cancelReason ? ` — ${trackedOrder.cancelReason}` : ''}.
                  </p>
                ) : (
                  <p>
                    This order was cancelled by the restaurant.
                    {trackedOrder.cancelReason ? ` Reason: ${trackedOrder.cancelReason}` : ''} Please
                    contact {vendor.settings.phone} for assistance.
                  </p>
                )}
              </div>
            ) : (
              <>
                <div className="grid lg:grid-cols-12 gap-6 items-center">
                  {/* Vertical Timeline Stepper */}
                  <div className="lg:col-span-7 space-y-0">
                    {trackerSteps.map((st, idx) => {
                      const currentIndex = trackerSteps.findIndex((s) => s.key === trackedOrder.status);
                      const done = idx < currentIndex || trackedOrder.status === 'completed';
                      const active = idx === currentIndex && trackedOrder.status !== 'completed';
                      const isLast = idx === trackerSteps.length - 1;
                      return (
                        <div key={st.key} className="flex gap-3.5 relative">
                          <div className="flex flex-col items-center">
                            <div
                              className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-all ${done
                                  ? 'bg-emerald-500 text-white'
                                  : active
                                    ? 'bg-[var(--tc-primary)] text-white ring-4 ring-orange-500/20'
                                    : 'bg-stone-200 dark:bg-stone-800 text-stone-400'
                                }`}
                            >
                              {done ? (
                                <Check className="w-4 h-4" />
                              ) : active ? (
                                <Truck className="w-4 h-4" />
                              ) : (
                                <span className="w-2 h-2 rounded-full bg-current" />
                              )}
                            </div>
                            {!isLast && (
                              <div
                                className={`w-0.5 h-8 my-1 ${done ? 'bg-emerald-400' : 'bg-stone-200 dark:bg-stone-800'
                                  }`}
                              />
                            )}
                          </div>

                          <div className="pb-5">
                            <p
                              className={`text-sm font-bold leading-tight ${done || active
                                  ? 'text-stone-950 dark:text-white'
                                  : 'text-stone-400 dark:text-stone-500'
                                }`}
                            >
                              {st.label}
                            </p>
                            <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                              {done || active ? `${st.subtitle} · ${trackerTimeLabel}` : st.subtitle}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Right / Bottom Warm Amber ETA Card */}
                  <div className="lg:col-span-5 space-y-3">
                    <div className="rounded-2xl bg-[var(--tc-primary-soft)] dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900 p-4 flex items-center gap-3.5">
                      <div className="w-11 h-11 rounded-full bg-[var(--tc-primary)]/15 text-[var(--tc-primary)] flex items-center justify-center shrink-0">
                        <Clock className="w-5 h-5" />
                      </div>
                      <div>
                        <p className="font-display text-sm font-bold text-stone-950 dark:text-white">
                          {trackedOrder.status === 'completed'
                            ? 'Order completed!'
                            : trackedOrder.status === 'ready'
                              ? trackedOrder.orderType === 'delivery'
                                ? 'Your food is on the way!'
                                : 'Your order is ready!'
                              : 'Your food is being prepared!'}
                        </p>
                        <p className="text-xs text-stone-600 dark:text-stone-300 mt-0.5">
                          {trackedOrder.status === 'completed'
                            ? 'Thank you for ordering with us.'
                            : `Estimated time: ~${etaMinutes} mins`}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Customer Order Cancellation */}
                {(trackedOrder.status === 'placed' || trackedOrder.status === 'preparing') && (
                  <div className="rounded-2xl border border-red-200/80 dark:border-red-900 bg-red-50/50 dark:bg-red-950/20 p-4 sm:p-5 space-y-3">
                    {!cancelOpen ? (
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                        <div>
                          <p className="text-sm font-bold text-stone-950 dark:text-white">
                            Need to cancel?
                          </p>
                          <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                            You can cancel while the order is still awaiting preparation.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setCancelOpen(true)}
                          className="px-5 py-2.5 rounded-xl border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 text-sm font-bold hover:bg-red-100 dark:hover:bg-red-950/40 cursor-pointer shrink-0"
                        >
                          Cancel Order
                        </button>
                      </div>
                    ) : (
                      <>
                        <div>
                          <p className="text-sm font-bold text-stone-950 dark:text-white">
                            Why are you cancelling?
                          </p>
                          <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                            This helps the restaurant improve. Cancellation is instant.
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {CANCEL_REASONS.map((r) => (
                            <button
                              key={r}
                              type="button"
                              onClick={() => setCancelReason(r)}
                              className={`px-3.5 py-1.5 rounded-full text-xs font-bold border cursor-pointer transition-colors ${cancelReason === r
                                  ? 'text-white border-transparent'
                                  : 'bg-white dark:bg-stone-900 border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:border-stone-300'
                                }`}
                              style={cancelReason === r ? { backgroundColor: '#DC2626' } : undefined}
                            >
                              {r}
                            </button>
                          ))}
                        </div>
                        <textarea
                          rows={2}
                          value={cancelDetails}
                          onChange={(e) => setCancelDetails(e.target.value)}
                          maxLength={200}
                          placeholder="Additional details (optional)"
                          className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-sm"
                        />
                        {cancelError && (
                          <p className="text-xs text-red-600 dark:text-red-400">{cancelError}</p>
                        )}
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            disabled={!cancelReason || cancelBusy}
                            onClick={submitOrderCancellation}
                            className="px-5 py-2.5 rounded-xl bg-red-600 text-white text-sm font-bold cursor-pointer disabled:opacity-50"
                          >
                            {cancelBusy ? 'Cancelling...' : 'Confirm Cancellation'}
                          </button>
                          <button
                            type="button"
                            disabled={cancelBusy}
                            onClick={() => {
                              setCancelOpen(false);
                              setCancelError('');
                            }}
                            className="px-4 py-2.5 rounded-xl border border-stone-200 dark:border-stone-700 text-sm font-semibold text-stone-600 dark:text-stone-300 cursor-pointer"
                          >
                            Keep Order
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* Post-Delivery Rating & Review */}
                {trackedOrder.status === 'completed' && (
                  <div className="rounded-2xl border border-amber-200/80 dark:border-amber-900 bg-amber-50/60 dark:bg-amber-950/20 p-4 sm:p-5 space-y-3">
                    {trackedOrder.rating || ratingDone ? (
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                          <CheckCircle2 className="w-5 h-5" />
                        </div>
                        <div>
                          <p className="text-sm font-bold text-stone-950 dark:text-white">
                            Thanks for your feedback!
                          </p>
                          <div className="flex items-center gap-1 mt-0.5">
                            {[1, 2, 3, 4, 5].map((n) => (
                              <Star
                                key={n}
                                className={`w-3.5 h-3.5 ${n <= (trackedOrder.rating || ratingStars)
                                    ? 'text-amber-500 fill-amber-500'
                                    : 'text-stone-300 dark:text-stone-600'
                                  }`}
                              />
                            ))}
                            <span className="text-xs font-semibold text-stone-600 dark:text-stone-300 ml-1">
                              {trackedOrder.rating || ratingStars}/5
                            </span>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div>
                          <p className="text-sm font-bold text-stone-950 dark:text-white">
                            How was your order?
                          </p>
                          <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                            Rate your experience and help us improve.
                          </p>
                        </div>
                        <div className="flex items-center gap-1">
                          {[1, 2, 3, 4, 5].map((n) => (
                            <button
                              key={n}
                              type="button"
                              onClick={() => setRatingStars(n)}
                              className="p-1 cursor-pointer"
                              aria-label={`Rate ${n} star${n > 1 ? 's' : ''}`}
                            >
                              <Star
                                className={`w-7 h-7 transition-colors ${n <= ratingStars
                                    ? 'text-amber-500 fill-amber-500'
                                    : 'text-stone-300 dark:text-stone-600 hover:text-amber-400'
                                  }`}
                              />
                            </button>
                          ))}
                        </div>
                        <textarea
                          rows={2}
                          value={ratingText}
                          onChange={(e) => setRatingText(e.target.value)}
                          maxLength={500}
                          placeholder="Share your experience (optional)"
                          className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-sm"
                        />
                        {ratingError && (
                          <p className="text-xs text-red-600 dark:text-red-400">{ratingError}</p>
                        )}
                        <button
                          type="button"
                          disabled={ratingStars < 1 || ratingBusy}
                          onClick={submitOrderRating}
                          className="px-5 py-2.5 rounded-xl text-white text-sm font-bold cursor-pointer disabled:opacity-50"
                          style={{ backgroundColor: primary }}
                        >
                          {ratingBusy ? 'Submitting...' : 'Submit Review'}
                        </button>
                      </>
                    )}
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {/* Dietary Chips + Circular Category Photo Carousel — visible by
            default in normal flow (not sticky); only the search row above
            stays pinned on mobile. */}
        <section className="w-full min-w-0 space-y-4">
          {/* Product Type Filter (All / Single / Combo) — always visible */}
          <div className="w-full max-w-full flex items-center gap-2 overflow-x-auto pb-1">
            {[
              { key: 'all', label: 'All Items' },
              { key: 'single', label: 'Individual Items' },
              { key: 'combo', label: 'Combos' },
            ].map((t) => {
              const active = typeFilter === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTypeFilter(t.key as typeof typeFilter)}
                  className={`min-h-[34px] px-4 py-1.5 rounded-full text-xs font-bold whitespace-nowrap cursor-pointer border transition-colors shrink-0 ${active
                      ? 'text-white border-transparent shadow-xs'
                      : 'bg-white dark:bg-[#1C1917] border-stone-200 dark:border-stone-800 text-stone-700 dark:text-stone-300 hover:border-stone-300'
                    }`}
                  style={active ? { backgroundColor: primary } : undefined}
                >
                  {t.label}
                </button>
              );
            })}
          </div>

          {/* Dietary Filter Strip (Always visible on desktop, toggleable/always-reachable on mobile) */}
          <div
            className={`${showMobileFilterBar ? 'flex' : 'hidden sm:flex'
              } w-full max-w-full items-center gap-2 overflow-x-auto pb-1`}
          >
            {[
              { key: 'all', label: 'All' },
              { key: 'veg', label: 'Veg' },
              { key: 'non_veg', label: 'Non-Veg' },
              { key: 'vegan', label: 'Vegan' },
              { key: 'gluten_free', label: 'Gluten-Free' },
            ].map((d) => {
              const active = dietaryFilter === d.key;
              return (
                <button
                  key={d.key}
                  type="button"
                  onClick={() => setDietaryFilter(d.key as typeof dietaryFilter)}
                  className={`min-h-[36px] px-4 py-1.5 rounded-full text-xs font-bold whitespace-nowrap cursor-pointer border transition-colors shrink-0 ${active
                      ? 'text-white border-transparent shadow-xs'
                      : 'bg-white dark:bg-[#1C1917] border-stone-200 dark:border-stone-800 text-stone-700 dark:text-stone-300 hover:border-stone-300'
                    }`}
                  style={active ? { backgroundColor: primary } : undefined}
                >
                  {d.label}
                </button>
              );
            })}
          </div>

          {/* Circular Category Photo Carousel — desktop/tablet only; on
              mobile a floating edge toggle opens the vertical drawer. */}
          <div className="hidden lg:flex w-full max-w-full items-start gap-4 sm:gap-5 overflow-x-auto pb-2 pt-1 px-0.5">
            {categoryTiles.map((cat) => {
              const active = activeCategory === cat.name;
              return (
                <button
                  key={cat.name}
                  type="button"
                  onClick={() => setActiveCategory(cat.name)}
                  className="flex flex-col items-center gap-1.5 shrink-0 cursor-pointer group"
                >
                  <div
                    className={`w-15 h-15 sm:w-16 sm:h-16 rounded-full p-0.5 bg-white dark:bg-stone-900 shadow-xs overflow-hidden transition-all ${active ? 'ring-2 ring-offset-2 ring-offset-[#FAF6F0] dark:ring-offset-[#121110]' : 'opacity-85 group-hover:opacity-100'
                      }`}
                    style={active ? { ['--tw-ring-color' as string]: primary } : undefined}
                  >
                    {cat.imageUrl ? (
                      <img
                        src={optimizedImageUrl(cat.imageUrl, 256)}
                        alt={cat.name}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="w-full h-full rounded-full object-cover group-hover:scale-105 transition-transform duration-200"
                      />
                    ) : (
                      <div className="w-full h-full rounded-full bg-stone-100 dark:bg-stone-800 flex items-center justify-center">
                        <UtensilsCrossed className="w-5 h-5 text-stone-500" />
                      </div>
                    )}
                  </div>
                  <span
                    className={`text-[11px] sm:text-xs font-semibold max-w-[76px] sm:max-w-[92px] truncate ${active
                        ? 'text-stone-950 dark:text-white font-bold'
                        : 'text-stone-600 dark:text-stone-400'
                      }`}
                    style={active ? { color: primary } : undefined}
                  >
                    {cat.name}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Menu Dish Grid + Desktop Sticky Bag */}
        <section id="menu-catalog" className="grid lg:grid-cols-12 gap-7 items-start">
          <div className="lg:col-span-8 min-w-0 space-y-5">
            <div className="flex items-center justify-between gap-3 min-w-0">
              <h2 className="font-display text-lg sm:text-xl font-bold text-stone-950 dark:text-white truncate">
                {activeCategory === 'All' ? 'Popular Deals & Menu' : activeCategory}
              </h2>
              <span className="text-xs font-medium text-stone-500 dark:text-stone-400 shrink-0">
                {filteredDishes.length} {filteredDishes.length === 1 ? 'dish' : 'dishes'}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-5">
              {filteredDishes.map((dish) => {
                const qtyInCart = getDishQtyInCart(dish.id);
                const combo = comboInfoFor(dish);
                const orderable = isDishOrderable(dish);
                return (
                  <article
                    key={dish.id}
                    className={`min-w-0 group rounded-2xl border border-stone-200/80 dark:border-stone-800 bg-white dark:bg-[#1C1917] overflow-hidden flex flex-col justify-between shadow-xs hover:shadow-md transition-all ${!orderable ? 'opacity-60' : ''
                      }`}
                  >
                    {/* Tap target for the product detail sheet — the Add
                        controls live outside this area so they never trigger it. */}
                    <div
                      role="button"
                      tabIndex={0}
                      aria-label={`View details for ${dish.name}`}
                      onClick={() => setDetailDish(dish)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setDetailDish(dish);
                        }
                      }}
                      className="cursor-pointer"
                    >
                      <div className="aspect-[4/3] relative overflow-hidden bg-stone-100 dark:bg-stone-800">
                        <DishVisual
                          name={dish.name}
                          imageUrl={dish.imageUrl}
                          category={dish.category}
                          accentColor={primary}
                          className="w-full h-full transition-transform duration-200 group-hover:scale-[1.03]"
                        />
                        <div className="absolute top-2 left-2 flex flex-col items-start gap-1">
                          {dish.badge && (
                            <span className="px-2 py-0.5 rounded-md bg-[var(--tc-primary)] text-white text-[10px] font-bold uppercase tracking-wide shadow-xs">
                              {dish.badge}
                            </span>
                          )}
                          {combo && (
                            <span className="px-2 py-0.5 rounded-md bg-amber-500 text-white text-[10px] font-bold uppercase tracking-wide shadow-xs">
                              Combo
                            </span>
                          )}
                        </div>
                        <div className="absolute top-2 right-2">
                          <DietarySquare dietary={dish.dietary} />
                        </div>
                      </div>

                      <div className="p-3 sm:p-4 space-y-1">
                        <h3 className="font-display font-bold text-xs sm:text-base text-stone-950 dark:text-white leading-snug line-clamp-1 sm:line-clamp-2">
                          {dish.name}
                        </h3>
                      </div>
                    </div>

                    <div className="px-3 pb-3 pt-1 sm:px-4 sm:pb-4 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-display font-bold text-sm sm:text-lg text-stone-950 dark:text-white tabular-nums">
                          {cur}
                          {dish.price}
                        </span>
                        {combo && combo.savings > 0 && combo.original != null && (
                          <p className="text-[10px] sm:text-[11px] text-stone-400 leading-none mt-0.5">
                            <span className="line-through">{cur}{combo.original.toFixed(0)}</span>{' '}
                            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                              Save {cur}{combo.savings.toFixed(0)}
                            </span>
                          </p>
                        )}
                      </div>

                      {qtyInCart > 0 ? (
                        <div
                          className="inline-flex items-center rounded-full sm:rounded-xl text-white overflow-hidden shadow-xs"
                          style={{ backgroundColor: primary }}
                        >
                          <button
                            type="button"
                            onClick={() => decrementDishQty(dish.id)}
                            aria-label={`Decrease quantity of ${dish.name}`}
                            className="w-8 h-8 sm:w-8 sm:h-9 flex items-center justify-center hover:bg-black/15 cursor-pointer"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="font-mono text-xs font-bold w-5 text-center tabular-nums">
                            {qtyInCart}
                          </span>
                          <button
                            type="button"
                            onClick={() => incrementDishQty(dish)}
                            aria-label={`Increase quantity of ${dish.name}`}
                            className="w-8 h-8 sm:w-8 sm:h-9 flex items-center justify-center hover:bg-black/15 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <>
                          {/* Mobile circular + button matching Burger King mockup */}
                          <button
                            type="button"
                            disabled={!orderable}
                            onClick={() => addToCart(dish)}
                            aria-label={`Add ${dish.name} to cart`}
                            className="sm:hidden w-9 h-9 rounded-full text-white flex items-center justify-center shadow-sm cursor-pointer disabled:opacity-50 active:scale-95 transition-transform"
                            style={{ backgroundColor: primary }}
                          >
                            <Plus className="w-4 h-4" />
                          </button>

                          {/* Desktop Add + pill button matching Desktop Menu mockup */}
                          <button
                            type="button"
                            disabled={!orderable}
                            onClick={() => addToCart(dish)}
                            className="hidden sm:inline-flex items-center gap-1 min-h-[36px] px-4 py-1.5 rounded-xl text-white text-xs font-bold shadow-xs cursor-pointer disabled:opacity-50 hover:brightness-105 transition-all whitespace-nowrap"
                            style={{ backgroundColor: primary }}
                          >
                            <span>{orderable ? 'Add +' : 'Sold Out'}</span>
                          </button>
                        </>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>

            {filteredDishes.length === 0 && (
              <div className="p-10 rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1C1917] text-center space-y-2">
                <Utensils className="w-6 h-6 mx-auto text-stone-400" />
                <p className="text-sm font-medium">No dishes match your filters.</p>
              </div>
            )}

            {/* Exclusive Dark Offer Banner Card (Matches bottom dark Exclusive Offer banner in mobile mockup) */}
            {popupCfg?.enabled && (
              <div className="w-full max-w-full rounded-2xl bg-[#1A1614] text-white p-4 sm:p-6 flex items-center justify-between gap-3 sm:gap-4 overflow-hidden relative shadow-md">
                <div className="space-y-1.5 min-w-0 flex-1 z-10">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--tc-primary)]">
                    Exclusive Offer
                  </p>
                  <h3 className="font-display text-lg sm:text-2xl font-bold leading-tight">
                    {popupCfg.discountType === 'percent'
                      ? `Up to ${popupCfg.discountValue}% OFF`
                      : `Flat ${cur}${popupCfg.discountValue} OFF`}
                  </h3>
                  <p className="text-xs text-stone-300 line-clamp-1">
                    Use code <strong className="font-mono text-white">{popupCfg.code}</strong> · {popupCfg.title}
                  </p>
                  <button
                    type="button"
                    onClick={() => setOfferPopupOpen(true)}
                    className="mt-1 inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-white text-xs font-bold cursor-pointer hover:brightness-105"
                    style={{ backgroundColor: primary }}
                  >
                    <span>Order Now</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="w-16 h-16 sm:w-24 sm:h-24 rounded-full bg-white/10 border border-white/15 flex flex-col items-center justify-center shrink-0 text-center">
                  <span className="font-display text-lg sm:text-2xl font-bold leading-none tabular-nums">
                    {popupCfg.discountType === 'percent'
                      ? `${popupCfg.discountValue}%`
                      : `${cur}${popupCfg.discountValue}`}
                  </span>
                  <span className="text-[10px] uppercase tracking-wider text-stone-300 mt-0.5">
                    OFF
                  </span>
                </div>
              </div>
            )}

            {/* Horizontal Special Offers Strip */}
            {activeOffers.length > 0 && (
              <div id="offers-strip" className="w-full min-w-0 space-y-3 pt-1">
                <h2 className="font-display text-base sm:text-lg font-bold text-stone-950 dark:text-white flex items-center gap-2">
                  <Tag className="w-4 h-4 text-[var(--tc-primary)]" />
                  <span>Available Promo Codes</span>
                </h2>
                <div className="w-full max-w-full flex gap-3 overflow-x-auto snap-x pb-1 sm:grid sm:grid-cols-2 sm:overflow-visible">
                  {activeOffers.map((offer) => {
                    const isApplied = appliedPromoCode.toUpperCase() === offer.code.toUpperCase();
                    return (
                      <div
                        key={offer.id}
                        className={`w-[260px] shrink-0 sm:w-auto sm:shrink min-w-0 snap-start rounded-2xl border p-3.5 bg-white dark:bg-[#1C1917] flex items-center justify-between gap-3 ${isApplied
                            ? 'border-emerald-500 ring-1 ring-emerald-500/30'
                            : 'border-stone-200/80 dark:border-stone-800'
                          }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {offer.imageUrl ? (
                            <img
                              src={optimizedImageUrl(offer.imageUrl, 160)}
                              alt={offer.title}
                              loading="lazy"
                              decoding="async"
                              referrerPolicy="no-referrer"
                              className="w-11 h-11 rounded-xl object-cover shrink-0 border border-stone-200"
                            />
                          ) : (
                            <div
                              className="w-11 h-11 rounded-xl text-white flex items-center justify-center shrink-0 font-mono text-xs font-bold"
                              style={{ backgroundColor: offer.accentColor || '#F97316' }}
                            >
                              {offer.discountType === 'percent'
                                ? `${offer.discountValue}%`
                                : `${cur}${offer.discountValue}`}
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="font-display text-sm font-bold text-stone-950 dark:text-white truncate">
                              {offer.title}
                            </p>
                            <p className="text-[11px] text-stone-500 dark:text-stone-400 line-clamp-1">
                              {offer.subtitle}
                            </p>
                            <p className="font-mono text-[11px] font-semibold text-stone-700 dark:text-stone-300 mt-0.5">
                              Code: {offer.code}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (isApplied) {
                              setAppliedPromoCode('');
                              setManualPromoInput('');
                              setPromoFeedback('');
                            } else {
                              applyPromoCode(offer.code);
                            }
                          }}
                          className={`min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-bold shrink-0 cursor-pointer transition-colors ${isApplied
                              ? 'bg-emerald-600 text-white'
                              : 'bg-[#FAF6F0] dark:bg-stone-800 text-stone-900 dark:text-stone-100 hover:bg-stone-200'
                            }`}
                        >
                          {isApplied ? 'Applied' : 'Apply'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Right (Desktop): Sticky Cart Panel matching Your Cart Mockup */}
          <aside className="hidden lg:block lg:col-span-4 sticky top-20">
            <div className="rounded-3xl border border-stone-200/80 dark:border-stone-800 bg-white dark:bg-[#1C1917] p-5 space-y-4 shadow-xs">
              <div className="flex items-center justify-between border-b border-stone-100 dark:border-stone-800 pb-3">
                <div>
                  <h2 className="font-display text-base font-bold text-stone-950 dark:text-white">
                    Your Cart
                  </h2>
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    {orderType === 'dine_in'
                      ? `Dine-In · Table ${selectedTableNumber}`
                      : orderType === 'takeaway'
                        ? `Takeaway · Ready ~${otConfig.estimatedPickupMins}m`
                        : `Delivery · ETA ~${otConfig.estimatedDeliveryMins}m`}
                  </p>
                </div>
                <span className="font-mono text-xs font-semibold tabular-nums text-stone-600 dark:text-stone-300">
                  {cartCount} {cartCount === 1 ? 'item' : 'items'}
                </span>
              </div>

              {cart.length === 0 ? (
                <div className="py-10 text-center space-y-2">
                  <ShoppingBag className="w-7 h-7 mx-auto text-stone-300 dark:text-stone-600" />
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    Tap &ldquo;Add +&rdquo; on any dish to build your order.
                  </p>
                </div>
              ) : (
                <>
                  <div className="space-y-3 max-h-64 overflow-y-auto pr-1">
                    {cart.map((item) => {
                      const unit = (item.dish.price ?? 0) + item.modifiers.reduce((s, m) => s + m.price, 0);
                      return (
                        <div key={item.key} className="flex items-center justify-between gap-2.5">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-10 h-10 rounded-xl overflow-hidden bg-stone-100 shrink-0">
                              <DishVisual
                                name={item.dish.name}
                                imageUrl={item.dish.imageUrl}
                                category={item.dish.category}
                                accentColor={primary}
                                className="w-full h-full"
                              />
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-bold truncate text-stone-950 dark:text-white">
                                {item.dish.name}
                              </p>
                              {item.dish.productType === 'combo' && (
                                <ComboItemsList items={comboComponentsFor(item.dish)} className="mt-0.5" />
                              )}
                              <p className="font-mono text-[11px] text-stone-500 dark:text-stone-400 tabular-nums">
                                {cur}
                                {(unit * item.qty).toFixed(0)}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <div className="inline-flex items-center rounded-lg border border-stone-200 dark:border-stone-700 bg-[#FAF6F0] dark:bg-stone-800">
                              <button
                                type="button"
                                onClick={() =>
                                  setCart((prev) =>
                                    prev
                                      .map((c) => (c.key === item.key ? { ...c, qty: c.qty - 1 } : c))
                                      .filter((c) => c.qty > 0)
                                  )
                                }
                                className="w-6 h-7 flex items-center justify-center cursor-pointer"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <span className="font-mono text-xs font-bold w-5 text-center tabular-nums">
                                {item.qty}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setCart((prev) =>
                                    prev.map((c) => (c.key === item.key ? { ...c, qty: c.qty + 1 } : c))
                                  )
                                }
                                className="w-6 h-7 flex items-center justify-center cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={() => removeCartItemByKey(item.key)}
                              aria-label="Remove dish"
                              className="p-1.5 text-stone-400 hover:text-red-500 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {matchedOffer && (
                    <div className="px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 flex items-center justify-between text-xs text-emerald-800 dark:text-emerald-300">
                      <span className="font-medium truncate">
                        {promoEligible
                          ? `${matchedOffer.code} (-${cur}${discountAmount.toFixed(0)})`
                          : `Add ${cur}${(matchedOffer.minOrder - cartSubtotal).toFixed(0)} for ${matchedOffer.code}`}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setAppliedPromoCode('');
                          setManualPromoInput('');
                        }}
                        className="underline ml-2 shrink-0 cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  )}

                  <div className="pt-3 border-t border-stone-100 dark:border-stone-800 space-y-1.5 text-xs">
                    <div className="flex justify-between text-stone-500 dark:text-stone-400">
                      <span>Subtotal</span>
                      <span className="font-mono tabular-nums">
                        {cur}
                        {cartSubtotal.toFixed(2)}
                      </span>
                    </div>
                    {discountAmount > 0 && (
                      <div className="flex justify-between text-[var(--tc-primary)] font-semibold">
                        <span>Promo Discount ({appliedPromoCode})</span>
                        <span className="font-mono tabular-nums">
                          -{cur}
                          {discountAmount.toFixed(2)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between text-stone-500 dark:text-stone-400">
                      <span>Tax ({taxPct}%)</span>
                      <span className="font-mono tabular-nums">
                        {cur}
                        {cartTax.toFixed(2)}
                      </span>
                    </div>
                    {orderType === 'delivery' && (
                      <div className="flex justify-between text-stone-500 dark:text-stone-400">
                        <span>Delivery Fee</span>
                        <span className="font-mono tabular-nums">
                          {deliveryFee === 0 ? 'Free' : `${cur}${deliveryFee.toFixed(2)}`}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between font-bold text-sm pt-2 border-t border-stone-200 dark:border-stone-800 text-stone-950 dark:text-white">
                      <span>Total</span>
                      <span className="font-mono tabular-nums">
                        {cur}
                        {cartTotal.toFixed(2)}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setCartOpen(true)}
                    className="w-full h-11 rounded-xl text-white text-sm font-bold cursor-pointer flex items-center justify-center gap-2 shadow-sm hover:brightness-105"
                    style={{ backgroundColor: primary }}
                  >
                    Proceed to Pay ({cur}
                    {cartTotal.toFixed(2)})
                  </button>
                </>
              )}
            </div>
          </aside>
        </section>

        {/* Customer Reviews & Feedback (only vendor-approved reviews appear) */}
        <section className="w-full min-w-0 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-stone-950 dark:text-white">
                What Our Guests Say
              </h2>
              <p className="text-xs sm:text-sm text-stone-500 dark:text-stone-400 mt-1">
                Verified reviews from customers, moderated by {vendor.settings.restaurantName}.
              </p>
            </div>
            {reviewSummary.count > 0 && (
              <div className="flex items-center gap-2 shrink-0">
                <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20">
                  <Star className="w-4 h-4 text-amber-500 fill-amber-500" />
                  <span className="font-display text-sm font-bold text-stone-900 dark:text-white">
                    {reviewSummary.average.toFixed(1)}
                  </span>
                  <span className="text-[11px] text-stone-500 dark:text-stone-400">
                    ({reviewSummary.count} review{reviewSummary.count === 1 ? '' : 's'})
                  </span>
                </span>
              </div>
            )}
          </div>

          {reviews.length > 0 ? (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {reviews.slice(0, 9).map((r) => (
                <article
                  key={r.id}
                  className="rounded-2xl border border-stone-200/80 dark:border-stone-800 bg-white dark:bg-[#1C1917] p-5 flex flex-col gap-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0" style={{ backgroundColor: primary }}>
                        {r.customerName.trim().charAt(0).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-stone-900 dark:text-white truncate">{r.customerName}</p>
                        <p className="text-[11px] text-stone-400">
                          {new Date(r.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                        </p>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-0.5 shrink-0">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <Star
                          key={n}
                          className={`w-3.5 h-3.5 ${n <= r.rating ? 'text-amber-500 fill-amber-500' : 'text-stone-300 dark:text-stone-600'}`}
                        />
                      ))}
                    </span>
                  </div>
                  <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed flex-1">
                    {r.message}
                  </p>
                  {r.vendorReply && (
                    <div className="rounded-xl bg-stone-50 dark:bg-stone-800/60 border border-stone-200/70 dark:border-stone-700 px-3.5 py-2.5">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-[var(--tc-primary)]">
                        Response from {vendor.settings.restaurantName}
                      </p>
                      <p className="text-xs text-stone-600 dark:text-stone-300 mt-1 leading-relaxed">{r.vendorReply}</p>
                    </div>
                  )}
                </article>
              ))}
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-stone-300 dark:border-stone-700 bg-white/60 dark:bg-[#1C1917]/60 p-8 text-center">
              <Star className="w-8 h-8 text-amber-400 mx-auto mb-2" />
              <p className="text-sm font-semibold text-stone-800 dark:text-stone-200">No reviews yet</p>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                Be the first to share your experience after your next visit.
              </p>
            </div>
          )}

          {/* Feedback form — submissions stay pending until the restaurant approves them */}
          <div className="rounded-2xl border border-stone-200/80 dark:border-stone-800 bg-white dark:bg-[#1C1917] p-5 sm:p-6">
            {fbDone ? (
              <div className="flex items-center gap-3">
                <CheckCircle2 className="w-6 h-6 text-emerald-500 shrink-0" />
                <div>
                  <p className="text-sm font-bold text-stone-900 dark:text-white">Thank you for your feedback!</p>
                  <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                    Your review was submitted and will appear on this page once approved by the restaurant.
                  </p>
                </div>
                {fbDoneOrderId !== trackedOrder?.id && (
                  <button
                    type="button"
                    onClick={() => setFbDone(false)}
                    className="ml-auto text-xs font-semibold text-stone-500 hover:text-stone-800 dark:hover:text-stone-200 cursor-pointer"
                  >
                    Write another
                  </button>
                )}
              </div>
            ) : reviewEligible ? (
              <div className="space-y-4">
                <div>
                  <h3 className="font-display text-sm font-bold text-stone-900 dark:text-white">Share your experience</h3>
                  <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                    Reviews are reviewed by the restaurant before being published.
                  </p>
                </div>
                <div className="grid sm:grid-cols-2 gap-3">
                  <input
                    value={fbName}
                    onChange={(e) => setFbName(e.target.value)}
                    placeholder="Your name"
                    className="px-3.5 py-2.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-sm text-stone-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--tc-primary)]/30"
                  />
                  <input
                    value={fbPhone}
                    onChange={(e) => setFbPhone(e.target.value)}
                    placeholder="Phone (optional)"
                    className="px-3.5 py-2.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-sm text-stone-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--tc-primary)]/30"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-stone-600 dark:text-stone-300 mr-1">Your rating:</span>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setFbRating(n)}
                      className="cursor-pointer p-0.5"
                      aria-label={`${n} stars`}
                    >
                      <Star
                        className={`w-6 h-6 transition-colors ${n <= fbRating ? 'text-amber-500 fill-amber-500' : 'text-stone-300 dark:text-stone-600'
                          }`}
                      />
                    </button>
                  ))}
                </div>
                <textarea
                  value={fbMessage}
                  onChange={(e) => setFbMessage(e.target.value)}
                  rows={3}
                  placeholder="Tell others about the food, service, and ambience..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-sm text-stone-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[var(--tc-primary)]/30 resize-none"
                />
                {fbError && <p className="text-xs text-red-600 dark:text-red-400">{fbError}</p>}
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={fbBusy || fbRating < 1 || fbName.trim().length < 2 || fbMessage.trim().length < 4}
                    onClick={submitFeedback}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-white text-sm font-bold cursor-pointer disabled:opacity-50"
                    style={{ backgroundColor: primary }}
                  >
                    <Send className="w-4 h-4" />
                    {fbBusy ? 'Submitting...' : 'Submit Review'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-3">
                <MessageSquare className="w-6 h-6 text-stone-400 shrink-0" />
                <p className="text-sm text-stone-600 dark:text-stone-300">
                  {trackedOrder?.status === 'completed' && trackedOrder.rating
                    ? 'You have already shared a review for this order.'
                    : 'Place an order and complete it to share a review with the restaurant.'}
                </p>
              </div>
            )}
          </div>
        </section>

        {/* Venue Details Footer */}
        <footer
          id="venue-info"
          className="w-full max-w-full overflow-hidden rounded-3xl border border-stone-200/80 dark:border-stone-800 bg-white dark:bg-[#1C1917] p-5 sm:p-7 grid sm:grid-cols-3 gap-5 text-xs text-stone-600 dark:text-stone-400"
        >
          <div className="space-y-1.5 min-w-0 break-words">
            <h3 className="font-display text-sm font-bold text-stone-950 dark:text-white">
              {vendor.settings.restaurantName}
            </h3>
            <p>{vendor.settings.cuisineType}</p>
            <p className="flex items-start gap-1.5 min-w-0">
              <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[var(--tc-primary)]" />
              <span className="min-w-0 break-words">{vendor.settings.address}</span>
            </p>
          </div>
          <div className="space-y-1.5 min-w-0 break-words">
            <h3 className="font-display text-sm font-bold text-stone-950 dark:text-white">
              Hours &amp; Contact
            </h3>
            <p className="flex items-center gap-1.5 min-w-0">
              <Clock className="w-3.5 h-3.5 shrink-0 text-[var(--tc-primary)]" />
              <span className="min-w-0 break-words">{vendor.settings.openingHours}</span>
            </p>
            <p className="flex items-center gap-1.5 min-w-0">
              <Phone className="w-3.5 h-3.5 shrink-0 text-[var(--tc-primary)]" />
              <span className="min-w-0 break-all">{vendor.settings.phone}</span>
            </p>
            <p className="break-all">{vendor.settings.supportEmail}</p>
          </div>
          <div className="space-y-1.5 min-w-0 break-words">
            <h3 className="font-display text-sm font-bold text-stone-950 dark:text-white">
              Modes &amp; Payments
            </h3>
            <p>Modes: {availableOrderModes.map((m) => m.label).join(' · ')}</p>
            <p>Accepted: {availablePayments.map((p) => p.label).join(' · ')}</p>
            <p className="font-mono break-all">GSTIN: {vendor.settings.gstin}</p>
          </div>
        </footer>
      </main>

      {/* Mobile Bottom Navigation / Cart Bar (<= 15% Viewport Height) */}
      {cartCount > 0 ? (
        <div className="lg:hidden fixed bottom-0 left-0 right-0 z-40 w-full max-w-full h-14 bg-white/95 dark:bg-[#171615]/95 backdrop-blur-md border-t border-stone-200 dark:border-stone-800 px-3 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-1 shrink-0">
            <a
              href="#menu-catalog"
              className="w-10 h-10 rounded-xl flex items-center justify-center text-stone-600 dark:text-stone-300"
              aria-label="Menu"
            >
              <LayoutGrid className="w-4 h-4" />
            </a>
            <button
              type="button"
              onClick={() => setOfferPopupOpen(true)}
              className="w-10 h-10 rounded-xl flex items-center justify-center text-stone-600 dark:text-stone-300 cursor-pointer"
              aria-label="Offers"
            >
              <Tag className="w-4 h-4" style={{ color: primary }} />
            </button>
          </div>
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="flex-1 min-w-0 h-10 rounded-xl text-white px-4 flex items-center justify-between gap-2 font-bold text-xs shadow-sm cursor-pointer"
            style={{ backgroundColor: primary }}
          >
            <span className="truncate font-mono tabular-nums">
              {cartCount} {cartCount === 1 ? 'Item' : 'Items'} · {cur}
              {cartTotal.toFixed(0)}
            </span>
            <span className="inline-flex items-center gap-1 whitespace-nowrap shrink-0">
              Your Cart
              <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </button>
        </div>
      ) : (
        <nav
          aria-label="Mobile quick navigation"
          className="lg:hidden fixed bottom-0 left-0 right-0 z-40 w-full max-w-full h-14 bg-white/95 dark:bg-[#171615]/95 backdrop-blur-md border-t border-stone-200 dark:border-stone-800 grid grid-cols-4 items-center px-2"
        >
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="min-h-[44px] flex flex-col items-center justify-center"
            style={{ color: primary }}
          >
            <Home className="w-4 h-4" />
            <span className="text-[10px] font-bold mt-0.5">Home</span>
          </a>
          <a
            href="#menu-catalog"
            className="min-h-[44px] flex flex-col items-center justify-center text-stone-600 dark:text-stone-300"
          >
            <LayoutGrid className="w-4 h-4" />
            <span className="text-[10px] font-medium mt-0.5">Menu</span>
          </a>
          <button
            type="button"
            onClick={openOffers}
            className="min-h-[44px] flex flex-col items-center justify-center text-stone-600 dark:text-stone-300 cursor-pointer"
          >
            <Tag className="w-4 h-4" />
            <span className="text-[10px] font-medium mt-0.5">Offers</span>
          </button>
          <button
            type="button"
            onClick={openMyOrders}
            className="min-h-[44px] flex flex-col items-center justify-center text-stone-600 dark:text-stone-300 cursor-pointer"
          >
            <span className="relative">
              <ClipboardList className="w-4 h-4" />
              {myOrders.length > 0 && (
                <span
                  className="absolute -top-1.5 -right-2 min-w-3.5 h-3.5 px-0.5 rounded-full text-white text-[8px] font-bold flex items-center justify-center"
                  style={{ backgroundColor: primary }}
                >
                  {myOrders.length}
                </span>
              )}
            </span>
            <span className="text-[10px] font-medium mt-0.5 truncate max-w-[74px]">Orders</span>
          </button>
        </nav>
      )}

      {/* Your Cart & Checkout Bottom Sheet (Mobile) / Drawer (Desktop) matching Mockup */}
      {cartOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-stretch sm:justify-end"
          onClick={() => setCartOpen(false)}
        >
          <div
            className="w-full max-w-full sm:max-w-md bg-white dark:bg-[#1C1917] max-h-[92vh] sm:max-h-full sm:h-full rounded-t-3xl sm:rounded-none flex flex-col overflow-hidden border-t sm:border-t-0 sm:border-l border-stone-200 dark:border-stone-800 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sm:hidden pt-3 pb-1 flex justify-center">
              <span className="w-10 h-1.5 rounded-full bg-stone-300 dark:bg-stone-700" aria-hidden="true" />
            </div>

            <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between min-w-0">
              <div className="min-w-0">
                <h3 className="font-display text-lg font-bold text-stone-950 dark:text-white">
                  Your Cart
                </h3>
                <p className="text-xs text-stone-500 dark:text-stone-400 truncate">
                  {vendor.settings.restaurantName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                className="w-10 h-10 rounded-xl text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 flex items-center justify-center cursor-pointer shrink-0"
                aria-label="Close cart"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={placeOrder} className="flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-5 space-y-5">
              {checkoutError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                  {checkoutError}
                </div>
              )}

              {/* Cart Item Rows with Thumbnail, Steppers & Trash Icon */}
              <div className="space-y-3">
                {cart.map((item) => {
                  const unit = (item.dish.price ?? 0) + item.modifiers.reduce((s, m) => s + m.price, 0);
                  const extrasOpen = expandedCartKey === item.key;
                  return (
                    <div
                      key={item.key}
                      className="p-3 rounded-2xl bg-[#FAF6F0] dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-12 h-12 rounded-xl overflow-hidden bg-stone-200 shrink-0">
                            <DishVisual
                              name={item.dish.name}
                              imageUrl={item.dish.imageUrl}
                              category={item.dish.category}
                              accentColor={primary}
                              className="w-full h-full"
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="font-display text-sm font-bold text-stone-950 dark:text-white truncate">
                              {item.dish.name}
                            </p>
                            {item.dish.productType === 'combo' && (
                              <ComboItemsList items={comboComponentsFor(item.dish)} className="mt-0.5" />
                            )}
                            <p className="font-mono text-xs text-stone-600 dark:text-stone-400 tabular-nums mt-0.5">
                              {cur}
                              {(unit * item.qty).toFixed(0)}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <div className="inline-flex items-center rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700">
                            <button
                              type="button"
                              onClick={() =>
                                setCart((prev) =>
                                  prev
                                    .map((c) => (c.key === item.key ? { ...c, qty: c.qty - 1 } : c))
                                    .filter((c) => c.qty > 0)
                                )
                              }
                              className="w-8 h-8 flex items-center justify-center cursor-pointer"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="font-mono text-xs font-bold w-5 text-center tabular-nums">
                              {item.qty}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setCart((prev) =>
                                  prev.map((c) => (c.key === item.key ? { ...c, qty: c.qty + 1 } : c))
                                )
                              }
                              className="w-8 h-8 flex items-center justify-center cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => removeCartItemByKey(item.key)}
                            aria-label={`Remove ${item.dish.name}`}
                            className="w-8 h-8 rounded-lg flex items-center justify-center text-stone-400 hover:text-red-500 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between">
                        <button
                          type="button"
                          onClick={() => setExpandedCartKey(extrasOpen ? null : item.key)}
                          className="text-[11px] font-semibold text-stone-600 dark:text-stone-400 hover:text-stone-950 underline cursor-pointer"
                        >
                          {extrasOpen
                            ? 'Hide Addons'
                            : item.dish.modifiers.length > 0
                              ? `Addons (${item.dish.modifiers.length}) & Notes`
                              : 'Add Cooking Note'}
                        </button>
                        {item.modifiers.length > 0 && (
                          <span className="text-[11px] text-stone-500 truncate max-w-[160px]">
                            + {item.modifiers.map((m) => m.name).join(', ')}
                          </span>
                        )}
                      </div>

                      {extrasOpen && (
                        <div className="pt-2 border-t border-stone-200/80 dark:border-stone-800 space-y-2">
                          {item.dish.modifiers.map((mod) => {
                            const checked = item.modifiers.some((m) => m.id === mod.id);
                            return (
                              <label
                                key={mod.id}
                                className="flex items-center justify-between text-xs cursor-pointer"
                              >
                                <span className="flex items-center gap-2">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleCartItemModifier(item.key, mod)}
                                    className="w-3.5 h-3.5 accent-[var(--tc-primary)]"
                                  />
                                  <span>{mod.name}</span>
                                </span>
                                <span className="font-mono text-[11px]">
                                  +{cur}
                                  {mod.price}
                                </span>
                              </label>
                            );
                          })}
                          <input
                            type="text"
                            value={item.notes}
                            onChange={(e) => updateCartItemNotes(item.key, e.target.value)}
                            placeholder="Cooking note (e.g. less spicy, no onions)"
                            className="w-full px-3 py-1.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-xs"
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
                {cart.length === 0 && (
                  <p className="text-center text-sm text-stone-500 py-6">Your cart is empty.</p>
                )}
              </div>

              {/* Promo Code Input + Orange Apply Button */}
              {allPromoPool.length > 0 && (
                <div className="space-y-2 min-w-0">
                  <label className="block text-xs font-bold text-stone-800 dark:text-stone-200">
                    Promo Code
                  </label>
                  <div className="flex gap-2 min-w-0">
                    <input
                      type="text"
                      value={manualPromoInput}
                      onChange={(e) => setManualPromoInput(e.target.value.toUpperCase())}
                      placeholder="Enter code"
                      className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-xs font-mono uppercase"
                    />
                    <button
                      type="button"
                      onClick={() => applyPromoCode(manualPromoInput)}
                      className="px-4 py-2.5 rounded-xl text-white text-xs font-bold cursor-pointer hover:brightness-105 shrink-0"
                      style={{ backgroundColor: primary }}
                    >
                      Apply
                    </button>
                  </div>
                  {promoFeedback && (
                    <p className="text-[11px] text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                      <Check className="w-3 h-3 shrink-0" />
                      <span>{promoFeedback}</span>
                    </p>
                  )}
                </div>
              )}

              {/* Order Mode Selector */}
              <div className="space-y-2 min-w-0">
                <label className="block text-xs font-bold text-stone-800 dark:text-stone-200">
                  Order Mode
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {availableOrderModes.map((mode) => {
                    const active = orderType === mode.key;
                    return (
                      <button
                        key={mode.key}
                        type="button"
                        onClick={() => setOrderType(mode.key)}
                        className={`min-h-[42px] min-w-0 py-2 px-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${active
                            ? 'text-white border-transparent'
                            : 'border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200'
                          }`}
                        style={active ? { backgroundColor: primary } : undefined}
                      >
                        <mode.icon className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{mode.label}</span>
                      </button>
                    );
                  })}
                </div>

                {orderType === 'dine_in' && tables.length > 0 && (
                  <select
                    value={selectedTableNumber}
                    onChange={(e) => setSelectedTableNumber(e.target.value)}
                    className="w-full min-w-0 max-w-full px-3 py-2.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-xs font-mono truncate"
                  >
                    {tables.map((t) => (
                      <option key={t.id} value={t.number}>
                        Table {t.number} — {t.label}
                      </option>
                    ))}
                  </select>
                )}

                {orderType === 'delivery' && (
                  <div>
                    <label className="block text-xs font-medium mb-1">Delivery Address *</label>
                    <textarea
                      rows={2}
                      required
                      value={deliveryAddress}
                      onChange={(e) => setDeliveryAddress(e.target.value)}
                      placeholder="Apartment / House No, Street Name, Landmark..."
                      className="w-full px-3.5 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-sm"
                    />
                  </div>
                )}
              </div>

              {/* Payment Method (Cash / Card / UPI) */}
              <div className="space-y-2 min-w-0">
                <label className="block text-xs font-bold text-stone-800 dark:text-stone-200">
                  Payment Method
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {availablePayments.map((pm) => {
                    const active = paymentMethod === pm.key;
                    return (
                      <button
                        key={pm.key}
                        type="button"
                        onClick={() => setPaymentMethod(pm.key)}
                        className={`min-w-0 p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${active
                            ? 'text-white border-transparent'
                            : 'border-stone-200 dark:border-stone-700 text-stone-800 dark:text-stone-200'
                          }`}
                        style={active ? { backgroundColor: primary } : undefined}
                      >
                        <div className="flex items-center gap-1.5 text-xs font-bold min-w-0">
                          <pm.icon className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{pm.label}</span>
                        </div>
                        <p
                          className={`text-[10px] mt-0.5 truncate ${active ? 'text-white/85' : 'text-stone-500 dark:text-stone-400'
                            }`}
                        >
                          {pm.desc}
                        </p>
                      </button>
                    );
                  })}
                </div>
                {paymentMethod === 'upi' && pmConfig.upiId && (
                  <p className="text-xs font-mono break-all text-stone-600 dark:text-stone-300 bg-[#FAF6F0] dark:bg-stone-800 px-3 py-2 rounded-xl">
                    UPI ID: {pmConfig.upiId}
                  </p>
                )}
              </div>

              {/* Customer Details & Channel Opt-ins */}
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Your Name *</label>
                  <input
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Enter your name"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-sm"
                  />
                </div>

                {vendor.activeChannels.collectPhone && (
                  <div>
                    <label className="block text-xs font-medium mb-1">Phone Number</label>
                    <input
                      type="tel"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="+91 98..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-sm"
                    />
                  </div>
                )}

                {vendor.activeChannels.collectEmail && (
                  <div>
                    <label className="block text-xs font-medium mb-1">Email Address</label>
                    <input
                      type="email"
                      value={customerEmail}
                      onChange={(e) => setCustomerEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-sm"
                    />
                  </div>
                )}
              </div>

              {/* Itemized Bill Summary */}
              <div className="p-4 rounded-2xl bg-[#FAF6F0] dark:bg-stone-900 space-y-1.5 text-sm">
                <div className="flex justify-between text-xs">
                  <span className="text-stone-600 dark:text-stone-400">Subtotal</span>
                  <span className="font-mono tabular-nums">
                    {cur}
                    {cartSubtotal.toFixed(2)}
                  </span>
                </div>
                {discountAmount > 0 && (
                  <div className="flex justify-between text-xs text-[var(--tc-primary)] font-semibold">
                    <span>Promo Discount</span>
                    <span className="font-mono tabular-nums">
                      -{cur}
                      {discountAmount.toFixed(2)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-xs">
                  <span className="text-stone-600 dark:text-stone-400">Tax ({taxPct}%)</span>
                  <span className="font-mono tabular-nums">
                    {cur}
                    {cartTax.toFixed(2)}
                  </span>
                </div>
                {orderType === 'delivery' && (
                  <div className="flex justify-between text-xs">
                    <span className="text-stone-600 dark:text-stone-400">Delivery Fee</span>
                    <span className="font-mono tabular-nums">
                      {deliveryFee === 0 ? 'Free' : `${cur}${deliveryFee.toFixed(2)}`}
                    </span>
                  </div>
                )}
                <div className="flex justify-between font-bold text-base pt-2 border-t border-stone-200 dark:border-stone-800">
                  <span>Total</span>
                  <span className="font-mono tabular-nums">
                    {cur}
                    {cartTotal.toFixed(2)}
                  </span>
                </div>
              </div>

              <button
                type="submit"
                disabled={placingOrder || cart.length === 0}
                className="w-full h-12 rounded-xl text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 shadow-md"
                style={{ backgroundColor: primary }}
              >
                <ChefHat className="w-4 h-4" />
                {placingOrder
                  ? paymentMethod === 'cash'
                    ? 'Confirming Cash Order...'
                    : 'Opening Payment Gateway...'
                  : paymentMethod === 'cash'
                    ? `Place Cash Order (${cur}${cartTotal.toFixed(2)})`
                    : paymentMethod === 'upi'
                      ? `Proceed to UPI Payment (${cur}${cartTotal.toFixed(2)})`
                      : `Proceed to Card Payment (${cur}${cartTotal.toFixed(2)})`}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* My Orders sheet — persistent customer order recovery */}
      {myOrdersOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-stretch sm:justify-end"
          onClick={() => setMyOrdersOpen(false)}
        >
          <div
            className="w-full max-w-full sm:max-w-md bg-white dark:bg-[#1C1917] max-h-[92vh] sm:max-h-full sm:h-full rounded-t-3xl sm:rounded-none flex flex-col overflow-hidden border-t sm:border-t-0 sm:border-l border-stone-200 dark:border-stone-800 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sm:hidden pt-3 pb-1 flex justify-center">
              <span className="w-10 h-1.5 rounded-full bg-stone-300 dark:bg-stone-700" aria-hidden="true" />
            </div>

            <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between min-w-0">
              <div className="min-w-0">
                <h3 className="font-display text-lg font-bold text-stone-950 dark:text-white">
                  My Orders
                </h3>
                <p className="text-xs text-stone-500 dark:text-stone-400 truncate">
                  {vendor.settings.restaurantName}
                  {myOrders.length > 0 ? ` · ${myOrders.length} order${myOrders.length === 1 ? '' : 's'}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMyOrdersOpen(false)}
                className="w-10 h-10 rounded-xl text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 flex items-center justify-center cursor-pointer shrink-0"
                aria-label="Close my orders"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-5 space-y-3">
              {myOrdersLoading ? (
                <div className="py-14 flex flex-col items-center gap-3 text-stone-500 dark:text-stone-400">
                  <RefreshCw className="w-5 h-5 animate-spin" />
                  <p className="text-sm">Loading your orders…</p>
                </div>
              ) : myOrdersError ? (
                <div className="py-10 flex flex-col items-center gap-3 text-center">
                  <p className="text-sm text-red-600 dark:text-red-400">{myOrdersError}</p>
                  <button
                    type="button"
                    onClick={() => void loadMyOrders()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-bold cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Retry
                  </button>
                </div>
              ) : myOrders.length === 0 ? (
                <div className="py-14 flex flex-col items-center gap-3 text-center">
                  <ClipboardList className="w-8 h-8 text-stone-300 dark:text-stone-600" />
                  <div>
                    <p className="text-sm font-bold text-stone-800 dark:text-stone-200">No orders yet</p>
                    <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                      Orders you place will show up here, even after you close the browser.
                    </p>
                  </div>
                </div>
              ) : (
                myOrders.map((o) => {
                  const meta = ORDER_STATUS_META[o.status] || ORDER_STATUS_META.placed;
                  const itemSummary = o.items
                    .slice(0, 3)
                    .map((i) => `${i.qty}× ${i.name}`)
                    .join(', ');
                  const extraCount = o.items.length - 3;
                  const trackToken = trackTokenFor(o.id);
                  return (
                    <div
                      key={o.id}
                      className="p-3.5 rounded-2xl bg-[#FAF6F0] dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <div className="min-w-0">
                          <p className="font-mono text-xs font-bold text-stone-950 dark:text-white">
                            #{o.orderNumber}
                          </p>
                          <p className="text-[11px] text-stone-500 dark:text-stone-400 truncate">
                            {o.orderType === 'delivery'
                              ? 'Delivery'
                              : o.orderType === 'takeaway'
                                ? 'Takeaway'
                                : `Dine-In${o.tableNumber ? ` · Table ${o.tableNumber}` : ''}`}
                            {' · '}
                            {new Date(o.createdAt).toLocaleString([], {
                              day: 'numeric',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide ${meta.badge}`}
                        >
                          {meta.label}
                        </span>
                      </div>

                      <p className="text-xs text-stone-600 dark:text-stone-300 truncate">
                        {itemSummary}
                        {extraCount > 0 ? ` +${extraCount} more` : ''}
                      </p>

                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-stone-200/70 dark:border-stone-800">
                        <div className="flex items-center gap-2 text-[11px] min-w-0">
                          <span className="font-mono font-bold text-stone-900 dark:text-white tabular-nums">
                            {cur}
                            {o.total.toFixed(2)}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wide ${
                              o.paymentStatus === 'paid'
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                                : 'bg-stone-200/80 text-stone-600 dark:bg-stone-800 dark:text-stone-400'
                            }`}
                          >
                            {o.paymentStatus === 'paid' ? 'Paid' : 'Unpaid'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {trackToken && (
                            <button
                              type="button"
                              onClick={() => void copyTrackLink(o.id)}
                              aria-label="Copy secure tracking link"
                              title="Copy secure tracking link"
                              className="w-8 h-8 rounded-lg flex items-center justify-center text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 cursor-pointer"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => viewMyOrder(o)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-bold text-white cursor-pointer"
                            style={{ backgroundColor: primary }}
                          >
                            Track
                            <ChevronRight className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Offers sheet — every active offer with copy-code claiming */}
      {offersOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center sm:justify-center"
          onClick={() => setOffersOpen(false)}
        >
          <div
            className="w-full max-w-full sm:max-w-md bg-white dark:bg-[#1C1917] max-h-[88vh] sm:max-h-[80vh] rounded-t-3xl sm:rounded-3xl flex flex-col overflow-hidden border-t sm:border border-stone-200 dark:border-stone-800 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sm:hidden pt-3 pb-1 flex justify-center">
              <span className="w-10 h-1.5 rounded-full bg-stone-300 dark:bg-stone-700" aria-hidden="true" />
            </div>

            <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between min-w-0">
              <div className="min-w-0">
                <h3 className="font-display text-lg font-bold text-stone-950 dark:text-white">
                  Offer Center
                </h3>
                <p className="text-xs text-stone-500 dark:text-stone-400 truncate">
                  {vendor.settings.restaurantName}
                  {offerCenterItems.length > 0
                    ? ` · ${offerCenterItems.length} offer${offerCenterItems.length === 1 ? '' : 's'}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOffersOpen(false)}
                className="w-10 h-10 rounded-xl text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 flex items-center justify-center cursor-pointer shrink-0"
                aria-label="Close offers"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-5 space-y-4">
              {offerCenterError && (
                <div className="rounded-2xl border border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-500/10 p-3.5 flex items-start gap-2.5">
                  <p className="flex-1 text-xs font-medium text-red-700 dark:text-red-300">{offerCenterError}</p>
                  <button
                    type="button"
                    onClick={() => void loadOfferCenter()}
                    className="text-xs font-bold text-red-700 dark:text-red-300 underline cursor-pointer shrink-0"
                  >
                    Retry
                  </button>
                </div>
              )}
              {offerCenterLoading && offerCenterItems.length === 0 ? (
                <div className="space-y-3">
                  {[0, 1, 2].map((i) => (
                    <div
                      key={i}
                      className="rounded-2xl border border-stone-200/80 dark:border-stone-800 p-3.5 space-y-3 animate-pulse"
                    >
                      <div className="flex items-start gap-3">
                        <div className="w-11 h-11 rounded-xl bg-stone-200 dark:bg-stone-800" />
                        <div className="flex-1 space-y-2">
                          <div className="h-3.5 w-2/3 rounded bg-stone-200 dark:bg-stone-800" />
                          <div className="h-3 w-1/2 rounded bg-stone-200 dark:bg-stone-800" />
                        </div>
                      </div>
                      <div className="h-9 rounded-xl bg-stone-200 dark:bg-stone-800" />
                    </div>
                  ))}
                </div>
              ) : offerCenterItems.length === 0 && ocExtraHistory.length === 0 ? (
                <div className="py-14 flex flex-col items-center gap-3 text-center">
                  <TicketPercent className="w-8 h-8 text-stone-300 dark:text-stone-600" />
                  <div>
                    <p className="text-sm font-bold text-stone-800 dark:text-stone-200">No offers yet</p>
                    <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                      Check back later — new promo codes appear here automatically.
                    </p>
                  </div>
                </div>
              ) : (
                <>
                  {ocAvailable.length > 0 && (
                    <section className="space-y-2.5">
                      <h4 className="text-[11px] font-bold uppercase tracking-wider text-stone-400 dark:text-stone-500">
                        Available Offers
                      </h4>
                      {ocAvailable.map(renderOfferCenterCard)}
                    </section>
                  )}

                  {ocClaimed.length > 0 && (
                    <section className="space-y-2.5">
                      <h4 className="text-[11px] font-bold uppercase tracking-wider text-stone-400 dark:text-stone-500">
                        Claimed Offers
                      </h4>
                      {ocClaimed.map(renderOfferCenterCard)}
                    </section>
                  )}

                  {(ocUsed.length > 0 || ocExtraHistory.length > 0) && (
                    <section className="space-y-2.5">
                      <h4 className="text-[11px] font-bold uppercase tracking-wider text-stone-400 dark:text-stone-500">
                        Used Offers
                      </h4>
                      {ocUsed.map(renderOfferCenterCard)}
                      {ocExtraHistory.map((h) => (
                        <div
                          key={`${h.offerKey}-${h.orderId || h.createdAt}`}
                          className="rounded-2xl border border-stone-200/60 dark:border-stone-800/60 p-3.5 opacity-80 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2 min-w-0">
                            <p className="font-display text-sm font-bold text-stone-700 dark:text-stone-300 truncate">
                              {h.title || h.code}
                            </p>
                            <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold bg-stone-100 text-stone-500 dark:bg-stone-800 dark:text-stone-400 shrink-0">
                              Already Used
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <div className="flex-1 min-w-0 py-2 px-3 rounded-xl bg-[#FAF6F0] dark:bg-stone-800/80 border border-dashed border-stone-300 dark:border-stone-700 text-center">
                              <span className="font-mono font-bold tracking-wider text-sm text-stone-500 dark:text-stone-400">
                                {h.code}
                              </span>
                            </div>
                            <span className="text-[11px] text-stone-400 shrink-0">
                              {h.discountAmount > 0 ? `−${cur}${h.discountAmount.toFixed(0)}` : ''}
                              {h.redeemedAt || h.createdAt
                                ? ` · ${fmtOfferDate(h.redeemedAt || h.createdAt)}`
                                : ''}
                            </span>
                          </div>
                        </div>
                      ))}
                    </section>
                  )}

                  {ocExpired.length > 0 && (
                    <section className="space-y-2.5">
                      <h4 className="text-[11px] font-bold uppercase tracking-wider text-stone-400 dark:text-stone-500">
                        Expired &amp; Unavailable
                      </h4>
                      {ocExpired.map(renderOfferCenterCard)}
                    </section>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Offer Center toast */}
      {offerToast && (
        <div className="fixed bottom-20 sm:bottom-6 left-1/2 -translate-x-1/2 z-[70] px-4 py-2.5 rounded-xl bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 text-xs font-semibold shadow-xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 dark:text-emerald-600 shrink-0" />
          {offerToast}
        </div>
      )}

      {/* Payment Gateway Modal for UPI & Card Checkout */}
      {payModalMounted && (
        <React.Suspense fallback={null}>
          <LazyPaymentGatewayModal
            open={gatewayModalOpen}
            vendorSlug={vendor.slug}
            intent={gatewayIntent}
            customerName={customerName}
            customerPhone={customerPhone}
            customerEmail={customerEmail}
            primaryColor={primary}
            onClose={() => {
              setGatewayModalOpen(false);
              setGatewayIntent(null);
            }}
            onVerified={({ order, trackingToken }) => finalizeCheckoutSuccess(order, trackingToken)}
          />
        </React.Suspense>
      )}

      {/* Customizable Offer Popup Card Modal */}
      {popupCfg && (
        <OfferPopupModal
          open={offerPopupOpen}
          popup={popupCfg}
          currencySymbol={cur}
          primaryColor={primary}
          onClose={() => setOfferPopupOpen(false)}
          onClaim={(code) => {
            if (code) {
              applyPromoCode(code);
              void recordOfferClaim(code);
            }
          }}
        />
      )}

      {/* Product Detail Sheet (bottom-sheet on mobile, centered on desktop) */}
      {productModalMounted && (
        <React.Suspense fallback={null}>
          <LazyPublicProductModal
            dish={detailDish}
            combo={detailDish ? comboInfoFor(detailDish) : null}
            currency={cur}
            primary={primary}
            orderable={detailDish ? isDishOrderable(detailDish) : false}
            onClose={() => setDetailDish(null)}
            onAdd={(d, q, mods) => addToCartWithOptions(d, q, mods)}
          />
        </React.Suspense>
      )}

      {/* Floating Category Toggle + Compact Side Panel (mobile/tablet only) */}
      <div className="lg:hidden">
        {/* Pill toggle — slides right of the open panel so it never overlaps it */}
        <motion.button
          type="button"
          data-cat-toggle
          aria-label={catDrawerOpen ? 'Close categories' : 'Open categories'}
          aria-expanded={catDrawerOpen}
          onClick={() => setCatDrawerOpen((v) => !v)}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: reduceMotion ? 0 : 0.3, delay: 0.4 }}
          className={`fixed top-1/2 z-40 -translate-y-1/2 flex flex-col items-center justify-center gap-2 rounded-r-xl border border-l-0 border-stone-200/90 dark:border-stone-800 bg-white/95 dark:bg-[#1C1917]/95 backdrop-blur-md px-2 py-3 shadow-lg cursor-pointer select-none touch-manipulation transition-[left] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${catDrawerOpen
              ? 'left-[calc(172px+env(safe-area-inset-left))] sm:left-[calc(184px+env(safe-area-inset-left))] md:left-[calc(196px+env(safe-area-inset-left))]'
              : 'left-[0]'
            }`}
        >

          <motion.span
            animate={
              catDrawerOpen
                ? { rotate: 180 }
                : reduceMotion
                  ? { rotate: 0, x: 0 }
                  : { rotate: 0, x: [0, 3, 0] }
            }
            transition={
              catDrawerOpen || reduceMotion
                ? { duration: reduceMotion ? 0 : 0.25 }
                : {
                  duration: 2.4,
                  repeat: Infinity,
                  ease: 'easeInOut',
                }
            }
            className="flex items-center"
          >
            <ChevronRight className="w-4 h-4 text-stone-700 dark:text-stone-300" />
          </motion.span>

          {/* Vertical category text */}
          <span
            className="text-[10px] font-bold tracking-[0.14em] text-stone-700 dark:text-stone-300"
            style={{ writingMode: 'vertical-rl' }}
          >
            CATEGORIES
          </span>
        </motion.button>

        <AnimatePresence>
          {catDrawerOpen && (
            <motion.aside
              key="cat-drawer"
              data-cat-panel
              role="dialog"
              aria-label="Menu categories"
              initial={{ x: '-115%', opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: '-115%', opacity: 0 }}
              transition={
                reduceMotion
                  ? { duration: 0 }
                  : { duration: 0.32, ease: [0.16, 1, 0.3, 1] }
              }
              className="fixed left-[max(0.75rem,env(safe-area-inset-left))] top-3 bottom-[4.5rem] z-50 w-[148px] sm:w-[160px] md:w-[172px] max-w-[calc(100vw-1.5rem)] bg-[#FAF6F0]/95 dark:bg-[#171615]/95 backdrop-blur-md rounded-2xl border border-stone-200/80 dark:border-stone-800 shadow-2xl flex flex-col overflow-hidden"
            >
              <div className="flex items-center justify-between gap-2 px-3.5 pt-3.5 pb-2.5 border-b border-stone-200/70 dark:border-stone-800">
                <span className="font-display text-[11px] font-bold uppercase tracking-[0.16em] text-stone-500 dark:text-stone-400 truncate">
                  Categories
                </span>
                <button
                  type="button"
                  onClick={() => setCatDrawerOpen(false)}
                  aria-label="Close categories"
                  className="p-1.5 -mr-1 rounded-lg text-stone-500 hover:bg-stone-200/60 dark:hover:bg-stone-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <nav className="flex-1 overflow-y-auto overscroll-contain px-2 py-2">
                {categoryTiles.map((cat) => {
                  const active = activeCategory === cat.name;
                  return (
                    <button
                      key={cat.name}
                      type="button"
                      onClick={() => selectCategory(cat.name)}
                      aria-current={active ? 'true' : undefined}
                      className="w-full flex flex-col items-center gap-1 py-2.5 rounded-xl cursor-pointer group"
                    >
                      <span className="relative block w-14 h-14 sm:w-[4.25rem] sm:h-[4.25rem]">
                        {active && (
                          <motion.span
                            layoutId="cat-active-ring"
                            aria-hidden="true"
                            className="absolute -inset-1 rounded-full pointer-events-none z-10"
                            style={{ border: `2px solid ${primary}` }}
                            transition={
                              reduceMotion
                                ? { duration: 0 }
                                : { type: 'spring', stiffness: 500, damping: 38 }
                            }
                          />
                        )}
                        <span
                          className={`absolute inset-0 rounded-full overflow-hidden transition-shadow duration-200 ${active
                              ? 'shadow-md'
                              : 'border border-stone-200/80 dark:border-stone-700 group-hover:border-stone-300 dark:group-hover:border-stone-600'
                            }`}
                        >
                          {cat.imageUrl ? (
                            <img
                              src={optimizedImageUrl(cat.imageUrl, 256)}
                              alt=""
                              loading="lazy"
                              decoding="async"
                              referrerPolicy="no-referrer"
                              className={`w-full h-full object-cover transition-transform duration-200 ${active ? 'scale-105' : 'group-hover:scale-105'
                                }`}
                            />
                          ) : (
                            <span className="w-full h-full bg-stone-100 dark:bg-stone-800 flex items-center justify-center">
                              <UtensilsCrossed className="w-5 h-5 text-stone-500" />
                            </span>
                          )}
                        </span>
                      </span>
                      <span
                        className={`text-center text-[11px] leading-tight font-semibold px-0.5 break-words transition-colors ${active
                            ? 'font-bold'
                            : 'text-stone-600 dark:text-stone-400 group-hover:text-stone-900 dark:group-hover:text-stone-200'
                          }`}
                        style={active ? { color: primary } : undefined}
                      >
                        {cat.name === 'All' ? 'All Items' : cat.name}
                      </span>
                    </button>
                  );
                })}
              </nav>

              <div className="px-3.5 py-2.5 border-t border-stone-200/70 dark:border-stone-800 text-[10px] text-stone-500 dark:text-stone-400 text-center">
                {filteredDishes.length} {filteredDishes.length === 1 ? 'item' : 'items'} shown
              </div>
            </motion.aside>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
