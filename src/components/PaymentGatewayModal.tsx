import React, { useEffect, useMemo, useRef, useState } from 'react';
import { apiUrl } from '../api';
import {
  AlertCircle,
  Check,
  Copy,
  CreditCard,
  ExternalLink,
  Lock,
  QrCode,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import type { Bill, Order, PaymentIntentResponse } from '../shared/types';

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
      on: (event: string, handler: (resp: { error?: { description?: string } }) => void) => void;
    };
    Stripe?: (key: string) => {
      elements: (opts: { clientSecret: string }) => {
        create: (type: string) => { mount: (el: HTMLElement) => void; destroy: () => void };
      };
      confirmPayment: (opts: {
        elements: unknown;
        redirect: 'if_required';
      }) => Promise<{
        error?: { message?: string };
        paymentIntent?: { id: string; status: string };
      }>;
    };
  }
}

interface PaymentGatewayModalProps {
  open: boolean;
  vendorSlug: string;
  intent: PaymentIntentResponse | null;
  customerName: string;
  customerPhone?: string;
  customerEmail?: string;
  primaryColor: string;
  onClose: () => void;
  onVerified: (result: { order: Order; bill: Bill | null; trackingToken?: string }) => void;
}

function loadExternalScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) {
      resolve();
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Failed to load payment SDK: ${src}`));
    document.head.appendChild(script);
  });
}

function detectCardBrand(digits: string): string {
  if (/^4/.test(digits)) return 'Visa';
  if (/^(5[1-5]|2[2-7])/.test(digits)) return 'Mastercard';
  if (/^(60|65|81|82|508)/.test(digits)) return 'RuPay';
  if (/^3[47]/.test(digits)) return 'Amex';
  return 'Card';
}

function formatCardDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 19);
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
}

function formatExpiryInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}/${digits.slice(2)}`;
}

