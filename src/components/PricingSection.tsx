import { useMemo, useState } from 'react';
import { Check, Crown, Minus, Sparkles } from 'lucide-react';
import { useDemoEnquiry } from '../context/DemoEnquiryContext';
import { usePlatform } from '../context/PlatformContext';
import type { BillingInterval, PublicPricingPlan } from '../shared/types';

const INTERVALS: { key: BillingInterval; label: string }[] = [
  { key: 'monthly', label: 'Monthly' },
  { key: 'quarterly', label: 'Quarterly' },
  { key: 'half_yearly', label: 'Half-Yearly' },
  { key: 'annual', label: 'Annual' },
];

const LIMIT_LABELS: Record<string, string> = {
  tables: 'Tables',
  staff_users: 'Staff users',
  menu_items: 'Menu items',
  branches: 'Branches',
  restaurants: 'Restaurants',
};

function formatLimit(limit?: number | 'unlimited'): string | null {
  if (limit === undefined) return null;
  if (limit === 'unlimited') return 'Unlimited';
  return String(limit);
}

function priceFor(plan: PublicPricingPlan, interval: BillingInterval): number | undefined {
  return plan.prices?.[interval];
}

function originalFor(plan: PublicPricingPlan, interval: BillingInterval): number | undefined {
  return plan.originalPrices?.[interval];
}

function fmtMoney(currency: string, amount?: number): string {
  if (amount === undefined || amount === null) return '';
  const symbol = currency === 'INR' ? '₹' : `${currency} `;
  return `${symbol}${amount.toLocaleString('en-IN')}`;
}

