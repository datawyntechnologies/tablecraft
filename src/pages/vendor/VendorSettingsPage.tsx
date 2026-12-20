import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiUrl } from '../../api';
import { ArrowRight, Check, ExternalLink, Save, Tag, Upload } from 'lucide-react';
import VendorLayout from './VendorLayout';
import { useAuth } from '../../context/AuthContext';
import { useVendorWorkspace } from '../../context/VendorWorkspaceContext';
import { BrandMark } from '../../components/BrandMark';
import LoginBrandingEditor from '../../components/LoginBrandingEditor';
import type {
  PaymentGatewayProvider,
  PublicPaymentCapabilities,
  Vendor,
} from '../../shared/types';

const HERO_PRESETS = [
  { label: 'Modern Bistro Dining Room', url: '/src/assets/images/hero_bistro_banner_1796549760024.jpg' },
  { label: 'Specialty Coffee & Bakery Bar', url: '/src/assets/images/hero_cafe_banner_1796549759877.jpg' },
  { label: 'Gourmet Smash Burger Grill', url: '/src/assets/images/dish_smash_burger_1796549761486.jpg' },
  { label: 'Wood-Fired Trattoria Oven', url: '/src/assets/images/dish_woodfire_pizza_1796549762097.jpg' },
];

export default function VendorSettingsPage() {
  const { apiFetch, setVendorState, can } = useAuth();
  const { vendor } = useVendorWorkspace();

  const [restaurantName, setRestaurantName] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [tagline, setTagline] = useState('');
  const [cuisineType, setCuisineType] = useState('');
  const [phone, setPhone] = useState('');
  const [supportEmail, setSupportEmail] = useState('');
  const [address, setAddress] = useState('');
  const [gstin, setGstin] = useState('');
  const [currencySymbol, setCurrencySymbol] = useState('₹');
  const [taxPercentage, setTaxPercentage] = useState(5);

  const [primaryColor, setPrimaryColor] = useState('#14532D');
  const [secondaryColor, setSecondaryColor] = useState('#B45309');
  const [themeMode, setThemeMode] = useState<'light' | 'dark'>('light');
  const [heroBannerUrl, setHeroBannerUrl] = useState('');
  const [openingHours, setOpeningHours] = useState('');

  const [vendorWhatsappEnabled, setVendorWhatsappEnabled] = useState(true);
  const [vendorEmailEnabled, setVendorEmailEnabled] = useState(true);

  // Dining Modes (Dine-In / Takeaway / Delivery)
  const [dineInEnabled, setDineInEnabled] = useState(true);
  const [takeawayEnabled, setTakeawayEnabled] = useState(true);
  const [deliveryEnabled, setDeliveryEnabled] = useState(true);
  const [deliveryFee, setDeliveryFee] = useState(40);
  const [freeDeliveryAbove, setFreeDeliveryAbove] = useState(600);
  const [estimatedPickupMins, setEstimatedPickupMins] = useState(15);
  const [estimatedDeliveryMins, setEstimatedDeliveryMins] = useState(35);

  // Payment Methods (Cash / Card / UPI & Gateway Provider)
  const [cashEnabled, setCashEnabled] = useState(true);
  const [cardEnabled, setCardEnabled] = useState(true);
  const [upiEnabled, setUpiEnabled] = useState(true);
  const [upiId, setUpiId] = useState('');
  const [gatewayProvider, setGatewayProvider] = useState<PaymentGatewayProvider>('auto');
  const [paymentCapabilities, setPaymentCapabilities] = useState<PublicPaymentCapabilities | null>(null);

  // Storefront SEO
  const [seoTitle, setSeoTitle] = useState('');
  const [seoDescription, setSeoDescription] = useState('');
  const [seoKeywords, setSeoKeywords] = useState('');
  const [ogTitle, setOgTitle] = useState('');
  const [ogDescription, setOgDescription] = useState('');
  const [ogImageUrl, setOgImageUrl] = useState('');
  const [robotsIndex, setRobotsIndex] = useState(true);
  const [structuredDataEnabled, setStructuredDataEnabled] = useState(true);

  const [saving, setSaving] = useState(false);
  const [savedBanner, setSavedBanner] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!vendor) return;
    const s = vendor.settings;
    setRestaurantName(s.restaurantName);
    setLogoUrl(s.logoUrl);
    setTagline(s.tagline);
    setCuisineType(s.cuisineType);
    setPhone(s.phone);
    setSupportEmail(s.supportEmail);
    setAddress(s.address);
    setGstin(s.gstin);
    setCurrencySymbol(s.currencySymbol);
    setTaxPercentage(s.taxPercentage);
    setPrimaryColor(s.primaryColor);
    setSecondaryColor(s.secondaryColor);
    setThemeMode(s.themeMode);
    setHeroBannerUrl(s.heroBannerUrl);
    setOpeningHours(s.openingHours);
    setVendorWhatsappEnabled(s.vendorWhatsappEnabled);
    setVendorEmailEnabled(s.vendorEmailEnabled);
    if (s.orderTypes) {
      setDineInEnabled(s.orderTypes.dineIn);
      setTakeawayEnabled(s.orderTypes.takeaway);
      setDeliveryEnabled(s.orderTypes.delivery);
      setDeliveryFee(s.orderTypes.deliveryFee);
      setFreeDeliveryAbove(s.orderTypes.freeDeliveryAbove);
      setEstimatedPickupMins(s.orderTypes.estimatedPickupMins);
      setEstimatedDeliveryMins(s.orderTypes.estimatedDeliveryMins);
    }
    if (s.paymentMethods) {
      setCashEnabled(s.paymentMethods.cash);
      setCardEnabled(s.paymentMethods.card);
      setUpiEnabled(s.paymentMethods.upi);
      setUpiId(s.paymentMethods.upiId || '');
      setGatewayProvider(s.paymentMethods.gatewayProvider || 'auto');
    }
    if (s.seo) {
      setSeoTitle(s.seo.metaTitle || '');
      setSeoDescription(s.seo.metaDescription || '');
      setSeoKeywords(s.seo.keywords || '');
      setOgTitle(s.seo.ogTitle || '');
      setOgDescription(s.seo.ogDescription || '');
      setOgImageUrl(s.seo.ogImageUrl || s.heroBannerUrl || '');
      setRobotsIndex(s.seo.robotsIndex ?? true);
      setStructuredDataEnabled(s.seo.structuredDataEnabled ?? true);
    }
  }, [vendor]);

  useEffect(() => {
    fetch(apiUrl('/api/public/payment-config'))
      .then((r) => r.json())
      .then((data: PublicPaymentCapabilities) => setPaymentCapabilities(data))
      .catch(() => undefined);
  }, []);

  if (!vendor) return null;
  const canEditSettings = can('settings', 'edit');

  const handleLogoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1_500_000) {
      setError('Logo image must be under 1.5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setLogoUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditSettings) return;
    setSaving(true);
    setError('');
    setSavedBanner(false);
    try {
      const data = await apiFetch<{ vendor: Vendor }>('/api/vendor/settings', {
        method: 'PUT',
        body: JSON.stringify({
          restaurantName,
          logoUrl,
          tagline,
          cuisineType,
          phone,
          supportEmail,
          address,
          gstin,
          currencySymbol,
          taxPercentage: Number(taxPercentage),
          primaryColor,
          secondaryColor,
          themeMode,
          heroBannerUrl,
          openingHours,
          vendorWhatsappEnabled,
          vendorEmailEnabled,
          orderTypes: {
            dineIn: dineInEnabled,
            takeaway: takeawayEnabled,
            delivery: deliveryEnabled,
            deliveryFee: Number(deliveryFee),
            freeDeliveryAbove: Number(freeDeliveryAbove),
            estimatedPickupMins: Number(estimatedPickupMins),
            estimatedDeliveryMins: Number(estimatedDeliveryMins),
          },
          paymentMethods: {
            cash: cashEnabled,
            card: cardEnabled,
            upi: upiEnabled,
            upiId,
            gatewayProvider,
          },
          seo: {
            metaTitle: seoTitle,
            metaDescription: seoDescription,
            keywords: seoKeywords,
            ogTitle,
            ogDescription,
            ogImageUrl,
            robotsIndex,
            structuredDataEnabled,
          },
        }),
      });
      setVendorState(data.vendor);
      setSavedBanner(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <VendorLayout moduleKey="settings" title="Vendor Settings & Website Branding">
      <form onSubmit={handleSave} className="space-y-6 max-w-5xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center gap-4">
            <BrandMark
              name={restaurantName || vendor.settings.restaurantName}
              logoUrl={logoUrl}
              primaryColor={primaryColor}
              secondaryColor={secondaryColor}
              size="lg"
            />
            <div>
              <h1 className="font-display text-lg font-bold text-slate-950">
                Live Brand &amp; Storefront Sync
              </h1>
              <p className="text-xs text-slate-500">
                Saving updates your Vendor Dashboard, GST receipts, and public QR menu (/r/{vendor.slug}) immediately.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <a
              href={`/r/${vendor.slug}?table=T1`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-800 hover:bg-slate-50"
            >
              Preview Website
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
            {canEditSettings && (
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-lg text-white text-sm font-medium cursor-pointer disabled:opacity-60"
              style={{ backgroundColor: primaryColor }}
            >
              <Save className="w-4 h-4" />
              {saving ? 'Syncing...' : 'Save & Sync Live'}
            </button>
            )}
          </div>
        </div>

        {savedBanner && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 flex items-center gap-2">
            <Check className="w-4 h-4" />
            Settings saved and synced live across your Dashboard, POS receipts, and QR Website.
          </div>
        )}

        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
            {error}
          </div>
        )}

        {/* Section 1: Company & Restaurant Profile */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <h2 className="font-display text-base font-bold text-slate-950">
            1. Company &amp; Restaurant Profile
          </h2>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Restaurant Name</label>
              <input
                type="text"
                required
                value={restaurantName}
                onChange={(e) => setRestaurantName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Cuisine / Category</label>
              <input
                type="text"
                value={cuisineType}
                onChange={(e) => setCuisineType(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Tagline</label>
              <input
                type="text"
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Logo URL or Upload</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={logoUrl}
                  onChange={(e) => setLogoUrl(e.target.value)}
                  placeholder="https://... or upload image"
                  className="flex-1 px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono"
                />
                <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-slate-50 text-xs font-medium cursor-pointer hover:bg-slate-100 shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  Upload
                  <input type="file" accept="image/*" onChange={handleLogoFile} className="hidden" />
                </label>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Phone Number</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Support Email</label>
              <input
                type="email"
                value={supportEmail}
                onChange={(e) => setSupportEmail(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">GSTIN / Tax Registration No.</label>
              <input
                type="text"
                value={gstin}
                onChange={(e) => setGstin(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Full Address (shown on receipts &amp; QR menu)</label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Currency Symbol</label>
              <input
                type="text"
                maxLength={4}
                value={currencySymbol}
                onChange={(e) => setCurrencySymbol(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Tax Percentage (%)</label>
              <input
                type="number"
                min={0}
                max={30}
                step={0.5}
                value={taxPercentage}
                onChange={(e) => setTaxPercentage(Number(e.target.value) || 0)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
              />
            </div>
          </div>
        </section>

        {/* Section 2: Website & Theme Customization */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <h2 className="font-display text-base font-bold text-slate-950">
            2. QR Website &amp; Theme Customization
          </h2>
          <div className="grid sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Primary Brand Color</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  className="w-10 h-10 rounded border border-slate-300 p-0.5 cursor-pointer"
                />
                <input
                  type="text"
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Secondary Accent Color</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={secondaryColor}
                  onChange={(e) => setSecondaryColor(e.target.value)}
                  className="w-10 h-10 rounded border border-slate-300 p-0.5 cursor-pointer"
                />
                <input
                  type="text"
                  value={secondaryColor}
                  onChange={(e) => setSecondaryColor(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">QR Menu Surface Theme</label>
              <div className="grid grid-cols-2 gap-2">
                {(['light', 'dark'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setThemeMode(m)}
                    className={`py-2 px-3 rounded-lg border text-xs font-semibold capitalize cursor-pointer ${
                      themeMode === m
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-300'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Hero Banner Preset or URL</label>
              <select
                value={HERO_PRESETS.some((p) => p.url === heroBannerUrl) ? heroBannerUrl : 'custom'}
                onChange={(e) => {
                  if (e.target.value !== 'custom') setHeroBannerUrl(e.target.value);
                }}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white mb-2"
              >
                {HERO_PRESETS.map((p) => (
                  <option key={p.url} value={p.url}>
                    {p.label}
                  </option>
                ))}
                <option value="custom">Custom Image URL</option>
              </select>
              <input
                type="text"
                value={heroBannerUrl}
                onChange={(e) => setHeroBannerUrl(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Opening &amp; Closing Hours</label>
              <input
                type="text"
                value={openingHours}
                onChange={(e) => setOpeningHours(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
          </div>
        </section>

        {/* Section 3: Notification Preferences (Respecting Super Admin Entitlements) */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h2 className="font-display text-base font-bold text-slate-950">
            3. Automated Customer Alert Preferences
          </h2>

          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-slate-900">WhatsApp Order &amp; Status Alerts</p>
              <p className="text-xs text-slate-600 mt-0.5">
                {vendor.entitlements.whatsappAlerts
                  ? 'Pause or resume automated WhatsApp confirmations and status updates.'
                  : 'Disabled by Admin (Contact Admin to Activate)'}
              </p>
            </div>
            {vendor.entitlements.whatsappAlerts ? (
              <input
                type="checkbox"
                checked={vendorWhatsappEnabled}
                onChange={(e) => setVendorWhatsappEnabled(e.target.checked)}
                className="w-5 h-5 accent-slate-900 cursor-pointer"
              />
            ) : (
              <span className="text-xs font-semibold text-amber-800 bg-amber-100 px-2.5 py-1 rounded">
                Disabled by Admin
              </span>
            )}
          </div>

          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-slate-900">Email Order &amp; Digital Receipt Alerts</p>
              <p className="text-xs text-slate-600 mt-0.5">
                {vendor.entitlements.emailAlerts
                  ? 'Pause or resume automated Email confirmations and digital GST invoices.'
                  : 'Disabled by Admin (Contact Admin to Activate)'}
              </p>
            </div>
            {vendor.entitlements.emailAlerts ? (
              <input
                type="checkbox"
                checked={vendorEmailEnabled}
                onChange={(e) => setVendorEmailEnabled(e.target.checked)}
                className="w-5 h-5 accent-slate-900 cursor-pointer"
              />
            ) : (
              <span className="text-xs font-semibold text-amber-800 bg-amber-100 px-2.5 py-1 rounded">
                Disabled by Admin
              </span>
            )}
          </div>
        </section>

        {/* Section 4: Fulfillment Modes & Payment Methods */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <h2 className="font-display text-base font-bold text-slate-950">
            4. Order Modes (Dine-In, Takeaway, Delivery) &amp; Payment Methods
          </h2>

          <div className="grid sm:grid-cols-3 gap-3">
            <label className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between cursor-pointer">
              <div>
                <p className="text-sm font-semibold text-slate-900">Dine-In</p>
                <p className="text-[11px] text-slate-500">Table QR &amp; server ordering</p>
              </div>
              <input
                type="checkbox"
                checked={dineInEnabled}
                onChange={(e) => setDineInEnabled(e.target.checked)}
                className="w-4 h-4 accent-slate-900"
              />
            </label>

            <label className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between cursor-pointer">
              <div>
                <p className="text-sm font-semibold text-slate-900">Takeaway</p>
                <p className="text-[11px] text-slate-500">Self-pickup at counter</p>
              </div>
              <input
                type="checkbox"
                checked={takeawayEnabled}
                onChange={(e) => setTakeawayEnabled(e.target.checked)}
                className="w-4 h-4 accent-slate-900"
              />
            </label>

            <label className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between cursor-pointer">
              <div>
                <p className="text-sm font-semibold text-slate-900">Delivery</p>
                <p className="text-[11px] text-slate-500">Doorstep local delivery</p>
              </div>
              <input
                type="checkbox"
                checked={deliveryEnabled}
                onChange={(e) => setDeliveryEnabled(e.target.checked)}
                className="w-4 h-4 accent-slate-900"
              />
            </label>
          </div>

          <div className="grid sm:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Delivery Fee ({currencySymbol})
              </label>
              <input
                type="number"
                min={0}
                value={deliveryFee}
                onChange={(e) => setDeliveryFee(Math.max(0, Number(e.target.value) || 0))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Free Delivery Above ({currencySymbol})
              </label>
              <input
                type="number"
                min={0}
                value={freeDeliveryAbove}
                onChange={(e) => setFreeDeliveryAbove(Math.max(0, Number(e.target.value) || 0))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Pickup Ready (mins)</label>
              <input
                type="number"
                min={1}
                value={estimatedPickupMins}
                onChange={(e) => setEstimatedPickupMins(Math.max(1, Number(e.target.value) || 15))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Delivery ETA (mins)</label>
              <input
                type="number"
                min={5}
                value={estimatedDeliveryMins}
                onChange={(e) => setEstimatedDeliveryMins(Math.max(5, Number(e.target.value) || 35))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200 space-y-3">
            <p className="text-xs font-semibold text-slate-700">Customer Checkout Payment Methods</p>
            <div className="grid sm:grid-cols-4 gap-3">
              <label className="p-3 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between cursor-pointer">
                <span className="text-sm font-medium text-slate-900">Cash</span>
                <input
                  type="checkbox"
                  checked={cashEnabled}
                  onChange={(e) => setCashEnabled(e.target.checked)}
                  className="w-4 h-4 accent-slate-900"
                />
              </label>
              <label className="p-3 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between cursor-pointer">
                <span className="text-sm font-medium text-slate-900">Card</span>
                <input
                  type="checkbox"
                  checked={cardEnabled}
                  onChange={(e) => setCardEnabled(e.target.checked)}
                  className="w-4 h-4 accent-slate-900"
                />
              </label>
              <label className="p-3 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between cursor-pointer">
                <span className="text-sm font-medium text-slate-900">UPI</span>
                <input
                  type="checkbox"
                  checked={upiEnabled}
                  onChange={(e) => setUpiEnabled(e.target.checked)}
                  className="w-4 h-4 accent-slate-900"
                />
              </label>
              <div>
                <input
                  type="text"
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                  placeholder="yourrestaurant@upi"
                  className="w-full h-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-4 pt-2 items-center">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Online Payment Gateway Provider (UPI &amp; Card)
                </label>
                <select
                  value={gatewayProvider}
                  onChange={(e) => setGatewayProvider(e.target.value as PaymentGatewayProvider)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
                >
                  <option value="auto">Auto-Detect (Recommended)</option>
                  <option value="built_in">Built-In UPI QR &amp; Card Gateway</option>
                  <option value="razorpay">Razorpay Checkout</option>
                  <option value="stripe">Stripe Checkout</option>
                </select>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1">
                <p className="font-semibold text-slate-800">Active Gateway Status</p>
                <p>
                  {gatewayProvider === 'razorpay' && !paymentCapabilities?.razorpayEnabled
                    ? 'Razorpay selected — using Built-In UPI & Card fallback until server Razorpay keys are added.'
                    : gatewayProvider === 'stripe' && !paymentCapabilities?.stripeEnabled
                      ? 'Stripe selected — using Built-In UPI & Card fallback until server Stripe keys are added.'
                      : paymentCapabilities?.razorpayEnabled
                        ? 'Live Razorpay API credentials active on server.'
                        : paymentCapabilities?.stripeEnabled
                          ? 'Live Stripe API credentials active on server.'
                          : 'Built-In Instant UPI QR & Luhn-verified Card Gateway active.'}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Section 5: Website SEO & Search Engine Content */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <h2 className="font-display text-base font-bold text-slate-950">
              5. Website SEO &amp; Search Engine Content
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Customize Google search titles, descriptions, keywords, OpenGraph share cards, and Restaurant Schema.org data for /r/{vendor.slug}.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
            <p className="text-[11px] font-medium text-slate-500">Live Google Search Preview</p>
            <p className="text-base font-semibold text-blue-700 truncate">
              {seoTitle || `${restaurantName} — ${cuisineType}`}
            </p>
            <p className="text-xs font-mono text-emerald-700 truncate">
              {typeof window !== 'undefined' ? `${window.location.origin}/r/${vendor.slug}` : `/r/${vendor.slug}`}
            </p>
            <p className="text-xs text-slate-600 line-clamp-2">{seoDescription || tagline}</p>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <div className="flex justify-between mb-1">
                <label className="text-xs font-medium text-slate-700">SEO Meta Title (30–60 chars recommended)</label>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">{seoTitle.length} chars</span>
              </div>
              <input
                type="text"
                value={seoTitle}
                onChange={(e) => setSeoTitle(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <div className="flex justify-between mb-1">
                <label className="text-xs font-medium text-slate-700">SEO Meta Description (120–160 chars recommended)</label>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">{seoDescription.length} chars</span>
              </div>
              <textarea
                rows={2}
                value={seoDescription}
                onChange={(e) => setSeoDescription(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">SEO Keywords</label>
              <input
                type="text"
                value={seoKeywords}
                onChange={(e) => setSeoKeywords(e.target.value)}
                placeholder="dine in, takeaway, delivery, wood fired pizza..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">OpenGraph Social Title</label>
              <input
                type="text"
                value={ogTitle}
                onChange={(e) => setOgTitle(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">OpenGraph Share Image URL</label>
              <input
                type="text"
                value={ogImageUrl}
                onChange={(e) => setOgImageUrl(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">OpenGraph Social Description</label>
              <input
                type="text"
                value={ogDescription}
                onChange={(e) => setOgDescription(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <label className="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
              <span className="text-xs font-medium text-slate-800">Index Storefront in Search Engines</span>
              <input
                type="checkbox"
                checked={robotsIndex}
                onChange={(e) => setRobotsIndex(e.target.checked)}
                className="w-4 h-4 accent-slate-900"
              />
            </label>

            <label className="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
              <span className="text-xs font-medium text-slate-800">Embed Restaurant &amp; Menu JSON-LD</span>
              <input
                type="checkbox"
                checked={structuredDataEnabled}
                onChange={(e) => setStructuredDataEnabled(e.target.checked)}
                className="w-4 h-4 accent-slate-900"
              />
            </label>
          </div>
        </section>

        {/* Section 6: Dedicated Offers & Promotional Popup Card Page Shortcut */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <span className="w-10 h-10 rounded-xl bg-slate-100 text-slate-800 flex items-center justify-center shrink-0">
              <Tag className="w-5 h-5" />
            </span>
            <div>
              <h2 className="font-display text-base font-bold text-slate-950">
                6. Special Offers &amp; Promotional Offer Popup Card
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Special Offer Cards ({vendor.settings.specialOffers?.filter((o) => o.active).length || 0} active), Promo Code Generator, and the Promotional Offer Popup Card are managed in their own dedicated workspace.
              </p>
            </div>
          </div>
          <Link
            to="/vendor/offers"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold whitespace-nowrap shrink-0"
          >
            Open Offers &amp; Popups
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </section>
      </form>

      {canEditSettings && (
        <div className="mt-8 max-w-6xl">
          <div className="mb-4">
            <h2 className="font-display text-lg font-bold text-slate-950">7. Login Page Branding</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Customize your restaurant&apos;s own sign-in page at{' '}
              <Link to={`/login?vendor=${vendor.slug}`} target="_blank" className="underline">
                /login?vendor={vendor.slug}
              </Link>
              . Empty fields inherit the platform default branding. This never affects other vendors.
            </p>
          </div>
          <LoginBrandingEditor endpoint="/api/vendor/login-branding" vendorSlug={vendor.slug} />
        </div>
      )}
    </VendorLayout>
  );
}
