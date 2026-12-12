import crypto from 'crypto';
import QRCode from 'qrcode';
import type {
  Bill,
  Order,
  OrderItem,
  OrderType,
  PaymentIntentResponse,
  PublicPaymentCapabilities,
  Vendor,
} from '../src/shared/types.js';
import { dispatchVendorNotification } from './notifications.js';
import { broadcastEvent } from './realtime.js';
import { defaultOrderTypes, defaultPaymentMethods } from './seed.js';
import {
  addBill,
  addOrder,
  getTableByNumber,
  listMenuItems,
  updateTable,
  upsertCustomerFromOrder,
} from './store.js';

const GATEWAY_HMAC_SECRET =
  process.env.PAYMENT_GATEWAY_SECRET && process.env.PAYMENT_GATEWAY_SECRET.trim().length >= 16
    ? process.env.PAYMENT_GATEWAY_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

const INTENT_TTL_MS = 15 * 60 * 1000; // 15 minutes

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
  taxPercentage: number;
  taxAmount: number;
  total: number;
  currencyCode: string;
  currencySymbol: string;
}

interface StoredPaymentIntent {
  id: string;
  vendorId: string;
  vendorSlug: string;
  provider: 'razorpay' | 'stripe' | 'built_in';
  paymentMethod: 'upi' | 'card';
  amountMinor: number;
  currencyCode: string;
  draft: ComputedOrderDraft;
  razorpayOrderId?: string;
  stripePaymentIntentId?: string;
  upiId?: string;
  status: 'pending' | 'processing' | 'consumed';
  createdAt: number;
  expiresAt: number;
}

const paymentIntents = new Map<string, StoredPaymentIntent>();

