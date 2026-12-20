import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink, Monitor, RotateCcw, Save, Smartphone, Upload } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { defaultLoginBranding } from '../shared/login-branding';
import type { LoginBranding, LoginBrandingContent, LoginBrandingSettingsResponse } from '../shared/types';

const MAX_IMAGE_BYTES = 1_500_000;

const IMAGE_PRESETS = [
  { label: 'Bistro Dining Room', url: '/src/assets/images/hero_bistro_banner_1796549760024.jpg' },
  { label: 'Specialty Coffee & Bakery', url: '/src/assets/images/hero_cafe_banner_1796549759877.jpg' },
  { label: 'Gourmet Burger Grill', url: '/src/assets/images/dish_smash_burger_1796549761486.jpg' },
  { label: 'Wood-Fired Trattoria', url: '/src/assets/images/dish_woodfire_pizza_1796549762097.jpg' },
];

interface Props {
  /** Base API path, e.g. /api/admin/login-branding or /api/vendor/login-branding */
  endpoint: string;
  disabled?: boolean;
  /** Vendor slug for the "View live login" link (vendor scope only). */
  vendorSlug?: string;
}

interface FormState {
  brandName: string;
  logoUrl: string;
  primaryColor: string;
  secondaryColor: string;
  buttonColor: string;
  backgroundColor: string;
  heading: string;
  highlightedText: string;
  tagline: string;
  description: string;
  backgroundImageUrl: string;
  overlayOpacity: number;
  decorativeImageUrl: string;
  cardLogoUrl: string;
  cardHeading: string;
  cardDescription: string;
  buttonLabel: string;
  securityMessage: string;
}

function toForm(b: LoginBranding): FormState {
  return {
    brandName: b.brandName || '',
    logoUrl: b.logoUrl || '',
    primaryColor: b.primaryColor || '#F97316',
    secondaryColor: b.secondaryColor || '#EA580C',
    buttonColor: b.buttonColor || '#F97316',
    backgroundColor: b.backgroundColor || '#0B1220',
    heading: b.leftSection?.heading || '',
    highlightedText: b.leftSection?.highlightedText || '',
    tagline: b.leftSection?.tagline || '',
    description: b.leftSection?.description || '',
    backgroundImageUrl: b.leftSection?.backgroundImageUrl || '',
    overlayOpacity: b.leftSection?.overlayOpacity ?? 55,
    decorativeImageUrl: b.leftSection?.decorativeImageUrl || '',
    cardLogoUrl: b.loginCard?.logoUrl || '',
    cardHeading: b.loginCard?.heading || '',
    cardDescription: b.loginCard?.description || '',
    buttonLabel: b.loginCard?.buttonLabel || '',
    securityMessage: b.loginCard?.securityMessage || '',
  };
}

function toPayload(f: FormState): LoginBrandingContent {
  const s = (v: string) => v.trim();
  return {
    brandName: s(f.brandName) || undefined,
    logoUrl: s(f.logoUrl) || undefined,
    primaryColor: /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(s(f.primaryColor)) ? s(f.primaryColor) : undefined,
    secondaryColor: /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(s(f.secondaryColor)) ? s(f.secondaryColor) : undefined,
    buttonColor: /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(s(f.buttonColor)) ? s(f.buttonColor) : undefined,
    backgroundColor: /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(s(f.backgroundColor)) ? s(f.backgroundColor) : undefined,
    leftSection: {
      heading: s(f.heading) || undefined,
      highlightedText: s(f.highlightedText) || undefined,
      tagline: s(f.tagline) || undefined,
      description: s(f.description) || undefined,
      backgroundImageUrl: s(f.backgroundImageUrl) || undefined,
      overlayOpacity: Number.isFinite(f.overlayOpacity) ? f.overlayOpacity : undefined,
      decorativeImageUrl: s(f.decorativeImageUrl) || undefined,
    },
    loginCard: {
      logoUrl: s(f.cardLogoUrl) || undefined,
      heading: s(f.cardHeading) || undefined,
      description: s(f.cardDescription) || undefined,
      buttonLabel: s(f.buttonLabel) || undefined,
      securityMessage: s(f.securityMessage) || undefined,
    },
  };
}

