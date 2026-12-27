import crypto from 'crypto';
import QRCode from 'qrcode';
import type {
  Bill,
  MenuItem,
  Order,
  OrderComboComponent,
  OrderItem,
  OrderType,
  PaymentIntentResponse,
  PublicPaymentCapabilities,
  Vendor,
} from '../src/shared/types.js';
import {
  buildCustomerIdentity,
  commitOfferRedemption,
  findOfferByCode,
  releaseOfferRedemption,
  releaseStaleReservations,
  reserveOfferRedemption,
  resolveCheckoutOfferPool,
  resolveCustomerId,
  validateOfferForCustomer,
  type CustomerIdentity,
} from './offer-redemptions.js';
import { dispatchVendorNotification } from './notifications.js';
import { broadcastEvent } from './realtime.js';
import { defaultOrderTypes, defaultPaymentMethods } from './seed.js';
import { toPaise } from './money.js';
import {
  addBill,
  addOrder,
  ambientSession,
  attachOrderToTableSession,
  formatBillNumber,
  formatOrderNumber,
  getTableByNumber,
  listMenuItems,
  nextSequence,
  stripUndefined,
  upsertCustomerFromOrder,
  withTransaction,
} from './store.js';
import { OfferRedemptionModel, PaymentIntentModel, PaymentModel } from './models.js';
import { isComboOnlyProduct } from './menu-visibility.js';

const GATEWAY_HMAC_SECRET =
  process.env.PAYMENT_GATEWAY_SECRET && process.env.PAYMENT_GATEWAY_SECRET.trim().length >= 16
    ? process.env.PAYMENT_GATEWAY_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

const INTENT_TTL_MS = 15 * 60 * 1000; // 15 minutes

/** Offer/coupon validation failure surfaced to the checkout UI as a 400. */
export class OfferLimitError extends Error {
  readonly status = 400;
  constructor(message: string) {
    super(message);
    this.name = 'OfferLimitError';
  }
}

export interface PublicOrderRequestBody {
  orderType?: OrderType;
  tableNumber?: string;
  deliveryAddress?: string;
  paymentMethod?: 'cash' | 'card' | 'upi';
  promoCode?: string;
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
  items?: { menuItemId: string; qty: number; modifierIds?: string[]; notes?: string }[];
}

export interface ComputedOrderDraft {
  orderType: OrderType;
  tableId?: string;
  tableNumber: string;
  deliveryAddress?: string;
  deliveryFee: number;
  paymentMethod: 'cash' | 'card' | 'upi';
  customerName: string;
  customerPhone?: string;
  customerEmail?: string;
  items: OrderItem[];
  subtotal: number;
  discountAmount: number;
  appliedPromoCode?: string;
  /** Hashed customer identity captured at draft time for offer limit checks. */
  offerIdentity?: CustomerIdentity;
  /** Persistent QR-menu customer session id (server-resolved, never client-supplied). */
  customerSessionId?: string;
  taxPercentage: number;
  taxAmount: number;
  total: number;
  currencyCode: string;
  currencySymbol: string;
}

interface StoredPaymentIntent {
  _id: string;
  vendorId: string;
  vendorSlug?: string;
  provider: 'razorpay' | 'stripe' | 'built_in';
  paymentMethod: 'upi' | 'card';
  amountMinor: number;
  currencyCode: string;
  draft: ComputedOrderDraft;
  razorpayOrderId?: string;
  stripePaymentIntentId?: string;
  upiId?: string;
  status: 'pending' | 'processing' | 'consumed';
  createdAt: Date;
  expiresAt: Date;
  consumedAt?: Date;
}

// Payment intents are persisted in the `paymentIntents` collection so they
// survive restarts and are visible to every serverless instance (the old
// in-memory Map broke verification whenever a different instance handled it).
function pruneExpiredIntents(): void {
  // Fire-and-forget cleanup of intents expired >1h (TTL index removes the rest).
  PaymentIntentModel.deleteMany({
    expiresAt: { $lt: new Date(Date.now() - 3600_000) },
  }).catch(() => {});
  // Release offer redemption slots held by dead payment sessions.
  void releaseStaleReservations().catch(() => {});
  // Recover intents stuck in 'processing' past their expiry — a crashed or
  // abandoned verification must never hold a coupon reservation forever.
  void sweepStaleProcessingIntents().catch(() => {});
}

/**
 * Intents in 'processing' whose expiry has passed can never complete
 * (verify rejects expired intents), so delete them and release any offer
 * redemption reserved against them.
 */
async function sweepStaleProcessingIntents(limit = 100): Promise<number> {
  const stale = (await PaymentIntentModel.find({
    status: 'processing',
    expiresAt: { $lt: new Date() },
  })
    .select({ _id: 1 })
    .limit(limit)
    .lean()) as unknown as { _id: string }[];
  let swept = 0;
  for (const intent of stale) {
    await PaymentIntentModel.deleteOne({ _id: intent._id, status: 'processing' }).catch(() => {});
    await releaseOfferRedemption(intent._id).catch(() => {});
    swept += 1;
  }
  return swept;
}

function resolveCurrencyCode(symbol: string): string {
  if (symbol === '$') return 'USD';
  if (symbol === '€') return 'EUR';
  if (symbol === '£') return 'GBP';
  return 'INR';
}