export function PricingSection() {
  const { saasPublic } = usePlatform();
  const { openDemoEnquiry } = useDemoEnquiry();
  const [interval, setInterval] = useState<BillingInterval>('monthly');

  const data = saasPublic;
  const pricing = data?.pricing;
  const landing = data?.landing;

  const plans = useMemo(() => data?.plans || [], [data]);

  // Available intervals = those with a price on at least one plan.
  const availableIntervals = useMemo(() => {
    return INTERVALS.filter(({ key }) => plans.some((p) => typeof priceFor(p, key) === 'number'));
  }, [plans]);

  const activeInterval = availableIntervals.some((i) => i.key === interval)
    ? interval
    : availableIntervals[0]?.key || 'monthly';

  const showPrices = pricing?.showPackagePrices !== false;
  const showSection = pricing?.showPricingSection !== false;

  // Feature comparison: union of enabled features across plans, grouped stably.
  const comparisonRows = useMemo(() => {
    if (!pricing?.showFeatureComparisonTable) return [];
    const map = new Map<string, { key: string; name: string; category: string; implemented: boolean }>();
    for (const p of plans) {
      for (const f of p.features) {
        if (f.enabled && !map.has(f.key)) {
          map.set(f.key, { key: f.key, name: f.name, category: f.category, implemented: f.implemented });
        }
      }
    }
    return Array.from(map.values());
  }, [plans, pricing?.showFeatureComparisonTable]);

  if (!data || !showSection) return null;

  const demoCtaText = landing?.demoCtaText || 'Get Free Demo';
  const pricingCtaText = landing?.pricingCtaText || 'Get Started';
  const recommendedLabel = landing?.recommendedLabel || 'Recommended';

  const openForPlan = (plan?: PublicPricingPlan, source = 'pricing_section') => {
    openDemoEnquiry({
      source,
      planId: plan?.id,
      planName: plan?.name,
    });
  };

  const renderPrice = (plan: PublicPricingPlan) => {
    if (plan.customQuote) {
      return <span className="text-sm font-bold text-stone-500">Custom pricing</span>;
    }
    if (!showPrices) return null;
    const price = priceFor(plan, activeInterval);
    if (typeof price !== 'number') {
      return <span className="text-sm font-bold text-stone-500">Contact us</span>;
    }
    const original = originalFor(plan, activeInterval);
    const showStrike =
      pricing?.showDiscounts !== false &&
      typeof original === 'number' &&
      original > price;
    return (
      <div className="flex items-end gap-2 flex-wrap">
        <span className="font-display text-3xl font-bold text-stone-950 tabular-nums">
          {fmtMoney(plan.currency, price)}
        </span>
        <span className="text-xs text-stone-500 pb-1">
          / {activeInterval === 'one_time' ? 'one-time' : activeInterval.replace('_', '-')}
        </span>
        {showStrike && (
          <span className="text-sm text-stone-400 line-through pb-1 tabular-nums">
            {fmtMoney(plan.currency, original)}
          </span>
        )}
        {pricing?.showDiscounts !== false && plan.discountPercent ? (
          <span className="text-[11px] font-bold text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded-md">
            {plan.discountPercent}% off
          </span>
        ) : null}
      </div>
    );
  };

  const enabledFeatures = (plan: PublicPricingPlan) =>
    plan.features.filter((f) => f.enabled).slice(0, 8);

  return (
    <section id="pricing" className="max-w-7xl mx-auto px-4 sm:px-6 py-12 sm:py-16 w-full">
      {/* Heading */}
      <div className="text-center max-w-2xl mx-auto space-y-3">
        <p className="text-xs font-bold uppercase tracking-widest text-[var(--tc-primary)]">
          Pricing
        </p>
        <h2 className="font-display text-2xl sm:text-4xl font-bold text-stone-950 tracking-tight">
          {landing?.pricingTitle || 'Simple, Transparent Pricing'}
        </h2>
        <p className="text-sm sm:text-base text-stone-500">
          {landing?.pricingSubtitle || landing?.pricingDescription || 'Choose the plan that fits your restaurant.'}
        </p>
        {landing?.trialAnnouncement && (
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-full px-3.5 py-1.5">
            <Sparkles className="w-3.5 h-3.5" />
            {landing.trialAnnouncement}
          </p>
        )}
      </div>

      {/* Billing interval selector */}
      {pricing?.showBillingIntervalSelector !== false && showPrices && availableIntervals.length > 1 && (
        <div className="mt-8 flex justify-center">
          <div className="inline-flex rounded-2xl bg-white border border-stone-200 p-1 shadow-xs">
            {availableIntervals.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                onClick={() => setInterval(key)}
                className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                  activeInterval === key
                    ? 'bg-[var(--tc-primary)] text-white shadow-sm'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Plan cards */}
      <div
        className={`mt-10 grid gap-5 ${
          plans.length >= 4 ? 'sm:grid-cols-2 xl:grid-cols-4' : plans.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2 max-w-3xl mx-auto'
        }`}
      >
        {plans.map((plan) => {
          const featured = plan.recommended;
          const features = enabledFeatures(plan);
          return (
            <article
              key={plan.id}
              className={`relative rounded-3xl bg-white border p-6 sm:p-7 flex flex-col transition-shadow hover:shadow-lg ${
                featured ? 'border-[var(--tc-primary)] shadow-md ring-1 ring-[var(--tc-primary)]/30' : 'border-stone-200/80'
              }`}
            >
              {featured && (
                <span className="absolute -top-3 left-1/2 -translate-x-1/2 inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[var(--tc-primary)] text-white text-[11px] font-bold shadow-sm whitespace-nowrap">
                  <Crown className="w-3 h-3" />
                  {plan.badge || recommendedLabel}
                </span>
              )}
              {!featured && plan.badge && (
                <span className="absolute -top-3 left-6 px-3 py-1 rounded-full bg-stone-900 text-white text-[11px] font-bold shadow-sm">
                  {plan.badge}
                </span>
              )}

              <div className="space-y-1.5">
                <h3 className="font-display text-lg font-bold text-stone-950">{plan.name}</h3>
                <p className="text-xs sm:text-sm text-stone-500 leading-relaxed min-h-[2.5rem]">
                  {plan.description}
                </p>
              </div>

              <div className="mt-5 min-h-[3.5rem]">
                {renderPrice(plan)}
                {showPrices && plan.freeTrialDays ? (
                  <p className="text-[11px] text-stone-500 mt-1">
                    {plan.freeTrialDays}-day free trial included
                  </p>
                ) : null}
                {pricing?.showSetupFees !== false && showPrices && typeof plan.setupFee === 'number' && plan.setupFee > 0 && (
                  <p className="text-[11px] text-stone-400 mt-1">
                    + {fmtMoney(plan.currency, plan.setupFee)} one-time setup
                  </p>
                )}
              </div>

              <ul className="mt-6 space-y-2.5 flex-1">
                {features.map((f) => {
                  const limitText = formatLimit(f.limit);
                  return (
                    <li key={f.key} className="flex items-start gap-2.5 text-xs sm:text-sm text-stone-700">
                      <Check className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                      <span className="min-w-0">
                        <span className="font-medium">{f.name}</span>
                        {limitText && (
                          <span className="text-stone-400"> · {limitText.toLowerCase()}</span>
                        )}
                        {!f.implemented && (
                          <span className="ml-1 text-[10px] font-semibold uppercase tracking-wide text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded">
                            soon
                          </span>
                        )}
                      </span>
                    </li>
                  );
                })}
                {features.length === 0 && (
                  <li className="text-xs text-stone-400">Feature details available on request.</li>
                )}
              </ul>

              <div className="mt-7 space-y-2.5">
                <button
                  type="button"
                  onClick={() => openForPlan(plan, 'pricing_card')}
                  className={`w-full py-3 rounded-2xl text-sm font-bold transition-all cursor-pointer ${
                    featured
                      ? 'bg-gradient-to-r from-[var(--tc-primary)] to-[var(--tc-secondary)] text-white hover:brightness-105 shadow-md shadow-orange-500/20'
                      : 'bg-stone-950 text-white hover:bg-stone-800'
                  }`}
                >
                  {plan.customQuote ? (landing?.contactSalesText || 'Contact Sales') : plan.ctaText || pricingCtaText}
                </button>
                {pricing?.showFreeDemoCta && (
                  <button
                    type="button"
                    onClick={() => openForPlan(plan, 'pricing_card_demo')}
                    className="w-full py-2.5 rounded-2xl text-xs font-bold text-[var(--tc-primary)] bg-[var(--tc-primary-soft,#FFF4EB)] hover:brightness-95 cursor-pointer"
                  >
                    {demoCtaText}
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {/* Section-level demo CTA */}
      {pricing?.showFreeDemoCta && (
        <div className="mt-12 text-center">
          <button
            type="button"
            onClick={() => openForPlan(undefined, 'pricing_section')}
            className="inline-flex items-center gap-2 px-7 py-3.5 rounded-2xl bg-stone-950 text-white text-sm font-bold hover:bg-stone-800 transition-colors cursor-pointer"
          >
            {demoCtaText}
            <span className="text-stone-400">→</span>
          </button>
          {landing?.contactSalesText && (
            <p className="mt-3 text-xs text-stone-500">
              {landing.contactSalesText}
            </p>
          )}
        </div>
      )}

      {/* Feature comparison table */}
      {comparisonRows.length > 0 && plans.length > 1 && (
        <div className="mt-16 overflow-x-auto rounded-3xl border border-stone-200/80 bg-white shadow-xs">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-stone-100">
                <th className="text-left px-5 py-4 font-display font-bold text-stone-950">Feature</th>
                {plans.map((p) => (
                  <th key={p.id} className="px-4 py-4 text-center font-display font-bold text-stone-950">
                    {p.name}
                    {p.recommended && (
                      <span className="block text-[10px] font-semibold text-[var(--tc-primary)] uppercase tracking-wide mt-0.5">
                        {recommendedLabel}
                      </span>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {comparisonRows.map((row) => (
                <tr key={row.key} className="border-b border-stone-50 last:border-0">
                  <td className="px-5 py-3 text-xs sm:text-sm text-stone-700">
                    {row.name}
                    {row.category && (
                      <span className="block text-[10px] text-stone-400 uppercase tracking-wide">{row.category}</span>
                    )}
                  </td>
                  {plans.map((p) => {
                    const f = p.features.find((x) => x.key === row.key);
                    if (!f || !f.enabled) {
                      return (
                        <td key={p.id} className="px-4 py-3 text-center text-stone-300">
                          <Minus className="w-4 h-4 mx-auto" />
                        </td>
                      );
                    }
                    const limitText = formatLimit(f.limit);
                    return (
                      <td key={p.id} className="px-4 py-3 text-center">
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                          <Check className="w-3.5 h-3.5" />
                          {limitText ? limitText : 'Yes'}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
