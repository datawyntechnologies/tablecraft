import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, Globe, Save, Tag, Upload } from 'lucide-react';
import AdminLayout from './AdminLayout';
import { useAuth } from '../context/AuthContext';
import { usePlatform } from '../context/PlatformContext';
import { BrandMark } from '../components/BrandMark';
import LoginBrandingEditor from '../components/LoginBrandingEditor';
import type { PlatformSettings } from '../shared/types';

export default function AdminSettingsPage() {
  const { apiFetch } = useAuth();
  const { platform, setPlatform } = usePlatform();

  const [companyName, setCompanyName] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [tagline, setTagline] = useState('');
  const [location, setLocation] = useState('');
  const [address, setAddress] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#F97316');
  const [secondaryColor, setSecondaryColor] = useState('#EA580C');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [website, setWebsite] = useState('');
  const [instagram, setInstagram] = useState('');
  const [twitter, setTwitter] = useState('');
  const [linkedin, setLinkedin] = useState('');
  const [facebook, setFacebook] = useState('');

  // Platform SEO settings
  const [seoTitle, setSeoTitle] = useState('');
  const [seoDescription, setSeoDescription] = useState('');
  const [seoKeywords, setSeoKeywords] = useState('');
  const [ogTitle, setOgTitle] = useState('');
  const [ogDescription, setOgDescription] = useState('');
  const [ogImageUrl, setOgImageUrl] = useState('');
  const [canonicalUrl, setCanonicalUrl] = useState('');
  const [robotsIndex, setRobotsIndex] = useState(true);
  const [structuredDataEnabled, setStructuredDataEnabled] = useState(true);

  const [saving, setSaving] = useState(false);
  const [savedBanner, setSavedBanner] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setCompanyName(platform.companyName);
    setLogoUrl(platform.logoUrl);
    setTagline(platform.tagline);
    setLocation(platform.location);
    setAddress(platform.address || '');
    setPrimaryColor(platform.primaryColor || '#F97316');
    setSecondaryColor(platform.secondaryColor || '#EA580C');
    setContactEmail(platform.contactEmail);
    setContactPhone(platform.contactPhone);
    setWebsite(platform.socialLinks.website);
    setInstagram(platform.socialLinks.instagram);
    setTwitter(platform.socialLinks.twitter);
    setLinkedin(platform.socialLinks.linkedin);
    setFacebook(platform.socialLinks.facebook);
    if (platform.seo) {
      setSeoTitle(platform.seo.metaTitle || '');
      setSeoDescription(platform.seo.metaDescription || '');
      setSeoKeywords(platform.seo.keywords || '');
      setOgTitle(platform.seo.ogTitle || '');
      setOgDescription(platform.seo.ogDescription || '');
      setOgImageUrl(platform.seo.ogImageUrl || '');
      setCanonicalUrl(platform.seo.canonicalUrl || '');
      setRobotsIndex(platform.seo.robotsIndex ?? true);
      setStructuredDataEnabled(platform.seo.structuredDataEnabled ?? true);
    }
  }, [platform]);

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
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
    setSaving(true);
    setError('');
    setSavedBanner(false);
    try {
      const data = await apiFetch<{ platformSettings: PlatformSettings }>('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          companyName,
          logoUrl,
          tagline,
          location,
          address,
          primaryColor,
          secondaryColor,
          contactEmail,
          contactPhone,
          socialLinks: {
            website,
            instagram,
            twitter,
            linkedin,
            facebook,
          },
          seo: {
            metaTitle: seoTitle,
            metaDescription: seoDescription,
            keywords: seoKeywords,
            ogTitle,
            ogDescription,
            ogImageUrl,
            canonicalUrl,
            robotsIndex,
            structuredDataEnabled,
          },
        }),
      });
      setPlatform(data.platformSettings);
      setSavedBanner(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminLayout title="Platform Settings">
      <form onSubmit={handleSave} className="space-y-6 max-w-4xl">
        <div className="bg-white border border-slate-200/90 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <BrandMark
              name={companyName || 'TableCraft'}
              logoUrl={logoUrl}
              primaryColor={primaryColor}
              secondaryColor={secondaryColor}
              size="lg"
            />
            <div>
              <h1 className="font-display text-lg font-bold text-slate-950">
                Platform Company Identity &amp; Footer Sync
              </h1>
              <p className="text-xs text-slate-500">
                Changes sync live across the Admin Console, Login portals, and public Landing Page.
              </p>
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-slate-950 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-60 cursor-pointer shrink-0"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save Company Info'}
          </button>
        </div>

        {savedBanner && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 flex items-center gap-2">
            <Check className="w-4 h-4" />
            Platform company settings saved and synced live.
          </div>
        )}

        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
            {error}
          </div>
        )}

        <section className="bg-white border border-slate-200/90 rounded-2xl p-6 space-y-5">
          <h2 className="font-display text-base font-bold text-slate-950">
            Company Details &amp; Logo
          </h2>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Company Name</label>
              <input
                type="text"
                required
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Company Logo (Upload or URL)
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={logoUrl}
                  onChange={(e) => setLogoUrl(e.target.value)}
                  placeholder="https://... or upload logo"
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                />
                <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 text-xs font-medium cursor-pointer hover:bg-slate-100 shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  Upload
                  <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
                </label>
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Platform Tagline</label>
              <input
                type="text"
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Headquarters / Location
              </label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="City, Street Address, Country"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Full Address (shown on website footer &amp; contact pages)
              </label>
              <textarea
                rows={2}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Street, Building, City, State, PIN code, Country"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Contact Email</label>
              <input
                type="email"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Contact Phone</label>
              <input
                type="text"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
          </div>
        </section>

        <section className="bg-white border border-slate-200/90 rounded-2xl p-6 space-y-5">
          <div>
            <h2 className="font-display text-base font-bold text-slate-950">
              Website &amp; Dashboard Color Theme
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Primary and secondary accent colors applied live across the public website, admin dashboard, and login portals.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Primary Color</label>
              <div className="flex gap-2">
                <input
                  type="color"
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  className="w-11 h-10 rounded-xl border border-slate-300 cursor-pointer p-1 bg-white shrink-0"
                  aria-label="Pick primary color"
                />
                <input
                  type="text"
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  placeholder="#F97316"
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Secondary Color</label>
              <div className="flex gap-2">
                <input
                  type="color"
                  value={secondaryColor}
                  onChange={(e) => setSecondaryColor(e.target.value)}
                  className="w-11 h-10 rounded-xl border border-slate-300 cursor-pointer p-1 bg-white shrink-0"
                  aria-label="Pick secondary color"
                />
                <input
                  type="text"
                  value={secondaryColor}
                  onChange={(e) => setSecondaryColor(e.target.value)}
                  placeholder="#EA580C"
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                />
              </div>
            </div>
          </div>

          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 flex flex-wrap items-center gap-4">
            <p className="text-[11px] font-medium text-slate-500 w-full">Live Preview</p>
            <button
              type="button"
              className="px-4 py-2 rounded-xl text-white text-xs font-bold shadow-sm"
              style={{
                background: `linear-gradient(90deg, ${primaryColor}, ${secondaryColor})`,
              }}
            >
              Primary → Secondary
            </button>
            <span
              className="px-3 py-1.5 rounded-lg text-xs font-semibold"
              style={{ backgroundColor: primaryColor, color: '#fff' }}
            >
              Accent Badge
            </span>
            <span
              className="px-3 py-1.5 rounded-lg text-xs font-semibold border"
              style={{ borderColor: primaryColor, color: primaryColor }}
            >
              Outlined Tag
            </span>
            <BrandMark
              name={companyName || 'TableCraft'}
              logoUrl={logoUrl}
              primaryColor={primaryColor}
              secondaryColor={secondaryColor}
              size="sm"
            />
          </div>
        </section>

        <section className="bg-white border border-slate-200/90 rounded-2xl p-6 space-y-5">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-slate-700" />
            <h2 className="font-display text-base font-bold text-slate-950">Social Media Links</h2>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Website URL</label>
              <input
                type="url"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="https://yourcompany.com"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Instagram URL</label>
              <input
                type="url"
                value={instagram}
                onChange={(e) => setInstagram(e.target.value)}
                placeholder="https://instagram.com/..."
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">X / Twitter URL</label>
              <input
                type="url"
                value={twitter}
                onChange={(e) => setTwitter(e.target.value)}
                placeholder="https://x.com/..."
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">LinkedIn URL</label>
              <input
                type="url"
                value={linkedin}
                onChange={(e) => setLinkedin(e.target.value)}
                placeholder="https://linkedin.com/company/..."
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Facebook URL</label>
              <input
                type="url"
                value={facebook}
                onChange={(e) => setFacebook(e.target.value)}
                placeholder="https://facebook.com/..."
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-mono"
              />
            </div>
          </div>
        </section>

        <section className="bg-white border border-slate-200/90 rounded-2xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-slate-950">
                Website SEO &amp; Search Engine Content
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Controls meta tags, OpenGraph social cards, Schema.org JSON-LD, and crawler indexing for the main platform website.
              </p>
            </div>
            <a
              href="/sitemap.xml"
              target="_blank"
              rel="noreferrer"
              className="text-xs font-mono text-slate-600 hover:text-slate-950 underline shrink-0"
            >
              /sitemap.xml
            </a>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
            <p className="text-[11px] font-medium text-slate-500">Live Search Engine Snippet Preview</p>
            <p className="text-base font-semibold text-blue-700 truncate">
              {seoTitle || `${companyName} — Restaurant POS & Ordering Platform`}
            </p>
            <p className="text-xs font-mono text-emerald-700 truncate">
              {canonicalUrl || (typeof window !== 'undefined' ? window.location.origin : 'https://tablecraft.io')}
            </p>
            <p className="text-xs text-slate-600 line-clamp-2">
              {seoDescription || tagline}
            </p>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <div className="flex justify-between mb-1">
                <label className="text-xs font-medium text-slate-700">Meta Title (Recommended 30–60 chars)</label>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">{seoTitle.length} chars</span>
              </div>
              <input
                type="text"
                value={seoTitle}
                onChange={(e) => setSeoTitle(e.target.value)}
                placeholder="TableCraft — Restaurant POS, QR Menu & Ordering Platform"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <div className="flex justify-between mb-1">
                <label className="text-xs font-medium text-slate-700">Meta Description (Recommended 120–160 chars)</label>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">{seoDescription.length} chars</span>
              </div>
              <textarea
                rows={2}
                value={seoDescription}
                onChange={(e) => setSeoDescription(e.target.value)}
                placeholder="Describe your platform for Google & Bing search results..."
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Search Keywords (Comma-separated)</label>
              <input
                type="text"
                value={seoKeywords}
                onChange={(e) => setSeoKeywords(e.target.value)}
                placeholder="restaurant POS, QR digital menu, dine in takeaway delivery"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">OpenGraph Share Title</label>
              <input
                type="text"
                value={ogTitle}
                onChange={(e) => setOgTitle(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Canonical Base URL (Optional)</label>
              <input
                type="url"
                value={canonicalUrl}
                onChange={(e) => setCanonicalUrl(e.target.value)}
                placeholder="https://yourdomain.com"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-mono"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">OpenGraph Share Description</label>
              <input
                type="text"
                value={ogDescription}
                onChange={(e) => setOgDescription(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Social Share Card Image URL (og:image)</label>
              <input
                type="text"
                value={ogImageUrl}
                onChange={(e) => setOgImageUrl(e.target.value)}
                placeholder="/src/assets/images/hero_bistro_banner_1796549760024.jpg"
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-xs font-mono"
              />
            </div>

            <label className="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
              <span className="text-xs font-medium text-slate-800">Allow Search Engine Indexing (index, follow)</span>
              <input
                type="checkbox"
                checked={robotsIndex}
                onChange={(e) => setRobotsIndex(e.target.checked)}
                className="w-4 h-4 accent-slate-900"
              />
            </label>

            <label className="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
              <span className="text-xs font-medium text-slate-800">Enable Schema.org JSON-LD Structured Data</span>
              <input
                type="checkbox"
                checked={structuredDataEnabled}
                onChange={(e) => setStructuredDataEnabled(e.target.checked)}
                className="w-4 h-4 accent-slate-900"
              />
            </label>
          </div>
        </section>

        <section className="bg-white border border-slate-200/90 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <span className="w-10 h-10 rounded-xl bg-slate-100 text-slate-800 flex items-center justify-center shrink-0">
              <Tag className="w-5 h-5" />
            </span>
            <div>
              <h2 className="font-display text-base font-bold text-slate-950">
                Special Offers &amp; Promotional Offer Popup Card
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Homepage deal cards, promo code generation, and the Promotional Offer Popup Card now have their own dedicated dashboard section.
              </p>
            </div>
          </div>
          <Link
            to="/admin/offers"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 text-white text-xs font-semibold whitespace-nowrap shrink-0"
          >
            Open Offers &amp; Popups
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </section>
      </form>

      <div className="mt-8 max-w-6xl">
        <div className="mb-4">
          <h2 className="font-display text-lg font-bold text-slate-950">Login Page Branding</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Customize the platform-wide sign-in page shown at /login. Vendors can override this with their own tenant branding.
          </p>
        </div>
        <LoginBrandingEditor endpoint="/api/admin/login-branding" />
      </div>
    </AdminLayout>
  );
}