export function PaymentGatewayModal({
  open,
  vendorSlug,
  intent,
  customerName,
  customerPhone,
  customerEmail,
  primaryColor,
  onClose,
  onVerified,
}: PaymentGatewayModalProps) {
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState('');
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(900);

  // Built-in UPI state
  const [payerUpiId, setPayerUpiId] = useState('');

  // Built-in Card state (kept transient in memory & cleared on close/verify)
  const [cardholderName, setCardholderName] = useState(customerName);
  const [cardNumber, setCardNumber] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');
  const [cardCvv, setCardCvv] = useState('');

  // Stripe PaymentElement refs
  const stripeMountRef = useRef<HTMLDivElement | null>(null);
  const stripeInstanceRef = useRef<ReturnType<NonNullable<Window['Stripe']>> | null>(null);
  const stripeElementsRef = useRef<ReturnType<ReturnType<NonNullable<Window['Stripe']>>['elements']> | null>(null);
  const [stripeReady, setStripeReady] = useState(false);

  // Reset form state whenever a new intent opens
  useEffect(() => {
    if (!open || !intent) {
      setCardNumber('');
      setCardExpiry('');
      setCardCvv('');
      setPayerUpiId('');
      setError('');
      setVerifying(false);
      setStripeReady(false);
      return;
    }
    setCardholderName(customerName || '');
    setError('');
    setVerifying(false);
    const remaining = Math.max(0, Math.floor((new Date(intent.expiresAt).getTime() - Date.now()) / 1000));
    setSecondsLeft(remaining);
  }, [open, intent, customerName]);

  // Countdown ticker
  useEffect(() => {
    if (!open || !intent) return;
    const timer = window.setInterval(() => {
      const remaining = Math.max(0, Math.floor((new Date(intent.expiresAt).getTime() - Date.now()) / 1000));
      setSecondsLeft(remaining);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [open, intent]);

  // Mount Stripe PaymentElement if provider === 'stripe'
  useEffect(() => {
    if (!open || !intent || intent.provider !== 'stripe' || !intent.stripePublishableKey || !intent.stripeClientSecret) {
      return;
    }
    let cancelled = false;
    let element: { mount: (el: HTMLElement) => void; destroy: () => void } | null = null;

    loadExternalScript('https://js.stripe.com/v3/')
      .then(() => {
        if (cancelled || !window.Stripe || !stripeMountRef.current) return;
        const stripe = window.Stripe(intent.stripePublishableKey!);
        const elements = stripe.elements({ clientSecret: intent.stripeClientSecret! });
        element = elements.create('payment');
        element.mount(stripeMountRef.current);
        stripeInstanceRef.current = stripe;
        stripeElementsRef.current = elements;
        setStripeReady(true);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      });

    return () => {
      cancelled = true;
      element?.destroy();
    };
  }, [open, intent]);

  const formattedTimer = useMemo(() => {
    const mins = Math.floor(secondsLeft / 60);
    const secs = secondsLeft % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }, [secondsLeft]);

  if (!open || !intent) return null;

  const cur = intent.currencySymbol;
  const safeUpiUri = intent.upiUri && intent.upiUri.startsWith('upi://pay?') ? intent.upiUri : undefined;
  const cardBrand = detectCardBrand(cardNumber.replace(/\D/g, ''));

  const submitVerification = async (payload: Record<string, unknown>) => {
    setError('');
    setVerifying(true);
    try {
      const res = await fetch(apiUrl(`/api/public/vendors/${encodeURIComponent(vendorSlug)}/payment-verify`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          intentId: intent.intentId,
          clientToken: intent.clientToken,
          ...payload,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Payment verification failed.');
      }
      // Wipe sensitive transient card inputs immediately
      setCardNumber('');
      setCardExpiry('');
      setCardCvv('');
      onVerified({ order: data.order, bill: data.bill ?? null, trackingToken: data.trackingToken });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setVerifying(false);
    }
  };

  const handleRazorpayLaunch = async () => {
    if (!intent.razorpayKeyId || !intent.razorpayOrderId) return;
    setError('');
    setVerifying(true);
    try {
      await loadExternalScript('https://checkout.razorpay.com/v1/checkout.js');
      if (!window.Razorpay) {
        throw new Error('Razorpay checkout SDK did not initialize.');
      }
      const rzp = new window.Razorpay({
        key: intent.razorpayKeyId,
        amount: Math.round(intent.amount * 100),
        currency: intent.currencyCode,
        name: intent.restaurantName,
        description: `Order Payment (${intent.paymentMethod.toUpperCase()})`,
        order_id: intent.razorpayOrderId,
        prefill: {
          name: customerName,
          contact: customerPhone || undefined,
          email: customerEmail || undefined,
        },
        theme: { color: primaryColor },
        modal: {
          ondismiss: () => setVerifying(false),
        },
        handler: async (resp: Record<string, string>) => {
          await submitVerification({
            razorpayOrderId: resp.razorpay_order_id,
            razorpayPaymentId: resp.razorpay_payment_id,
            razorpaySignature: resp.razorpay_signature,
          });
        },
      });
      rzp.on('payment.failed', (resp) => {
        setError(resp?.error?.description || 'Razorpay payment was declined.');
        setVerifying(false);
      });
      rzp.open();
    } catch (err) {
      setError((err as Error).message);
      setVerifying(false);
    }
  };

  const handleStripeConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stripeInstanceRef.current || !stripeElementsRef.current) return;
    setError('');
    setVerifying(true);
    try {
      const result = await stripeInstanceRef.current.confirmPayment({
        elements: stripeElementsRef.current,
        redirect: 'if_required',
      });
      if (result.error) {
        throw new Error(result.error.message || 'Card confirmation failed.');
      }
      if (!result.paymentIntent || result.paymentIntent.status !== 'succeeded') {
        throw new Error(`Payment status: ${result.paymentIntent?.status || 'incomplete'}`);
      }
      await submitVerification({ stripePaymentIntentId: result.paymentIntent.id });
    } catch (err) {
      setError((err as Error).message);
      setVerifying(false);
    }
  };

  const handleBuiltInUpiSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitVerification({ payerUpiId: payerUpiId.trim() || undefined });
  };

  const handleBuiltInCardSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitVerification({
      cardholderName: cardholderName.trim(),
      cardNumber: cardNumber.replace(/\D/g, ''),
      cardExpiry: cardExpiry.trim(),
      cardCvv: cardCvv.trim(),
    });
  };

  const fillTestVisaCard = () => {
    setCardholderName(customerName || 'Aarav Mehta');
    setCardNumber('4242 4242 4242 4242');
    setCardExpiry('12/29');
    setCardCvv('424');
    setError('');
  };

  const copyUpiId = async () => {
    if (!intent.upiId) return;
    try {
      await navigator.clipboard.writeText(intent.upiId);
      setCopiedUpi(true);
      setTimeout(() => setCopiedUpi(false), 1800);
    } catch {
      // Clipboard blocked in restricted iframe
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Payment Gateway Checkout"
    >
      <div className="w-full sm:max-w-md bg-white dark:bg-[#1C1917] text-stone-900 dark:text-stone-100 rounded-t-3xl sm:rounded-3xl border border-stone-200 dark:border-stone-800 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        {/* Top Gateway Bar */}
        <div className="px-5 py-4 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between gap-3 bg-[#FAF6F0] dark:bg-stone-900/70 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="w-9 h-9 rounded-xl flex items-center justify-center text-white shrink-0"
              style={{ backgroundColor: primaryColor }}
            >
              {intent.paymentMethod === 'upi' ? <QrCode className="w-4 h-4" /> : <CreditCard className="w-4 h-4" />}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="font-display text-sm font-bold truncate">{intent.restaurantName}</p>
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              </div>
              <p className="text-[11px] text-stone-500 dark:text-stone-400">
                {intent.provider === 'razorpay'
                  ? 'Razorpay Secure Checkout'
                  : intent.provider === 'stripe'
                    ? 'Stripe Secure Checkout'
                    : intent.paymentMethod === 'upi'
                      ? 'Instant UPI Gateway'
                      : 'Secured Card Gateway'}
                {' · '}
                <span className="font-mono tabular-nums">{formattedTimer}</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={verifying}
            aria-label="Cancel payment"
            className="p-2 rounded-full hover:bg-stone-200/70 dark:hover:bg-stone-800 cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-5 overflow-y-auto space-y-4">
          {/* Amount Hero Strip */}
          <div className="p-4 rounded-2xl bg-stone-950 text-white flex items-center justify-between gap-3">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-stone-400 font-semibold">
                Payable via {intent.paymentMethod.toUpperCase()}
              </p>
              <p className="font-mono text-2xl font-bold tabular-nums mt-0.5">
                {cur}
                {intent.amount.toFixed(2)}
              </p>
            </div>
            <div className="text-right text-[11px] text-stone-300 space-y-0.5 font-mono tabular-nums">
              <p>
                Subtotal {cur}
                {intent.breakdown.subtotal.toFixed(2)}
              </p>
              {intent.breakdown.discountAmount > 0 && (
                <p className="text-orange-400">
                  Promo -{cur}
                  {intent.breakdown.discountAmount.toFixed(2)}
                </p>
              )}
              <p>
                Tax {cur}
                {intent.breakdown.taxAmount.toFixed(2)}
                {intent.breakdown.deliveryFee > 0
                  ? ` + Del ${cur}${intent.breakdown.deliveryFee.toFixed(0)}`
                  : ''}
              </p>
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {secondsLeft === 0 && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
              This payment session timed out. Close and click Proceed to Pay again to refresh the session.
            </div>
          )}

          {/* MODE 1: RAZORPAY */}
          {intent.provider === 'razorpay' && (
            <div className="space-y-4 text-center py-2">
              <p className="text-xs text-stone-600 dark:text-stone-400">
                Complete your {intent.paymentMethod.toUpperCase()} payment securely through Razorpay Checkout. Your order is confirmed automatically upon verification.
              </p>
              <button
                type="button"
                disabled={verifying || secondsLeft === 0}
                onClick={handleRazorpayLaunch}
                className="w-full h-12 rounded-xl text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 shadow-md"
                style={{ backgroundColor: primaryColor }}
              >
                <Lock className="w-4 h-4" />
                {verifying ? 'Awaiting Razorpay Confirmation...' : `Pay ${cur}${intent.amount.toFixed(2)} with Razorpay`}
              </button>
            </div>
          )}

          {/* MODE 2: STRIPE */}
          {intent.provider === 'stripe' && (
            <form onSubmit={handleStripeConfirm} className="space-y-4">
              <div
                ref={stripeMountRef}
                className="p-3 rounded-xl border border-stone-200 dark:border-stone-700 bg-white min-h-[140px]"
              />
              {!stripeReady && (
                <p className="text-xs text-stone-500 text-center">Loading Stripe secure payment fields...</p>
              )}
              <button
                type="submit"
                disabled={!stripeReady || verifying || secondsLeft === 0}
                className="w-full h-12 rounded-xl text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 shadow-md"
                style={{ backgroundColor: primaryColor }}
              >
                <Lock className="w-4 h-4" />
                {verifying ? 'Confirming Payment...' : `Pay ${cur}${intent.amount.toFixed(2)}`}
              </button>
            </form>
          )}

          {/* MODE 3: BUILT-IN UPI QR & APP GATEWAY */}
          {intent.provider === 'built_in' && intent.paymentMethod === 'upi' && (
            <form onSubmit={handleBuiltInUpiSubmit} className="space-y-4">
              <div className="p-4 rounded-2xl border border-stone-200 dark:border-stone-800 bg-[#FAF6F0] dark:bg-stone-900/60 flex flex-col items-center text-center gap-3">
                {intent.upiQrDataUrl && (
                  <div className="p-2.5 bg-white rounded-2xl border border-stone-200 shadow-xs">
                    <img
                      src={intent.upiQrDataUrl}
                      alt={`UPI QR code for ${intent.restaurantName}`}
                      className="w-44 h-44 object-contain"
                    />
                  </div>
                )}
                <p className="text-xs text-stone-600 dark:text-stone-300">
                  Scan with <span className="font-semibold">GPay, PhonePe, Paytm, or BHIM</span>
                </p>

                {intent.upiId && (
                  <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700">
                    <span className="font-mono text-xs font-semibold">{intent.upiId}</span>
                    <button
                      type="button"
                      onClick={copyUpiId}
                      className="text-xs font-semibold text-[var(--tc-primary)] inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedUpi ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedUpi ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                )}

                {safeUpiUri && (
                  <a
                    href={safeUpiUri}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-xs font-semibold hover:bg-stone-50"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Open UPI App Directly
                  </a>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                  Your UPI ID / VPA (optional)
                </label>
                <input
                  type="text"
                  value={payerUpiId}
                  onChange={(e) => setPayerUpiId(e.target.value)}
                  placeholder="yourname@okaxis or 98xxxxxxxx@ybl"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-sm font-mono"
                />
              </div>

              <button
                type="submit"
                disabled={verifying || secondsLeft === 0}
                className="w-full h-12 rounded-xl text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 shadow-md"
                style={{ backgroundColor: primaryColor }}
              >
                <Check className="w-4 h-4" />
                {verifying ? 'Verifying UPI Payment...' : `Verify & Place Order (${cur}${intent.amount.toFixed(2)})`}
              </button>
            </form>
          )}

          {/* MODE 4: BUILT-IN CARD CHECKOUT */}
          {intent.provider === 'built_in' && intent.paymentMethod === 'card' && (
            <form onSubmit={handleBuiltInCardSubmit} className="space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-stone-700 dark:text-stone-300">
                  Enter Debit / Credit Card Details
                </p>
                <button
                  type="button"
                  onClick={fillTestVisaCard}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" />
                  Fill Test Visa
                </button>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Cardholder Name *</label>
                <input
                  type="text"
                  required
                  autoComplete="cc-name"
                  value={cardholderName}
                  onChange={(e) => setCardholderName(e.target.value)}
                  placeholder="Name on card"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-sm"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium">Card Number *</label>
                  <span className="text-[11px] font-mono font-semibold text-stone-500">{cardBrand}</span>
                </div>
                <input
                  type="text"
                  required
                  inputMode="numeric"
                  autoComplete="cc-number"
                  value={cardNumber}
                  onChange={(e) => setCardNumber(formatCardDigits(e.target.value))}
                  placeholder="4242 4242 4242 4242"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-sm font-mono tracking-wider"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Expiry (MM/YY) *</label>
                  <input
                    type="text"
                    required
                    inputMode="numeric"
                    autoComplete="cc-exp"
                    value={cardExpiry}
                    onChange={(e) => setCardExpiry(formatExpiryInput(e.target.value))}
                    placeholder="12/29"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">CVV *</label>
                  <input
                    type="password"
                    required
                    inputMode="numeric"
                    maxLength={4}
                    autoComplete="cc-csc"
                    value={cardCvv}
                    onChange={(e) => setCardCvv(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="•••"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-sm font-mono"
                  />
                </div>
              </div>

              <p className="text-[11px] text-stone-500 dark:text-stone-400 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                Card digits &amp; CVV are verified transiently and never stored; only the last 4 digits appear on your receipt.
              </p>

              <button
                type="submit"
                disabled={verifying || secondsLeft === 0}
                className="w-full h-12 rounded-xl text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 shadow-md"
                style={{ backgroundColor: primaryColor }}
              >
                <Lock className="w-4 h-4" />
                {verifying ? 'Authorizing Card...' : `Pay ${cur}${intent.amount.toFixed(2)} Securely`}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