function getRazorpayCredentials(): { keyId: string; keySecret: string } | null {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim() || '';
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim() || '';
  if (!keyId || !keySecret) return null;
  return { keyId, keySecret };
}

function getStripeCredentials(): { publishableKey: string; secretKey: string } | null {
  const publishableKey = process.env.STRIPE_PUBLISHABLE_KEY?.trim() || '';
  const secretKey = process.env.STRIPE_SECRET_KEY?.trim() || '';
  if (!publishableKey || !secretKey) return null;
  return { publishableKey, secretKey };
}

export function getPublicPaymentCapabilities(): PublicPaymentCapabilities {
  const rzp = getRazorpayCredentials();
  const stripe = getStripeCredentials();
  return {
    razorpayEnabled: Boolean(rzp),
    razorpayKeyId: rzp?.keyId,
    stripeEnabled: Boolean(stripe),
    stripePublishableKey: stripe?.publishableKey,
  };
}

function signIntentToken(intentId: string, vendorId: string, amountMinor: number): string {
  const payload = `${intentId}:${vendorId}:${amountMinor}`;
  return crypto.createHmac('sha256', GATEWAY_HMAC_SECRET).update(payload).digest('base64url');
}

function verifyIntentToken(intentId: string, vendorId: string, amountMinor: number, token: string): boolean {
  if (!token) return false;
  const expected = signIntentToken(intentId, vendorId, amountMinor);
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function luhnCheck(digits: string): boolean {
  if (!/^\d{13,19}$/.test(digits)) return false;
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let digit = Number(digits[i]);
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

function isValidExpiry(expiry: string): boolean {
  const match = expiry.trim().match(/^(\d{2})\s*\/\s*(\d{2}|\d{4})$/);
  if (!match) return false;
  const month = Number(match[1]);
  if (month < 1 || month > 12) return false;
  let year = Number(match[2]);
  if (match[2].length === 2) year += 2000;
  const now = new Date();
  const curYear = now.getFullYear();
  const curMonth = now.getMonth() + 1;
  return year > curYear || (year === curYear && month >= curMonth);
}

export interface OrderLineInput {
  menuItemId: string;
  qty?: number;
  modifierIds?: string[];
  notes?: string;
}

/**
 * Resolve client-submitted order lines against the vendor's server-side menu.
 * Shared by public checkout (orders / payment-intent / payment-verify) and
 * POS billing so both enforce identical rules:
 *
 *  - Unknown ids are skipped; callers decide whether an empty result is an
 *    error ('Selected items are no longer available.' / 'No valid menu
 *    items selected.').
 *  - Combo-only components are NEVER orderable standalone — this is a hard
 *    validation error, not a silent skip, so clients get a clear 400 instead
 *    of a partial order.
 *  - Combo products snapshot their components at order time so later menu
 *    edits never rewrite order history. Component prices come from the
 *    server-side menu — never from the client.
 */
export function resolveOrderLines(
  menu: MenuItem[],
  lines: OrderLineInput[],
  opts?: { requireAvailable?: boolean; clampQty?: boolean }
): { items: OrderItem[] } | { error: string } {
  const requireAvailable = opts?.requireAvailable === true;
  const clampQty = opts?.clampQty !== false;
  const menuMap = new Map(menu.map((m) => [m.id, m]));
  const resolvedItems: OrderItem[] = [];
  for (const line of lines) {
    const dish = menuMap.get(line.menuItemId);
    if (!dish) continue;
    if (isComboOnlyProduct(dish)) {
      return {
        error: `"${dish.name}" is a combo-only item and cannot be ordered on its own.`,
      };
    }
    if (requireAvailable && !dish.available) continue;
    const qty = clampQty
      ? Math.max(1, Math.min(99, Math.floor(Number(line.qty) || 1)))
      : Math.max(1, Number(line.qty) || 1);
    const mods = (line.modifierIds || [])
      .map((mid) => dish.modifiers.find((m) => m.id === mid))
      .filter((m): m is NonNullable<typeof m> => Boolean(m))
      .map((m) => ({ name: m.name, price: m.price }));
    const unitWithMods = (dish.price ?? 0) + mods.reduce((s, m) => s + m.price, 0);

    let comboItems: OrderComboComponent[] | undefined;
    let comboOriginalTotal: number | undefined;
    if ((dish.productType || 'single') === 'combo' && Array.isArray(dish.comboItems) && dish.comboItems.length) {
      const snapshot: OrderComboComponent[] = [];
      let perComboOriginal = 0;
      let allComponentsPriced = true;
      let comboValid = true;
      for (const comp of dish.comboItems) {
        const component = menuMap.get(comp.menuItemId);
        if (!component || (component.productType || 'single') === 'combo' || component.available === false) {
          comboValid = false;
          break;
        }
        const compQtyRaw = Math.max(1, Math.min(99, Math.floor(Number(comp.qty) || 1)));
        snapshot.push({
          menuItemId: component.id,
          name: component.name,
          qty: compQtyRaw * qty,
          unitPrice: component.price ?? null,
        });
        if (component.price == null) {
          allComponentsPriced = false;
        } else {
          perComboOriginal += component.price * compQtyRaw;
        }
      }
      if (!comboValid || snapshot.length === 0) continue;
      comboItems = snapshot;
      // "Original total" is only meaningful when every component has an
      // individual price — otherwise we must not show misleading savings.
      comboOriginalTotal = allComponentsPriced ? Number((perComboOriginal * qty).toFixed(2)) : undefined;
    }

    resolvedItems.push({
      menuItemId: dish.id,
      name: dish.name,
      qty,
      unitPrice: dish.price ?? 0,
      modifiers: mods,
      lineTotal: Number((unitWithMods * qty).toFixed(2)),
      notes: line.notes?.trim() || undefined,
      isCombo: comboItems ? true : undefined,
      comboItems,
      comboOriginalTotal,
    });
  }
  return { items: resolvedItems };
}

export async function computeVendorOrderDraft(
  vendor: Vendor,
  body: PublicOrderRequestBody,
  customerSession?: { id: string } | null
): Promise<{ draft?: ComputedOrderDraft; error?: string; status?: number }> {
  if (!body.customerName?.trim()) {
    return { error: 'Please enter your name to place the order.', status: 400 };
  }
  if (!Array.isArray(body.items) || body.items.length === 0) {
    return { error: 'Your cart is empty.', status: 400 };
  }

  const otConfig = vendor.settings.orderTypes || defaultOrderTypes();
  const orderType: OrderType =
    body.orderType === 'takeaway' || body.orderType === 'delivery' || body.orderType === 'dine_in'
      ? body.orderType
      : 'dine_in';

  if (
    (orderType === 'dine_in' && !otConfig.dineIn) ||
    (orderType === 'takeaway' && !otConfig.takeaway) ||
    (orderType === 'delivery' && !otConfig.delivery)
  ) {
    return {
      error: `${orderType.replace('_', '-')} ordering is currently disabled for this venue.`,
      status: 400,
    };
  }

  if (orderType === 'delivery' && !body.deliveryAddress?.trim()) {
    return { error: 'Please enter a delivery address.', status: 400 };
  }

  const pmConfig = vendor.settings.paymentMethods || defaultPaymentMethods();
  const paymentMethod: 'cash' | 'card' | 'upi' =
    body.paymentMethod === 'cash' || body.paymentMethod === 'card' || body.paymentMethod === 'upi'
      ? body.paymentMethod
      : pmConfig.upi
        ? 'upi'
        : pmConfig.card
          ? 'card'
          : 'cash';

  if (
    (paymentMethod === 'cash' && !pmConfig.cash) ||
    (paymentMethod === 'card' && !pmConfig.card) ||
    (paymentMethod === 'upi' && !pmConfig.upi)
  ) {
    return { error: `${paymentMethod.toUpperCase()} payment is unavailable for this venue.`, status: 400 };
  }

  const menu = await listMenuItems(vendor.id);
  const resolved = resolveOrderLines(menu, body.items || [], { requireAvailable: true });
  if ('error' in resolved) {
    return { error: resolved.error, status: 400 };
  }
  const resolvedItems = resolved.items;

  if (resolvedItems.length === 0) {
    return { error: 'Selected items are no longer available.', status: 400 };
  }

  const table =
    orderType === 'dine_in' && body.tableNumber
      ? await getTableByNumber(vendor.id, body.tableNumber)
      : undefined;

  const subtotal = Number(resolvedItems.reduce((s, i) => s + i.lineTotal, 0).toFixed(2));
  let discountAmount = 0;
  let appliedPromoCode: string | undefined;
  let offerIdentity: CustomerIdentity | undefined;
  const requestedCode = body.promoCode?.trim().toUpperCase();
  if (requestedCode) {
    // Offers now include vendor offers, vendor popup, platform offers and the
    // platform popup — resolved server-side so the client cannot inject codes.
    const identityInput = {
      customerName: body.customerName,
      customerPhone: body.customerPhone,
      customerEmail: body.customerEmail,
      customerSessionId: customerSession?.id,
    };
    const customerId = await resolveCustomerId(vendor.id, identityInput);
    const check = await validateOfferForCustomer({
      vendor,
      code: requestedCode,
      subtotal,
      identity: { ...identityInput, customerId },
    });
    if (check.valid) {
      discountAmount = check.discountAmount || 0;
      appliedPromoCode = check.code;
      offerIdentity = buildCustomerIdentity({ ...identityInput, customerId });
    } else if (check.reason && check.reason !== 'This promo code is not valid for this restaurant.') {
      // The code matches a real offer but failed validation (expired, inactive,
      // minimum order, per-customer or total redemption limit reached).
      return { error: check.reason, status: 400 };
    }
    // Unknown codes are ignored silently, preserving previous checkout UX.
  }

  const taxableSubtotal = Math.max(0, subtotal - discountAmount);
  const taxPercentage = vendor.settings.taxPercentage;
  const taxAmount = Number(((taxableSubtotal * taxPercentage) / 100).toFixed(2));
  const deliveryFee =
    orderType === 'delivery'
      ? otConfig.freeDeliveryAbove > 0 && subtotal >= otConfig.freeDeliveryAbove
        ? 0
        : otConfig.deliveryFee
      : 0;
  const total = Number((taxableSubtotal + taxAmount + deliveryFee).toFixed(2));

  return {
    draft: {
      orderType,
      tableId: table?.id,
      tableNumber:
        orderType === 'dine_in'
          ? table?.number || body.tableNumber?.trim() || 'T1'
          : orderType === 'delivery'
            ? 'Delivery'
            : 'Takeaway',
      deliveryAddress: orderType === 'delivery' ? body.deliveryAddress?.trim() : undefined,
      deliveryFee,
      paymentMethod,
      customerName: body.customerName.trim(),
      customerPhone: body.customerPhone?.trim() || undefined,
      customerEmail: body.customerEmail?.trim() || undefined,
      items: resolvedItems,
      subtotal,
      discountAmount,
      appliedPromoCode,
      offerIdentity,
      taxPercentage,
      taxAmount,
      total,
      currencyCode: resolveCurrencyCode(vendor.settings.currencySymbol),
      currencySymbol: vendor.settings.currencySymbol,
    },
  };
}

function selectProviderForVendor(vendor: Vendor): 'razorpay' | 'stripe' | 'built_in' {
  const pref = vendor.settings.paymentMethods?.gatewayProvider || 'auto';
  const rzp = getRazorpayCredentials();
  const stripe = getStripeCredentials();

  if (pref === 'built_in') return 'built_in';
  if (pref === 'razorpay') return rzp ? 'razorpay' : 'built_in';
  if (pref === 'stripe') return stripe ? 'stripe' : 'built_in';

  // 'auto'
  if (rzp) return 'razorpay';
  if (stripe) return 'stripe';
  return 'built_in';
}

export async function createGatewayIntent(
  vendor: Vendor,
  draft: ComputedOrderDraft
): Promise<PaymentIntentResponse> {
  pruneExpiredIntents();

  if (draft.paymentMethod !== 'upi' && draft.paymentMethod !== 'card') {
    throw new Error('Gateway intent is only required for online UPI or Card payments.');
  }

  const intentId = `pi_${Date.now().toString(36)}_${crypto.randomBytes(5).toString('hex')}`;
  const amountMinor = Math.max(100, Math.round(draft.total * 100));
  const now = Date.now();
  const expiresAt = now + INTENT_TTL_MS;
  let provider = selectProviderForVendor(vendor);

  let razorpayOrderId: string | undefined;
  let razorpayKeyId: string | undefined;
  let stripeClientSecret: string | undefined;
  let stripePublishableKey: string | undefined;
  let stripePaymentIntentId: string | undefined;

  if (provider === 'razorpay') {
    const rzp = getRazorpayCredentials();
    if (rzp) {
      const auth = Buffer.from(`${rzp.keyId}:${rzp.keySecret}`).toString('base64');
      const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: amountMinor,
          currency: draft.currencyCode,
          receipt: intentId,
          notes: {
            vendorSlug: vendor.slug,
            paymentMethod: draft.paymentMethod,
            customerName: draft.customerName,
          },
        }),
      });
      if (!rzpRes.ok) {
        const errBody = await rzpRes.text().catch(() => '');
        throw new Error(`Razorpay order initialization failed (${rzpRes.status}): ${errBody.slice(0, 120)}`);
      }
      const rzpOrder = (await rzpRes.json()) as { id: string };
      razorpayOrderId = rzpOrder.id;
      razorpayKeyId = rzp.keyId;
    } else {
      provider = 'built_in';
    }
  } else if (provider === 'stripe') {
    const stripe = getStripeCredentials();
    if (stripe) {
      const form = new URLSearchParams();
      form.set('amount', String(amountMinor));
      form.set('currency', draft.currencyCode.toLowerCase());
      form.set('automatic_payment_methods[enabled]', 'true');
      form.set('metadata[vendorSlug]', vendor.slug);
      form.set('metadata[intentId]', intentId);
      form.set('metadata[paymentMethod]', draft.paymentMethod);

      const stripeRes = await fetch('https://api.stripe.com/v1/payment_intents', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${stripe.secretKey}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
      });
      if (!stripeRes.ok) {
        const errBody = await stripeRes.text().catch(() => '');
        throw new Error(`Stripe PaymentIntent failed (${stripeRes.status}): ${errBody.slice(0, 120)}`);
      }
      const pi = (await stripeRes.json()) as { id: string; client_secret: string };
      stripePaymentIntentId = pi.id;
      stripeClientSecret = pi.client_secret;
      stripePublishableKey = stripe.publishableKey;
    } else {
      provider = 'built_in';
    }
  }

  let upiId: string | undefined;
  let upiUri: string | undefined;
  let upiQrDataUrl: string | undefined;

  if (provider === 'built_in' && draft.paymentMethod === 'upi') {
    upiId =
      vendor.settings.paymentMethods?.upiId?.trim() ||
      `${vendor.slug.replace(/[^a-z0-9]/gi, '').toLowerCase()}@upi`;
    const params = new URLSearchParams({
      pa: upiId,
      pn: vendor.settings.restaurantName.slice(0, 48),
      am: draft.total.toFixed(2),
      cu: draft.currencyCode,
      tn: `Order at ${vendor.settings.restaurantName}`.slice(0, 48),
      tr: intentId.slice(0, 28),
    });
    upiUri = `upi://pay?${params.toString()}`;
    upiQrDataUrl = await QRCode.toDataURL(upiUri, {
      width: 320,
      margin: 2,
      color: { dark: '#0F172A', light: '#FFFFFF' },
    });
  }

  const clientToken = signIntentToken(intentId, vendor.id, amountMinor);

  // Reserve the offer redemption slot BEFORE persisting the intent so
  // concurrent checkouts cannot exceed per-customer or total limits. The
  // reservation is released automatically if the intent insert fails, the
  // payment expires, or verification never completes.
  if (draft.appliedPromoCode) {
    const pool = await resolveCheckoutOfferPool(vendor);
    const offer = findOfferByCode(pool, draft.appliedPromoCode);
    if (!offer) {
      throw new OfferLimitError('This offer is no longer available. Please remove the promo code and try again.');
    }
    // The draft-time identity was built before the customer session was
    // resolved — always rebuild it here so the persistent-session identifier
    // is included in the per-customer limit check.
    const identity = buildCustomerIdentity({
      customerName: draft.customerName,
      customerPhone: draft.customerPhone,
      customerEmail: draft.customerEmail,
      customerId:
        draft.offerIdentity?.customerId ||
        (await resolveCustomerId(vendor.id, {
          customerName: draft.customerName,
          customerPhone: draft.customerPhone,
          customerEmail: draft.customerEmail,
        })),
      customerSessionId: draft.customerSessionId,
    });
    const reservation = await reserveOfferRedemption({
      offer,
      vendor,
      subtotal: draft.subtotal,
      discountAmount: draft.discountAmount,
      identity,
      reservationKey: intentId,
      status: 'reserved',
    });
    if (!reservation.ok) {
      throw new OfferLimitError(reservation.reason);
    }
  }

  try {
    await PaymentIntentModel.insertMany([stripUndefined({
    _id: intentId,
    vendorId: vendor.id,
    vendorSlug: vendor.slug,
    provider,
    paymentMethod: draft.paymentMethod,
    amountMinor,
    currencyCode: draft.currencyCode,
    draft,
    razorpayOrderId,
    stripePaymentIntentId,
    upiId,
      status: 'pending',
      createdAt: new Date(now),
      expiresAt: new Date(expiresAt),
    })]);
  } catch (err) {
    await releaseOfferRedemption(intentId).catch(() => {});
    throw err;
  }

  return {
    intentId,
    clientToken,
    provider,
    paymentMethod: draft.paymentMethod,
    amount: draft.total,
    currencyCode: draft.currencyCode,
    currencySymbol: draft.currencySymbol,
    expiresAt: new Date(expiresAt).toISOString(),
    restaurantName: vendor.settings.restaurantName,
    upiUri,
    upiQrDataUrl,
    upiId,
    razorpayOrderId,
    razorpayKeyId,
    stripeClientSecret,
    stripePublishableKey,
    breakdown: {
      subtotal: draft.subtotal,
      discountAmount: draft.discountAmount,
      taxPercentage: draft.taxPercentage,
      taxAmount: draft.taxAmount,
      deliveryFee: draft.deliveryFee,
      total: draft.total,
    },
  };
}