function toPreviewBranding(f: FormState): LoginBranding {
  const d = defaultLoginBranding();
  return {
    ...d,
    brandName: f.brandName.trim() || d.brandName,
    logoUrl: f.logoUrl.trim(),
    primaryColor: f.primaryColor || d.primaryColor,
    secondaryColor: f.secondaryColor || d.secondaryColor,
    buttonColor: f.buttonColor || d.buttonColor,
    backgroundColor: f.backgroundColor || d.backgroundColor,
    leftSection: {
      heading: f.heading.trim() || d.leftSection?.heading,
      highlightedText: f.highlightedText.trim() || d.leftSection?.highlightedText,
      tagline: f.tagline.trim() || d.leftSection?.tagline,
      description: f.description.trim() || d.leftSection?.description,
      backgroundImageUrl: f.backgroundImageUrl.trim() || d.leftSection?.backgroundImageUrl,
      overlayOpacity: f.overlayOpacity,
      decorativeImageUrl: f.decorativeImageUrl.trim() || undefined,
    },
    loginCard: {
      logoUrl: f.cardLogoUrl.trim() || undefined,
      heading: f.cardHeading.trim() || d.loginCard?.heading,
      description: f.cardDescription.trim() || d.loginCard?.description,
      buttonLabel: f.buttonLabel.trim() || d.loginCard?.buttonLabel,
      securityMessage: f.securityMessage.trim() || d.loginCard?.securityMessage,
    },
  };
}