function pruneExpiredIntents(): void {
  const now = Date.now();
  for (const [id, intent] of paymentIntents.entries()) {
    if (intent.expiresAt < now || (intent.status === 'consumed' && now - intent.createdAt > INTENT_TTL_MS)) {
      paymentIntents.delete(id);
    }
  }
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

export async function computeVendorOrderDraft(
  vendor: Vendor,
  body: PublicOrderRequestBody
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
  const menuMap = new Map(menu.map((m) => [m.id, m]));
  const resolvedItems: OrderItem[] = [];
  for (const line of body.items) {
    const dish = menuMap.get(line.menuItemId);
    if (!dish || !dish.available) continue;
    const qty = Math.max(1, Math.min(99, Math.floor(Number(line.qty) || 1)));
    const mods = (line.modifierIds || [])
      .map((mid) => dish.modifiers.find((m) => m.id === mid))
      .filter((m): m is NonNullable<typeof m> => Boolean(m))
      .map((m) => ({ name: m.name, price: m.price }));
    const unitWithMods = dish.price + mods.reduce((s, m) => s + m.price, 0);
    resolvedItems.push({
      menuItemId: dish.id,
      name: dish.name,
      qty,
      unitPrice: dish.price,
      modifiers: mods,
      lineTotal: Number((unitWithMods * qty).toFixed(2)),
      notes: line.notes?.trim() || undefined,
    });
  }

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
  const requestedCode = body.promoCode?.trim().toUpperCase();
  if (requestedCode) {
    const offerPool: {
      code: string;
      discountType: 'percent' | 'flat';
      discountValue: number;
      minOrder: number;
      active: boolean;
    }[] = [
      ...(vendor.settings.specialOffers || []),
      ...(vendor.settings.offerPopup?.enabled
        ? [
            {
              code: vendor.settings.offerPopup.code,
              discountType: vendor.settings.offerPopup.discountType,
              discountValue: vendor.settings.offerPopup.discountValue,
              minOrder: vendor.settings.offerPopup.minOrder,
              active: true,
            },
          ]
        : []),
    ];
    const matched = offerPool.find((o) => o.active && o.code.toUpperCase() === requestedCode);
    if (matched && subtotal >= matched.minOrder) {
      discountAmount =
        matched.discountType === 'percent'
          ? Number(((subtotal * matched.discountValue) / 100).toFixed(2))
          : Math.min(subtotal, matched.discountValue);
      appliedPromoCode = matched.code.toUpperCase();
    }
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

  paymentIntents.set(intentId, {
    id: intentId,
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
    createdAt: now,
    expiresAt,
  });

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
): Promise<{ order?: Order; bill?: Bill | null; error?: string; status?: number }> {
  pruneExpiredIntents();

  const intent = paymentIntents.get(payload.intentId);
  if (!intent || intent.vendorId !== vendor.id) {
    return { error: 'Payment session not found or expired. Please try again.', status: 404 };
  }
  if (intent.expiresAt < Date.now()) {
    paymentIntents.delete(intent.id);
    return { error: 'Payment session expired. Please initiate a fresh payment.', status: 410 };
  }
  if (intent.status === 'consumed') {
    return { error: 'This payment session has already been completed.', status: 409 };
  }
  if (intent.status === 'processing') {
    return { error: 'Payment verification is already in progress.', status: 409 };
  }
  if (!verifyIntentToken(intent.id, vendor.id, intent.amountMinor, payload.clientToken)) {
    return { error: 'Invalid payment security token.', status: 403 };
  }

  intent.status = 'processing';

  try {
    let paymentGateway = 'built_in';
    let paymentTransactionId = '';
    let paymentLast4: string | undefined;

    if (intent.provider === 'razorpay') {
      const rzp = getRazorpayCredentials();
      if (!rzp || !intent.razorpayOrderId) {
        intent.status = 'pending';
        return { error: 'Razorpay gateway is not configured on the server.', status: 500 };
      }
      const orderId = payload.razorpayOrderId?.trim() || '';
      const paymentId = payload.razorpayPaymentId?.trim() || '';
      const signature = payload.razorpaySignature?.trim() || '';
      if (orderId !== intent.razorpayOrderId || !paymentId || !signature) {
        intent.status = 'pending';
        return { error: 'Missing Razorpay payment confirmation details.', status: 400 };
      }
      const expectedSig = crypto
        .createHmac('sha256', rzp.keySecret)
        .update(`${orderId}|${paymentId}`)
        .digest('hex');
      const a = Buffer.from(signature, 'utf8');
      const b = Buffer.from(expectedSig, 'utf8');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        intent.status = 'pending';
        return { error: 'Payment signature verification failed.', status: 400 };
      }
      paymentGateway = 'razorpay';
      paymentTransactionId = paymentId;
    } else if (intent.provider === 'stripe') {
      const stripe = getStripeCredentials();
      if (!stripe || !intent.stripePaymentIntentId) {
        intent.status = 'pending';
        return { error: 'Stripe gateway is not configured on the server.', status: 500 };
      }
      const submittedPiId = payload.stripePaymentIntentId?.trim() || intent.stripePaymentIntentId;
      if (submittedPiId !== intent.stripePaymentIntentId) {
        intent.status = 'pending';
        return { error: 'Mismatched Stripe PaymentIntent.', status: 400 };
      }
      const res = await fetch(
        `https://api.stripe.com/v1/payment_intents/${encodeURIComponent(intent.stripePaymentIntentId)}?expand[]=latest_charge`,
        {
          headers: { Authorization: `Bearer ${stripe.secretKey}` },
        }
      );
      if (!res.ok) {
        intent.status = 'pending';
        return { error: 'Unable to verify payment with Stripe.', status: 502 };
      }
      const piData = (await res.json()) as {
        id: string;
        status: string;
        amount_received: number;
        latest_charge?: { payment_method_details?: { card?: { last4?: string } } };
      };
      if (piData.status !== 'succeeded' || piData.amount_received < intent.amountMinor) {
        intent.status = 'pending';
        return { error: `Stripe payment status is "${piData.status}", not succeeded.`, status: 402 };
      }
      paymentGateway = 'stripe';
      paymentTransactionId = piData.id;
      paymentLast4 = piData.latest_charge?.payment_method_details?.card?.last4;
    } else if (intent.paymentMethod === 'upi') {
      const payerVpa = payload.payerUpiId?.trim() || '';
      if (payerVpa && !/^[a-zA-Z0-9._-]{2,}@[a-zA-Z]{2,}$/.test(payerVpa)) {
        intent.status = 'pending';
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
        intent.status = 'pending';
        return { error: 'Please enter the cardholder name.', status: 400 };
      }
      if (!luhnCheck(rawDigits)) {
        intent.status = 'pending';
        return { error: 'Invalid card number. Please check the digits and try again.', status: 400 };
      }
      if (!isValidExpiry(expiry)) {
        intent.status = 'pending';
        return { error: 'Card expiry date is invalid or has already passed.', status: 400 };
      }
      if (!/^\d{3,4}$/.test(cvv)) {
        intent.status = 'pending';
        return { error: 'Please enter a valid 3 or 4 digit CVV.', status: 400 };
      }

      paymentLast4 = rawDigits.slice(-4);
      paymentGateway = 'tablecraft_card';
      paymentTransactionId = `TXN-CARD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    }

    intent.status = 'consumed';

    const finalized = await finalizePublicOrder({
      vendor,
      draft: intent.draft,
      paymentStatus: 'paid',
      paymentGateway,
      paymentTransactionId,
      paymentLast4,
      paymentVerifiedAt: new Date().toISOString(),
    });

    return { order: finalized.order, bill: finalized.bill };
  } catch (err) {
    intent.status = 'pending';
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
}): Promise<{ order: Order; bill: Bill | null }> {
  const { vendor, draft, paymentStatus, paymentGateway, paymentTransactionId, paymentLast4, paymentVerifiedAt } =
    params;

  const now = new Date().toISOString();
  const orderId = `ord-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;

  const order: Order = {
    id: orderId,
    vendorId: vendor.id,
    orderNumber: `ORD-${Math.floor(1000 + Math.random() * 9000)}`,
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
    createdAt: now,
    updatedAt: now,
  };

  let createdBill: Bill | null = null;
  if (paymentStatus === 'paid') {
    createdBill = {
      id: `bill-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 4)}`,
      vendorId: vendor.id,
      billNumber: `INV-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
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
  }

  await addOrder(order);

  if (draft.tableId && draft.orderType === 'dine_in') {
    const updatedTable = await updateTable(vendor.id, draft.tableId, (t) => ({
      ...t,
      status: 'occupied',
      activeOrderIds: [...t.activeOrderIds, order.id],
    }));
    if (updatedTable) {
      broadcastEvent({ type: 'table:updated', vendorId: vendor.id, payload: updatedTable }, [`vendor:${vendor.id}`]);
    }
  }

  const customer = await upsertCustomerFromOrder(order);
  broadcastEvent({ type: 'crm:updated', vendorId: vendor.id, payload: customer }, [`vendor:${vendor.id}`]);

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

  broadcastEvent(
    { type: 'order:created', vendorId: vendor.id, orderId: order.id, payload: order },
    [`vendor:${vendor.id}`]
  );
  if (createdBill) {
    broadcastEvent({ type: 'bill:created', vendorId: vendor.id, payload: createdBill }, [`vendor:${vendor.id}`]);
  }

  return { order, bill: createdBill };
}