export interface VerifyGatewayPayload {
  intentId: string;
  clientToken: string;
  // Built-in UPI
  payerUpiId?: string;
  // Built-in Card (validated & stripped to last4 immediately — never persisted)
  cardholderName?: string;
  cardNumber?: string;
  cardExpiry?: string;
  cardCvv?: string;
  // Razorpay
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  razorpaySignature?: string;
  // Stripe
  stripePaymentIntentId?: string;
}

export async function verifyAndFinalizeGatewayPayment(
  vendor: Vendor,
  payload: VerifyGatewayPayload
): Promise<{ order?: Order; bill?: Bill | null; trackingToken?: string; error?: string; status?: number }> {
  pruneExpiredIntents();

  const intent = (await PaymentIntentModel.findById(payload.intentId).lean()) as StoredPaymentIntent | null;
  if (!intent || intent.vendorId !== vendor.id) {
    return { error: 'Payment session not found or expired. Please try again.', status: 404 };
  }
  if (intent.expiresAt.getTime() < Date.now()) {
    await PaymentIntentModel.deleteOne({ _id: intent._id }).catch(() => {});
    // Free any offer redemption reserved for this session.
    await releaseOfferRedemption(intent._id).catch(() => {});
    return { error: 'Payment session expired. Please initiate a fresh payment.', status: 410 };
  }
  if (intent.status === 'consumed') {
    return { error: 'This payment session has already been completed.', status: 409 };
  }
  if (intent.status === 'processing') {
    return { error: 'Payment verification is already in progress.', status: 409 };
  }
  if (!verifyIntentToken(intent._id, vendor.id, intent.amountMinor, payload.clientToken)) {
    return { error: 'Invalid payment security token.', status: 403 };
  }

  // Atomic claim: only one verifier can move pending -> processing.
  const claimed = await PaymentIntentModel.findOneAndUpdate(
    { _id: intent._id, status: 'pending' },
    { $set: { status: 'processing' } },
    { new: true }
  );
  if (!claimed) {
    return { error: 'Payment verification is already in progress.', status: 409 };
  }
  const revertIntent = () =>
    PaymentIntentModel.updateOne({ _id: intent._id }, { $set: { status: 'pending' } }).catch(() => {});

  try {
    let paymentGateway = 'built_in';
    let paymentTransactionId = '';
    let paymentLast4: string | undefined;

    if (intent.provider === 'razorpay') {
      const rzp = getRazorpayCredentials();
      if (!rzp || !intent.razorpayOrderId) {
        await revertIntent();
        return { error: 'Razorpay gateway is not configured on the server.', status: 500 };
      }
      const orderId = payload.razorpayOrderId?.trim() || '';
      const paymentId = payload.razorpayPaymentId?.trim() || '';
      const signature = payload.razorpaySignature?.trim() || '';
      if (orderId !== intent.razorpayOrderId || !paymentId || !signature) {
        await revertIntent();
        return { error: 'Missing Razorpay payment confirmation details.', status: 400 };
      }
      const expectedSig = crypto
        .createHmac('sha256', rzp.keySecret)
        .update(`${orderId}|${paymentId}`)
        .digest('hex');
      const a = Buffer.from(signature, 'utf8');
      const b = Buffer.from(expectedSig, 'utf8');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        await revertIntent();
        return { error: 'Payment signature verification failed.', status: 400 };
      }
      paymentGateway = 'razorpay';
      paymentTransactionId = paymentId;
    } else if (intent.provider === 'stripe') {
      const stripe = getStripeCredentials();
      if (!stripe || !intent.stripePaymentIntentId) {
        await revertIntent();
        return { error: 'Stripe gateway is not configured on the server.', status: 500 };
      }
      const submittedPiId = payload.stripePaymentIntentId?.trim() || intent.stripePaymentIntentId;
      if (submittedPiId !== intent.stripePaymentIntentId) {
        await revertIntent();
        return { error: 'Mismatched Stripe PaymentIntent.', status: 400 };
      }
      const res = await fetch(
        `https://api.stripe.com/v1/payment_intents/${encodeURIComponent(intent.stripePaymentIntentId)}?expand[]=latest_charge`,
        {
          headers: { Authorization: `Bearer ${stripe.secretKey}` },
        }
      );
      if (!res.ok) {
        await revertIntent();
        return { error: 'Unable to verify payment with Stripe.', status: 502 };
      }
      const piData = (await res.json()) as {
        id: string;
        status: string;
        amount_received: number;
        latest_charge?: { payment_method_details?: { card?: { last4?: string } } };
      };
      if (piData.status !== 'succeeded' || piData.amount_received < intent.amountMinor) {
        await revertIntent();
        return { error: `Stripe payment status is "${piData.status}", not succeeded.`, status: 402 };
      }
      paymentGateway = 'stripe';
      paymentTransactionId = piData.id;
      paymentLast4 = piData.latest_charge?.payment_method_details?.card?.last4;
    } else if (intent.paymentMethod === 'upi') {
      const payerVpa = payload.payerUpiId?.trim() || '';
      if (payerVpa && !/^[a-zA-Z0-9._-]{2,}@[a-zA-Z]{2,}$/.test(payerVpa)) {
        await revertIntent();
        return { error: 'Please enter a valid UPI ID (for example, name@okaxis).', status: 400 };
      }
      paymentGateway = 'tablecraft_upi';
      paymentTransactionId = `TXN-UPI-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    } else {
      // Built-in Card verification: validate & immediately drop PAN/CVV, keeping ONLY last4
      const holder = payload.cardholderName?.trim() || '';
      const rawDigits = (payload.cardNumber || '').replace(/\D/g, '');
      const expiry = payload.cardExpiry?.trim() || '';
      const cvv = (payload.cardCvv || '').trim();

      if (holder.length < 2) {
        await revertIntent();
        return { error: 'Please enter the cardholder name.', status: 400 };
      }
      if (!luhnCheck(rawDigits)) {
        await revertIntent();
        return { error: 'Invalid card number. Please check the digits and try again.', status: 400 };
      }
      if (!isValidExpiry(expiry)) {
        await revertIntent();
        return { error: 'Card expiry date is invalid or has already passed.', status: 400 };
      }
      if (!/^\d{3,4}$/.test(cvv)) {
        await revertIntent();
        return { error: 'Please enter a valid 3 or 4 digit CVV.', status: 400 };
      }

      paymentLast4 = rawDigits.slice(-4);
      paymentGateway = 'tablecraft_card';
      paymentTransactionId = `TXN-CARD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    }

    const finalized = await finalizePublicOrder({
      vendor,
      draft: intent.draft,
      paymentStatus: 'paid',
      paymentGateway,
      paymentTransactionId,
      paymentLast4,
      paymentVerifiedAt: new Date().toISOString(),
      intentId: intent._id,
    });

    return { order: finalized.order, bill: finalized.bill, trackingToken: finalized.trackingToken };
  } catch (err) {
    await revertIntent();
    // If order finalization failed, release the offer reservation so the
    // customer does not permanently lose their redemption slot. A successful
    // retry will re-commit the same reservation (idempotent by intent id).
    // Any 'reserved' offer redemption stays reserved: the intent reverts to
    // 'pending' and the same reservationKey (intent id) makes a verification
    // retry idempotent. Expired intents release the reservation explicitly.
    throw err;
  }
}