export default function LoginBrandingEditor({ endpoint, disabled, vendorSlug }: Props) {
  const { apiFetch } = useAuth();
  const [form, setForm] = useState<FormState>(() => toForm(defaultLoginBranding()));
  const [publishedAt, setPublishedAt] = useState<string | null>(null);
  const [hasDraft, setHasDraft] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'save' | 'publish' | 'restore' | null>(null);
  const [message, setMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [previewMode, setPreviewMode] = useState<'desktop' | 'mobile'>('desktop');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fileTarget = useRef<keyof FormState>('logoUrl');

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const applyResponse = (data: LoginBrandingSettingsResponse) => {
    setForm(toForm(data.effective));
    setHasDraft(Boolean(data.draft));
    setPublishedAt(data.published?.publishedAt || null);
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    apiFetch<LoginBrandingSettingsResponse>(endpoint)
      .then((data) => {
        if (!cancelled) applyResponse(data);
      })
      .catch((err) => {
        if (!cancelled) setMessage({ kind: 'err', text: (err as Error).message });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endpoint]);

  const pickImage = (target: keyof FormState) => {
    fileTarget.current = target;
    fileInputRef.current?.click();
  };

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setMessage({ kind: 'err', text: 'Only image files are allowed (PNG, JPG, WebP, SVG).' });
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setMessage({ kind: 'err', text: 'Image must be under 1.5 MB.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setForm((f) => ({ ...f, [fileTarget.current]: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  };

  const run = async (kind: 'save' | 'publish' | 'restore') => {
    setBusy(kind);
    setMessage(null);
    try {
      const payload = toPayload(form);
      let data: LoginBrandingSettingsResponse;
      if (kind === 'save') {
        data = await apiFetch<LoginBrandingSettingsResponse>(endpoint, {
          method: 'PUT',
          body: JSON.stringify({ branding: payload }),
        });
      } else if (kind === 'publish') {
        data = await apiFetch<LoginBrandingSettingsResponse>(`${endpoint}/publish`, {
          method: 'POST',
          body: JSON.stringify({ branding: payload }),
        });
      } else {
        data = await apiFetch<LoginBrandingSettingsResponse>(`${endpoint}/restore`, { method: 'POST' });
      }
      applyResponse(data);
      setMessage({
        kind: 'ok',
        text:
          kind === 'save'
            ? 'Draft saved. Publish when ready.'
            : kind === 'publish'
              ? 'Login branding published.'
              : 'Default branding restored.',
      });
    } catch (err) {
      setMessage({ kind: 'err', text: (err as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const preview = toPreviewBranding(form);
  const liveHref = vendorSlug ? `/login?vendor=${encodeURIComponent(vendorSlug)}` : '/login';

  const imageField = (
    label: string,
    value: string,
    onChange: (v: string) => void,
    onUpload: () => void,
    hint?: string
  ) => (
    <div>
      <label className="block text-xs font-medium text-slate-700 mb-1">{label}</label>
      <div className="flex gap-2">
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="https://… or /src/assets/…"
          className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
        />
        <button
          type="button"
          onClick={onUpload}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 text-xs font-medium hover:bg-slate-100 shrink-0 cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5" />
          Upload
        </button>
        {value && (
          <button
            type="button"
            onClick={() => onChange('')}
            className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-medium text-slate-500 hover:bg-slate-50 shrink-0 cursor-pointer"
          >
            Clear
          </button>
        )}
      </div>
      {hint && <p className="text-[11px] text-slate-400 mt-1">{hint}</p>}
      {value && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {IMAGE_PRESETS.map((p) => (
            <button
              key={p.url}
              type="button"
              onClick={() => onChange(p.url)}
              className={`px-2 py-1 rounded-lg text-[10px] font-medium border cursor-pointer ${
                value === p.url ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-400'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );

  const colorField = (label: string, value: string, onChange: (v: string) => void) => (
    <div>
      <label className="block text-xs font-medium text-slate-700 mb-1">{label}</label>
      <div className="flex gap-2">
        <input
          type="color"
          value={/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value) ? value : '#F97316'}
          onChange={(e) => onChange(e.target.value)}
          className="w-11 h-10 rounded-xl border border-slate-300 cursor-pointer p-1 bg-white shrink-0"
          aria-label={`Pick ${label}`}
        />
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="#F97316"
          className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
        />
      </div>
    </div>
  );

  const textField = (label: string, value: string, onChange: (v: string) => void, placeholder?: string, textarea = false) => (
    <div>
      <label className="block text-xs font-medium text-slate-700 mb-1">{label}</label>
      {textarea ? (
        <textarea
          rows={2}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
        />
      ) : (
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
        />
      )}
    </div>
  );

  const sectionCls = 'bg-white border border-slate-200/90 rounded-2xl p-6 space-y-5';
  const headingCls = 'font-display text-base font-bold text-slate-950';
  const subCls = 'text-xs text-slate-500 mt-0.5';

  return (
    <div className="space-y-6">
      <input ref={fileInputRef} type="file" accept="image/*" onChange={handleFile} className="hidden" />

      {/* Status bar */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="text-xs text-slate-500">
          {loading ? (
            'Loading login branding…'
          ) : (
            <>
              {hasDraft && <span className="inline-flex px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-semibold mr-2">Draft saved</span>}
              {publishedAt ? `Published ${new Date(publishedAt).toLocaleString()}` : 'Using inherited/default branding'}
            </>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex rounded-xl border border-slate-200 overflow-hidden">
            <button
              type="button"
              onClick={() => setPreviewMode('desktop')}
              className={`px-3 py-1.5 text-xs font-medium cursor-pointer ${previewMode === 'desktop' ? 'bg-slate-900 text-white' : 'bg-white text-slate-600'}`}
            >
              <Monitor className="w-3.5 h-3.5 inline mr-1" />
              Desktop
            </button>
            <button
              type="button"
              onClick={() => setPreviewMode('mobile')}
              className={`px-3 py-1.5 text-xs font-medium cursor-pointer ${previewMode === 'mobile' ? 'bg-slate-900 text-white' : 'bg-white text-slate-600'}`}
            >
              <Smartphone className="w-3.5 h-3.5 inline mr-1" />
              Mobile
            </button>
          </div>
          <a
            href={liveHref}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            View live
          </a>
        </div>
      </div>

      {message && (
        <div
          className={`p-3.5 rounded-xl border text-sm ${
            message.kind === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {message.text}
        </div>
      )}

      <div className="grid xl:grid-cols-[1fr_380px] gap-6 items-start">
        {/* ============ EDITOR ============ */}
        <div className="space-y-6 min-w-0">
          <section className={sectionCls}>
            <div>
              <h3 className={headingCls}>Brand Identity</h3>
              <p className={subCls}>Logo, name and colors shown on the login page.</p>
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              {textField('Brand Name', form.brandName, (v) => set('brandName', v), 'TableCraft')}
              {imageField('Brand Logo', form.logoUrl, (v) => set('logoUrl', v), () => pickImage('logoUrl'), 'PNG/SVG/WebP, under 1.5 MB. Stored as URL or data URL.')}
              {colorField('Primary Color', form.primaryColor, (v) => set('primaryColor', v))}
              {colorField('Secondary Color', form.secondaryColor, (v) => set('secondaryColor', v))}
              {colorField('Button Color', form.buttonColor, (v) => set('buttonColor', v))}
              {colorField('Page Background', form.backgroundColor, (v) => set('backgroundColor', v))}
            </div>
          </section>

          <section className={sectionCls}>
            <div>
              <h3 className={headingCls}>Left Showcase Panel</h3>
              <p className={subCls}>Desktop branding hero — headline, tagline, description and background image.</p>
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              {textField('Main Heading', form.heading, (v) => set('heading', v), 'Welcome to TableCraft')}
              {textField('Highlighted Text', form.highlightedText, (v) => set('highlightedText', v), 'TableCraft')}
              {textField('Tagline', form.tagline, (v) => set('tagline', v), 'Manage. Serve. Grow.')}
              {textField('Description', form.description, (v) => set('description', v), 'The complete restaurant management platform…', true)}
            </div>
            {imageField(
              'Background Image',
              form.backgroundImageUrl,
              (v) => set('backgroundImageUrl', v),
              () => pickImage('backgroundImageUrl'),
              'Recommended: 1600×1000+ JPG/WebP restaurant photography.'
            )}
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Image Overlay Darkness — {form.overlayOpacity}%
              </label>
              <input
                type="range"
                min={0}
                max={95}
                value={form.overlayOpacity}
                onChange={(e) => set('overlayOpacity', Number(e.target.value))}
                className="w-full accent-orange-500"
              />
            </div>
            {imageField(
              'Decorative Image (optional)',
              form.decorativeImageUrl,
              (v) => set('decorativeImageUrl', v),
              () => pickImage('decorativeImageUrl'),
              'Small accent image shown bottom-left on desktop.'
            )}
          </section>

          <section className={sectionCls}>
            <div>
              <h3 className={headingCls}>Login Card</h3>
              <p className={subCls}>Right-side sign-in panel content. Form fields themselves cannot be removed.</p>
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              {imageField('Card Logo / Icon', form.cardLogoUrl, (v) => set('cardLogoUrl', v), () => pickImage('cardLogoUrl'))}
              {textField('Card Heading', form.cardHeading, (v) => set('cardHeading', v), 'Sign in to your account')}
              {textField('Card Description', form.cardDescription, (v) => set('cardDescription', v), 'Access your restaurant dashboard.')}
              {textField('Button Label', form.buttonLabel, (v) => set('buttonLabel', v), 'Sign in')}
              {textField('Security Message', form.securityMessage, (v) => set('securityMessage', v), 'Secure & Trusted')}
            </div>
          </section>

          {/* Actions */}
          <section className="bg-white border border-slate-200/90 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <p className="text-xs text-slate-500 max-w-md">
              Save a draft to keep editing later, or publish to make changes live on the login page immediately.
            </p>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => run('save')}
                disabled={disabled || busy !== null || loading}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                {busy === 'save' ? 'Saving…' : 'Save Draft'}
              </button>
              <button
                type="button"
                onClick={() => run('publish')}
                disabled={disabled || busy !== null || loading}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-950 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
              >
                {busy === 'publish' ? 'Publishing…' : 'Publish'}
              </button>
              <button
                type="button"
                onClick={() => run('restore')}
                disabled={disabled || busy !== null || loading}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-red-200 bg-red-50 text-sm font-medium text-red-700 hover:bg-red-100 disabled:opacity-60 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                {busy === 'restore' ? 'Restoring…' : 'Restore Defaults'}
              </button>
            </div>
          </section>
        </div>

        {/* ============ PREVIEW ============ */}
        <div className="xl:sticky xl:top-6">
          <div className="bg-white border border-slate-200/90 rounded-2xl p-4">
            <p className="text-[11px] font-medium text-slate-500 mb-3 text-center">Live Preview</p>
            <div
              className={`mx-auto overflow-hidden rounded-xl border border-slate-300 shadow-inner ${
                previewMode === 'desktop' ? 'w-full' : 'w-[300px]'
              }`}
              style={{ backgroundColor: preview.backgroundColor || '#0B1220' }}
            >
              {previewMode === 'desktop' ? (
                <div className="flex" style={{ minHeight: 380 }}>
                  {/* left */}
                  <div className="relative flex-1 overflow-hidden" style={{ minHeight: 380 }}>
                    {preview.leftSection?.backgroundImageUrl && (
                      <>
                        <img src={preview.leftSection.backgroundImageUrl} alt="" className="absolute inset-0 w-full h-full object-cover" />
                        <div className="absolute inset-0 bg-slate-950" style={{ opacity: (preview.leftSection.overlayOpacity ?? 55) / 100 }} />
                      </>
                    )}
                    <div className="relative z-10 flex flex-col justify-between h-full p-4">
                      <div className="flex items-center gap-1.5">
                        {preview.logoUrl ? (
                          <img src={preview.logoUrl} alt="" className="w-6 h-6 rounded-md object-cover" />
                        ) : (
                          <span className="w-6 h-6 rounded-md bg-white/15" />
                        )}
                        <span className="text-[11px] font-bold text-white">{preview.brandName || 'TableCraft'}</span>
                      </div>
                      <div>
                        <p className="text-sm font-bold text-white leading-snug">
                          {preview.leftSection?.heading}
                          {preview.leftSection?.highlightedText ? (
                            <span style={{ color: preview.primaryColor }}> {preview.leftSection.highlightedText}</span>
                          ) : null}
                        </p>
                        {preview.leftSection?.tagline && (
                          <p className="text-[10px] font-semibold mt-1" style={{ color: preview.primaryColor }}>
                            {preview.leftSection.tagline}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                  {/* right card */}
                  <div className="w-[150px] bg-white p-3 flex flex-col">
                    <div className="w-6 h-6 rounded-lg mx-auto mb-2" style={{ backgroundColor: preview.primaryColor }} />
                    <p className="text-[10px] font-bold text-slate-900 text-center leading-tight">{preview.loginCard?.heading}</p>
                    <p className="text-[8px] text-slate-400 text-center mt-1">{preview.loginCard?.description}</p>
                    <div className="mt-auto pt-2 space-y-1">
                      <div className="h-4 rounded bg-slate-100" />
                      <div className="h-4 rounded bg-slate-100" />
                      <div className="h-5 rounded text-white text-[8px] font-bold flex items-center justify-center" style={{ backgroundColor: preview.buttonColor || preview.primaryColor }}>
                        {preview.loginCard?.buttonLabel}
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-3">
                  <div className="flex items-center justify-center gap-1.5 mb-3">
                    {preview.logoUrl ? (
                      <img src={preview.logoUrl} alt="" className="w-7 h-7 rounded-lg object-cover" />
                    ) : (
                      <span className="w-7 h-7 rounded-lg bg-white/15" />
                    )}
                    <span className="text-xs font-bold text-white">{preview.brandName || 'TableCraft'}</span>
                  </div>
                  <div className="bg-white rounded-xl p-3">
                    <div className="w-8 h-8 rounded-lg mx-auto mb-2" style={{ backgroundColor: preview.primaryColor }} />
                    <p className="text-[11px] font-bold text-slate-900 text-center">{preview.loginCard?.heading}</p>
                    <p className="text-[8px] text-slate-400 text-center mt-0.5">{preview.loginCard?.description}</p>
                    <div className="mt-3 space-y-1.5">
                      <div className="h-6 rounded-lg bg-slate-100" />
                      <div className="h-6 rounded-lg bg-slate-100" />
                      <div className="h-7 rounded-lg text-white text-[9px] font-bold flex items-center justify-center" style={{ backgroundColor: preview.buttonColor || preview.primaryColor }}>
                        {preview.loginCard?.buttonLabel}
                      </div>
                    </div>
                    <p className="text-[7px] text-slate-400 text-center mt-2">{preview.loginCard?.securityMessage}</p>
                  </div>
                </div>
              )}
            </div>
            <p className="text-[10px] text-slate-400 mt-2 text-center">
              Preview uses fallback text where fields are empty.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
