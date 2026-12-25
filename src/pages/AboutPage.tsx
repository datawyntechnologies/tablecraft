import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Bike,
  Clock,
  CreditCard,
  Globe,
  Mail,
  MapPin,
  Phone,
  QrCode,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Tag,
  UtensilsCrossed,
} from 'lucide-react';
import {
  PublicMobileBottomNav,
  PublicWebsiteFooter,
  PublicWebsiteNavbar,
} from '../components/PublicWebsiteShell';
import { SeoHead } from '../components/SeoHead';
import { useDemoCtaEnabled, useDemoEnquiry } from '../context/DemoEnquiryContext';
import { usePlatform } from '../context/PlatformContext';

export default function AboutPage() {
  const { platform, saasPublic } = usePlatform();
  const { openDemoEnquiry } = useDemoEnquiry();
  const contactDemoEnabled = useDemoCtaEnabled('contact');

  const platformSteps = [
    {
      num: '1',
      icon: UtensilsCrossed,
      title: 'Easy Ordering',
      body: 'Dine-In QR, Takeaway & Delivery in one seamless mobile-first menu.',
    },
    {
      num: '2',
      icon: CreditCard,
      title: 'Secure Payments',
      body: 'Pay smoothly via Cash, Card, or instant UPI checkout.',
    },
    {
      num: '3',
      icon: Clock,
      title: 'Live Tracking',
      body: 'Real-time kitchen prep updates from order placed to served.',
    },
    {
      num: '4',
      icon: Tag,
      title: 'Great Offers',
      body: 'Special discounts, seasonal promo codes, and instant offer popups.',
    },
  ];

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-[#FAF6F0] text-stone-900 flex flex-col">
      <SeoHead
        seo={platform.seo}
        siteName={platform.companyName}
        defaultTitle={`About — ${platform.companyName}`}
        defaultDescription={platform.tagline}
      />

      <PublicWebsiteNavbar />

      <main className="flex-1 w-full min-w-0 pb-20 md:pb-12">
        {/* Dark Charcoal About Hero */}
        <section className="relative bg-[#121110] text-white overflow-hidden w-full">
          <img
            src="/src/assets/images/hero_bistro_banner_1796549760024.jpg"
            alt={`About ${platform.companyName}`}
            fetchPriority="high"
            decoding="async"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover opacity-50"
          />
          <div
            className="absolute inset-0 bg-gradient-to-r from-[#121110]/95 via-[#121110]/80 to-[#121110]/45"
            aria-hidden="true"
          />

          <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 py-10 sm:py-14 max-w-3xl space-y-3">
            <span className="inline-block px-2.5 py-0.5 rounded-full bg-[var(--tc-primary)] text-white text-[11px] font-bold uppercase tracking-wider">
              About {platform.companyName}
            </span>
            <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight leading-tight">
              Great Food, Effortless Hospitality.
            </h1>
            <p className="text-sm sm:text-base text-stone-300 leading-relaxed max-w-2xl">
              {platform.tagline}
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              <Link
                to="/restaurants"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-[var(--tc-primary)] to-[var(--tc-secondary)] text-white text-xs sm:text-sm font-bold hover:brightness-105 shadow-md"
              >
                <span>Explore Restaurants</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                to="/offers"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white text-xs sm:text-sm font-semibold"
              >
                <span>View Offers</span>
              </Link>
            </div>
          </div>
        </section>

        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-10">
          {/* 4-Step How It Works */}
          <section className="rounded-3xl bg-white border border-stone-200/80 p-6 sm:p-8 shadow-xs space-y-6">
            <div className="text-center max-w-xl mx-auto space-y-1">
              <h2 className="font-display text-xl sm:text-2xl font-bold text-stone-950">
                Why Guests &amp; Restaurants Love {platform.companyName}
              </h2>
              <p className="text-xs sm:text-sm text-stone-500">
                Built for fast mobile ordering, accurate kitchen execution, and transparent checkout.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {platformSteps.map((step) => (
                <div
                  key={step.num}
                  className="flex flex-col items-center text-center space-y-2.5 p-4 rounded-2xl bg-[#FAF6F0]/70 border border-stone-200/60"
                >
                  <div className="relative">
                    <div className="w-12 h-12 rounded-2xl bg-[var(--tc-primary-soft)] text-[var(--tc-primary)] flex items-center justify-center">
                      <step.icon className="w-5 h-5" />
                    </div>
                    <span className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-[var(--tc-primary)] text-white font-mono text-[11px] font-bold flex items-center justify-center shadow-xs">
                      {step.num}
                    </span>
                  </div>
                  <h3 className="font-display text-base font-bold text-stone-950">
                    {step.title}
                  </h3>
                  <p className="text-xs text-stone-600 leading-relaxed">{step.body}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Order Modes + Payments + Company Info Grid */}
          <section className="grid lg:grid-cols-3 gap-6">
            <div className="rounded-2xl bg-white border border-stone-200/80 p-6 space-y-4 shadow-xs">
              <h2 className="font-display text-lg font-bold text-stone-950">
                Three Ways to Order
              </h2>
              <div className="space-y-3 text-xs text-stone-600">
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-xl bg-[var(--tc-primary-soft)] text-[var(--tc-primary)] flex items-center justify-center shrink-0">
                    <QrCode className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="font-bold text-stone-900 text-sm">Dine-In QR</p>
                    <p>Scan your table QR code and order directly to your table number.</p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-xl bg-[var(--tc-primary-soft)] text-[var(--tc-primary)] flex items-center justify-center shrink-0">
                    <ShoppingBag className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="font-bold text-stone-900 text-sm">Takeaway Pickup</p>
                    <p>Order ahead and skip the counter wait when your meal is ready.</p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-xl bg-[var(--tc-primary-soft)] text-[var(--tc-primary)] flex items-center justify-center shrink-0">
                    <Bike className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="font-bold text-stone-900 text-sm">Doorstep Delivery</p>
                    <p>Freshly prepared meals delivered straight to your address.</p>
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-2xl bg-white border border-stone-200/80 p-6 space-y-4 shadow-xs">
              <h2 className="font-display text-lg font-bold text-stone-950">
                Flexible Payments &amp; Live Alerts
              </h2>
              <div className="space-y-3 text-xs text-stone-600">
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-xl bg-[var(--tc-primary-soft)] text-[var(--tc-primary)] flex items-center justify-center shrink-0">
                    <Smartphone className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="font-bold text-stone-900 text-sm">UPI, Card &amp; Cash</p>
                    <p>Instant digital payment confirmation or pay on delivery/table.</p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-xl bg-[var(--tc-primary-soft)] text-[var(--tc-primary)] flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="font-bold text-stone-900 text-sm">For Restaurant Partners</p>
                    <p>Isolated POS billing, KOT kitchen queue, CRM, and promo popups.</p>
                  </div>
                </div>
              </div>
              <div className="pt-2 flex flex-wrap gap-2">
                <Link
                  to="/vendor/login"
                  className="px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-bold hover:bg-stone-800"
                >
                  Vendor Portal
                </Link>
                <Link
                  to="/admin/login"
                  className="px-4 py-2 rounded-xl border border-stone-300 text-stone-800 text-xs font-bold hover:bg-stone-50"
                >
                  Super Admin
                </Link>
              </div>
            </div>

            <div className="rounded-2xl bg-white border border-stone-200/80 p-6 space-y-3 shadow-xs">
              <h2 className="font-display text-lg font-bold text-stone-950">
                Headquarters &amp; Contact
              </h2>
              <div className="space-y-2.5 text-xs text-stone-600">
                {(platform.address || platform.location) && (
                  <p className="flex items-start gap-2">
                    <MapPin className="w-4 h-4 text-[var(--tc-primary)] shrink-0 mt-0.5" />
                    <span>
                      {platform.address
                        ? `${platform.address}${platform.location ? `, ${platform.location}` : ''}`
                        : platform.location}
                    </span>
                  </p>
                )}
                <p className="flex items-center gap-2">
                  <Phone className="w-4 h-4 text-[var(--tc-primary)] shrink-0" />
                  <span>{platform.contactPhone}</span>
                </p>
                <p className="flex items-center gap-2">
                  <Mail className="w-4 h-4 text-[var(--tc-primary)] shrink-0" />
                  <span className="break-all">{platform.contactEmail}</span>
                </p>
                {platform.socialLinks.website && (
                  <p className="flex items-center gap-2">
                    <Globe className="w-4 h-4 text-[var(--tc-primary)] shrink-0" />
                    <a
                      href={platform.socialLinks.website}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[var(--tc-primary)] hover:underline break-all"
                    >
                      {platform.socialLinks.website}
                    </a>
                  </p>
                )}
                {contactDemoEnabled && (
                  <button
                    type="button"
                    onClick={() => openDemoEnquiry({ source: 'contact' })}
                    className="pt-2 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--tc-primary)] hover:brightness-110 text-white text-xs font-bold cursor-pointer transition-all"
                  >
                    {saasPublic?.landing.demoCtaText || 'Get Free Demo'}
                  </button>
                )}
              </div>
            </div>
          </section>
        </div>
      </main>

      <PublicWebsiteFooter />
      <PublicMobileBottomNav />
    </div>
  );
}