export async function finalizePublicOrder(params: {
  vendor: Vendor;
  draft: ComputedOrderDraft;
  paymentStatus: 'paid' | 'unpaid';
  paymentGateway?: string;
  paymentTransactionId?: string;
  paymentLast4?: string;
  paymentVerifiedAt?: string;
  intentId?: string;
}): Promise<{ order: Order; bill: Bill | null; trackingToken?: string }> {
  const { vendor, draft, paymentStatus, paymentGateway, paymentTransactionId, paymentLast4, paymentVerifiedAt, intentId } =
    params;

  const now = new Date().toISOString();
  const year = new Date().getFullYear();

  // Per-order tracking token for secure cross-device recovery. Only the
  // SHA-256 hash is persisted on the order; the raw token is returned to the
  // customer once in the checkout response.
  const trackingToken = `tkt_${crypto.randomBytes(24).toString('base64url')}`;
  const trackTokenHash = crypto.createHash('sha256').update(trackingToken).digest('hex');

  // ---- Atomic write phase: order + optional bill + payment + table + customer ----
  const { order, createdBill, customer, updatedTable } = await withTransaction(async () => {
    const orderSeq = await nextSequence(vendor.id, 'order');
    const orderId = `ord-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;

    const order: Order = {
      id: orderId,
      vendorId: vendor.id,
      orderNumber: formatOrderNumber(year, orderSeq),
      source: 'qr',
      orderType: draft.orderType,
      tableId: draft.tableId,
      tableNumber: draft.tableNumber,
      deliveryAddress: draft.deliveryAddress,
      deliveryFee: draft.deliveryFee,
      customerName: draft.customerName,
      customerPhone: draft.customerPhone,
      customerEmail: draft.customerEmail,
      items: draft.items,
      subtotal: draft.subtotal,
      taxPercentage: draft.taxPercentage,
      taxAmount: draft.taxAmount,
      discountAmount: draft.discountAmount,
      promoCode: draft.appliedPromoCode,
      total: draft.total,
      status: 'placed',
      paymentStatus,
      paymentMode: draft.paymentMethod,
      paymentGateway,
      paymentTransactionId,
      paymentLast4,
      paymentVerifiedAt,
      customerSessionId: draft.customerSessionId,
      trackTokenHash,
      createdAt: now,
      updatedAt: now,
    };

    let createdBill: Bill | null = null;
    if (paymentStatus === 'paid') {
      const billSeq = await nextSequence(vendor.id, 'bill');
      createdBill = {
        id: `bill-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 4)}`,
        vendorId: vendor.id,
        billNumber: formatBillNumber(year, billSeq),
        orderType: draft.orderType,
        tableId: order.tableId,
        tableNumber: order.tableNumber,
        deliveryAddress: order.deliveryAddress,
        deliveryFee: draft.deliveryFee,
        orderIds: [order.id],
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        customerEmail: order.customerEmail,
        items: order.items,
        subtotal: order.subtotal,
        discountAmount: draft.discountAmount,
        taxPercentage: order.taxPercentage,
        taxAmount: order.taxAmount,
        total: order.total,
        paymentMode: draft.paymentMethod,
        paymentGateway,
        paymentTransactionId,
        paymentLast4,
        vendorSnapshot: {
          restaurantName: vendor.settings.restaurantName,
          address: vendor.settings.address,
          gstin: vendor.settings.gstin,
          phone: vendor.settings.phone,
          currencySymbol: vendor.settings.currencySymbol,
        },
        createdAt: now,
      };
      order.billId = createdBill.id;
      await addBill(createdBill);

      // One payment document per successful tender (integer paise authoritative).
      const amountPaise = toPaise(order.total);
      if (amountPaise !== null && amountPaise > 0) {
        await PaymentModel.insertMany([
          stripUndefined({
            _id: `pay-${createdBill.id}`,
            vendorId: vendor.id,
            billId: createdBill.id,
            orderId: order.id,
            method: draft.paymentMethod,
            amountPaise,
            amount: order.total,
            currency: draft.currencyCode === 'INR' ? 'INR' : draft.currencyCode,
            status: 'settled',
            transactionId: paymentTransactionId || undefined,
            gateway: paymentGateway,
            last4: paymentLast4,
            idempotencyKey: `order-${order.id}`,
            createdAt: now,
            updatedAt: now,
          }),
        ], { session: ambientSession() });
      }
    }

    // Dining session: a dine-in order on a table joins (or atomically opens)
    // the table's current occupancy epoch via attachOrderToTableSession —
    // concurrent orders at a vacant table always converge on one session id.
    let updatedTable: Awaited<ReturnType<typeof attachOrderToTableSession>>['table'] = null;
    if (draft.tableId && draft.orderType === 'dine_in') {
      const attach = await attachOrderToTableSession(vendor.id, draft.tableId, order.id);
      updatedTable = attach.table;
      order.diningSessionId = attach.diningSessionId ?? updatedTable?.activeSessionId;
    }

    await addOrder(order);

    const customer = await upsertCustomerFromOrder(order);

    // ---- Offer redemption ----
    // Gateway checkouts reserved a slot at intent creation (reservationKey =
    // intentId); commit it to this order idempotently. Cash orders reserve and
    // redeem atomically here. Payment retries/webhooks cannot double-count
    // because reservationKey is unique.
    if (draft.appliedPromoCode) {
      if (intentId) {
        await commitOfferRedemption({ reservationKey: intentId, orderId: order.id });
      } else {
        const pool = await resolveCheckoutOfferPool(vendor);
        const offer = findOfferByCode(pool, draft.appliedPromoCode);
        if (!offer) {
          throw new OfferLimitError('This offer is no longer available. Please remove the promo code and try again.');
        }
        const identity = buildCustomerIdentity({
          customerName: draft.customerName,
          customerPhone: draft.customerPhone,
          customerEmail: draft.customerEmail,
          customerId:
            draft.offerIdentity?.customerId ||
            (await resolveCustomerId(vendor.id, {
              customerName: draft.customerName,
              customerPhone: draft.customerPhone,
              customerEmail: draft.customerEmail,
            })),
          customerSessionId: draft.customerSessionId,
        });
        const reservation = await reserveOfferRedemption({
          offer,
          vendor,
          subtotal: draft.subtotal,
          discountAmount: draft.discountAmount,
          identity,
          reservationKey: order.id,
          orderId: order.id,
          status: 'redeemed',
        });
        if (!reservation.ok) {
          throw new OfferLimitError(reservation.reason);
        }
      }
    }

    // Mark the payment intent consumed atomically with the order writes.
    if (intentId) {
      await PaymentIntentModel.updateOne(
        { _id: intentId },
        { $set: { status: 'consumed', consumedAt: new Date() } },
        { session: ambientSession() }
      );
    }

    return { order, createdBill, customer, updatedTable };
  });

  // ---- Post-commit: realtime events + notifications (never inside tx) ----
  if (updatedTable) {
    broadcastEvent({ type: 'table:updated', vendorId: vendor.id, payload: updatedTable }, [`vendor:${vendor.id}`]);
  }
  broadcastEvent({ type: 'crm:updated', vendorId: vendor.id, payload: customer }, [`vendor:${vendor.id}`]);
  broadcastEvent(
    { type: 'order:created', vendorId: vendor.id, orderId: order.id, payload: order },
    [`vendor:${vendor.id}`]
  );
  if (createdBill) {
    broadcastEvent({ type: 'bill:created', vendorId: vendor.id, payload: createdBill }, [`vendor:${vendor.id}`]);
  }

  const vars = {
    customerName: order.customerName,
    orderNumber: order.orderNumber,
    tableNumber: order.tableNumber || 'Counter',
    orderType: draft.orderType === 'dine_in' ? 'Dine-In' : draft.orderType === 'takeaway' ? 'Takeaway' : 'Delivery',
    paymentMode: `${draft.paymentMethod.toUpperCase()}${paymentTransactionId ? ` (${paymentTransactionId})` : ''}`,
    statusLabel: 'Order Placed',
    total: `${vendor.settings.currencySymbol}${order.total.toFixed(2)}`,
    trackerUrl: `/r/${vendor.slug}?order=${order.id}`,
  };

  if (order.customerPhone) {
    await dispatchVendorNotification({
      vendor,
      channel: 'whatsapp',
      recipient: order.customerPhone,
      templateKey: 'order_confirmation',
      variables: vars,
      orderId: order.id,
    });
  }
  if (order.customerEmail) {
    await dispatchVendorNotification({
      vendor,
      channel: 'email',
      recipient: order.customerEmail,
      templateKey: 'order_confirmation',
      variables: vars,
      orderId: order.id,
    });
  }

  return { order, bill: createdBill, trackingToken };
}

/**
 * Records payment documents for a settled bill — one document per tender.
 * Split bills produce one payment per non-zero tender (cash/upi/card);
 * other modes produce a single payment for the bill total.
 * Integer paise is authoritative; `amount` mirrors rupees for the API.
 * Idempotent via unique {vendorId, idempotencyKey}; joins ambient tx session.
 */
export async function recordBillSettlementPayments(params: {
  vendorId: string;
  billId: string;
  orderId?: string;
  paymentMode: 'cash' | 'upi' | 'card' | 'split';
  splitDetails?: { cash: number; upi: number; card: number };
  total: number;
  createdAt: string;
}): Promise<void> {
  const { vendorId, billId, orderId, paymentMode, splitDetails, total, createdAt } = params;
  const session = ambientSession();

  const tenders: { method: string; amount: number; key: string }[] = [];
  if (paymentMode === 'split' && splitDetails) {
    for (const m of ['cash', 'upi', 'card'] as const) {
      const amt = Number(splitDetails[m]) || 0;
      if (amt > 0) tenders.push({ method: m, amount: amt, key: `${billId}-${m}` });
    }
  }
  if (tenders.length === 0) {
    tenders.push({ method: paymentMode === 'split' ? 'cash' : paymentMode, amount: total, key: billId });
  }

  for (const t of tenders) {
    const amountPaise = toPaise(t.amount);
    if (amountPaise === null || amountPaise <= 0) continue;
    try {
      await PaymentModel.insertMany([
        stripUndefined({
          _id: `pay-${t.key}`,
          vendorId,
          billId,
          orderId,
          method: t.method,
          splitDetails: paymentMode === 'split' ? splitDetails : undefined,
          amountPaise,
          amount: t.amount,
          currency: 'INR',
          status: 'settled',
          idempotencyKey: `bill-${t.key}`,
          createdAt,
          updatedAt: createdAt,
        }),
      ], { session });
    } catch (err) {
      // Duplicate idempotency key => payment already recorded; safe to ignore.
      if ((err as { code?: number }).code !== 11000) throw err;
    }
  }
}
