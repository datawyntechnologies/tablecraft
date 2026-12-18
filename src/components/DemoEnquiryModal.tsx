import { useState, type ChangeEvent } from 'react';
import { CheckCircle2, Loader2, X } from 'lucide-react';
import { apiUrl } from '../api';
import type { PublicPricingPlan } from '../shared/types';

export interface DemoEnquiryRequest {
  source?: string;
  planId?: string;
  planName?: string;
}

interface DemoEnquiryModalProps {
  open: boolean;
  request: DemoEnquiryRequest | null;
  plans: PublicPricingPlan[];
  onClose: () => void;
}

const RESTAURANT_TYPES = [
  'Fine Dining',
  'Casual Dining',
  'Fast Food / QSR',
  'Cafe / Bakery',
  'Bar / Lounge',
  'Cloud Kitchen',
  'Food Court / Chain',
  'Other',
];

const CONTACT_METHODS = [
  { value: 'phone', label: 'Phone Call' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'email', label: 'Email' },
];

const inputCls =
  'w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2.5 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-[var(--tc-primary)]/60 focus:border-[var(--tc-primary)]';
const labelCls = 'block text-xs font-semibold text-stone-700 mb-1.5';

export function DemoEnquiryModal({ open, request, plans, onClose }: DemoEnquiryModalProps) {
  const [form, setForm] = useState({
    name: '',
    restaurantName: '',
    phone: '',
    email: '',
    restaurantType: '',
    tableCount: '',
    city: '',
    preferredDemoDate: '',
    preferredContactMethod: 'phone',
    currentSystem: '',
    message: '',
    website: '', // honeypot — must stay empty
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submitted, setSubmitted] = useState(false);

  if (!open) return null;

  const set = (k: keyof typeof form) => (e: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    setErrors((er) => ({ ...er, [k]: '' }));
  };

  const validate = () => {
    const er: Record<string, string> = {};
    if (!form.name.trim()) er.name = 'Full name is required.';
    if (!form.restaurantName.trim()) er.restaurantName = 'Restaurant name is required.';
    if (form.phone.replace(/\D/g, '').length < 8) er.phone = 'Enter a valid phone number.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) er.email = 'Enter a valid email address.';
    setErrors(er);
    return Object.keys(er).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !validate()) return;
    setSubmitting(true);
    setSubmitError('');
    try {
      const res = await fetch(apiUrl('/api/public/demo-enquiries'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.name,
          restaurantName: form.restaurantName,
          phone: form.phone,
          email: form.email,
          restaurantType: form.restaurantType || undefined,
          tableCount: form.tableCount ? Number(form.tableCount) : undefined,
          city: form.city || undefined,
          preferredDemoDate: form.preferredDemoDate || undefined,
          preferredContactMethod: form.preferredContactMethod,
          currentSystem: form.currentSystem || undefined,
          selectedPlanId: request?.planId,
          message: form.message || undefined,
          source: request?.source || 'landing_page',
          website: form.website,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setSubmitError(data.error || 'Something went wrong. Please try again.');
        return;
      }
      setSubmitted(true);
    } catch {
      setSubmitError('Network error. Please check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = () => {
    if (submitting) return;
    onClose();
    // Reset after close animation-free unmount.
    setTimeout(() => {
      setForm({
        name: '', restaurantName: '', phone: '', email: '', restaurantType: '',
        tableCount: '', city: '', preferredDemoDate: '', preferredContactMethod: 'phone',
        currentSystem: '', message: '', website: '',
      });
      setErrors({});
      setSubmitError('');
      setSubmitted(false);
    }, 200);
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-0 sm:p-4"
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
      aria-label="Request a free demo"
    >
      <div
        className="w-full sm:max-w-2xl max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 bg-white/95 backdrop-blur border-b border-stone-100 px-5 sm:px-7 py-4 flex items-start justify-between gap-4 z-10">
          <div>
            <h2 className="font-display text-lg sm:text-xl font-bold text-stone-950">
              {submitted ? 'Demo Request Received' : 'Request a Free Demo'}
            </h2>
            <p className="text-xs sm:text-sm text-stone-500 mt-0.5">
              {submitted
                ? 'Our team will reach out to schedule your personalized walkthrough.'
                : request?.planName
                  ? `Tell us about ${request.planName} — we'll tailor the demo to your restaurant.`
                  : 'See QR ordering, KOT, POS billing and analytics in action.'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close demo request form"
            className="p-2 rounded-full text-stone-400 hover:text-stone-800 hover:bg-stone-100 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {submitted ? (
          <div className="px-7 py-12 text-center space-y-4">
            <CheckCircle2 className="w-14 h-14 text-emerald-500 mx-auto" />
            <p className="text-sm text-stone-600 max-w-sm mx-auto">
              Thanks{form.name ? `, ${form.name.split(' ')[0]}` : ''}! We've received your demo
              request for <strong>{form.restaurantName}</strong>. Expect a call or message shortly.
            </p>
            <button
              type="button"
              onClick={handleClose}
              className="px-6 py-2.5 rounded-xl bg-[var(--tc-primary)] text-white text-sm font-bold hover:brightness-105 cursor-pointer"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="px-5 sm:px-7 py-6 space-y-5">
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className={labelCls} htmlFor="de-name">Full Name *</label>
                <input id="de-name" className={inputCls} value={form.name} onChange={set('name')} placeholder="Your name" />
                {errors.name && <p className="text-[11px] text-red-600 mt-1">{errors.name}</p>}
              </div>
              <div>
                <label className={labelCls} htmlFor="de-restaurant">Restaurant Name *</label>
                <input id="de-restaurant" className={inputCls} value={form.restaurantName} onChange={set('restaurantName')} placeholder="e.g. Spice Route" />
                {errors.restaurantName && <p className="text-[11px] text-red-600 mt-1">{errors.restaurantName}</p>}
              </div>
              <div>
                <label className={labelCls} htmlFor="de-phone">Phone Number *</label>
                <input id="de-phone" type="tel" className={inputCls} value={form.phone} onChange={set('phone')} placeholder="+91 98XXX XXXXX" />
                {errors.phone && <p className="text-[11px] text-red-600 mt-1">{errors.phone}</p>}
              </div>
              <div>
                <label className={labelCls} htmlFor="de-email">Email Address *</label>
                <input id="de-email" type="email" className={inputCls} value={form.email} onChange={set('email')} placeholder="you@restaurant.com" />
                {errors.email && <p className="text-[11px] text-red-600 mt-1">{errors.email}</p>}
              </div>
              <div>
                <label className={labelCls} htmlFor="de-type">Restaurant Type</label>
                <select id="de-type" className={inputCls} value={form.restaurantType} onChange={set('restaurantType')}>
                  <option value="">Select type</option>
                  {RESTAURANT_TYPES.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls} htmlFor="de-tables">Number of Tables</label>
                <input id="de-tables" type="number" min={1} max={500} className={inputCls} value={form.tableCount} onChange={set('tableCount')} placeholder="e.g. 12" />
              </div>
              <div>
                <label className={labelCls} htmlFor="de-city">City</label>
                <input id="de-city" className={inputCls} value={form.city} onChange={set('city')} placeholder="Your city" />
              </div>
              <div>
                <label className={labelCls} htmlFor="de-date">Preferred Demo Date</label>
                <input id="de-date" type="date" className={inputCls} value={form.preferredDemoDate} onChange={set('preferredDemoDate')} min={new Date().toISOString().slice(0, 10)} />
              </div>
              <div>
                <label className={labelCls} htmlFor="de-contact">Preferred Contact Method</label>
                <select id="de-contact" className={inputCls} value={form.preferredContactMethod} onChange={set('preferredContactMethod')}>
                  {CONTACT_METHODS.map((m) => (
                    <option key={m.value} value={m.value}>{m.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls} htmlFor="de-system">Current Restaurant System</label>
                <input id="de-system" className={inputCls} value={form.currentSystem} onChange={set('currentSystem')} placeholder="e.g. Excel, another POS (optional)" />
              </div>
            </div>

            {plans.length > 0 && !request?.planId && (
              <div>
                <label className={labelCls} htmlFor="de-plan-note">Interested Plan (optional)</label>
                <p className="text-xs text-stone-500">
                  Mention your preferred plan in the message below, or pick a plan card to pre-select it.
                </p>
              </div>
            )}

            <div>
              <label className={labelCls} htmlFor="de-message">Additional Requirements</label>
              <textarea
                id="de-message"
                rows={3}
                className={`${inputCls} resize-none`}
                value={form.message}
                onChange={set('message')}
                placeholder="Tell us about your requirements, branches, integrations..."
              />
            </div>

            {/* Honeypot — hidden from real users */}
            <input
              type="text"
              name="website"
              value={form.website}
              onChange={set('website')}
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              className="absolute -left-[9999px] h-0 w-0 opacity-0"
            />

            {submitError && (
              <p className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-xl px-3.5 py-2.5">
                {submitError}
              </p>
            )}

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-1">
              <p className="text-[11px] text-stone-400">
                We typically respond within one business day. No spam, ever.
              </p>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-gradient-to-r from-[var(--tc-primary)] to-[var(--tc-secondary)] text-white text-sm font-bold hover:brightness-105 disabled:opacity-60 cursor-pointer transition-all shadow-sm"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                {submitting ? 'Submitting...' : 'Request Demo'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
