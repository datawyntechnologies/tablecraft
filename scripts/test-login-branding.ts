/**
 * Login-page branding tests.
 *
 * Covers the pure sanitizer/merge logic plus a draft-collection round-trip.
 * Uses a dedicated test scope key (`vendor:test-login-branding`) and removes it
 * afterwards. Does NOT modify platform settings, vendors, orders, or payments.
 *
 * Usage: npx tsx scripts/test-login-branding.ts
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import { hasOwnBranding, sanitizeLoginBrandingContent } from '../server/login-branding.js';
import {
  deleteLoginBrandingDraft,
  getLoginBrandingDraft,
  saveLoginBrandingDraft,
} from '../server/store.js';
import {
  defaultLoginBranding,
  mergeLoginBranding,
  resolveLoginBranding,
} from '../src/shared/login-branding.js';
import type { LoginBrandingContent } from '../src/shared/types.js';

let passed = 0;
let failed = 0;
function assert(name: string, cond: boolean, detail = '') {
  if (cond) {
    passed++;
    console.log(`  PASS ${name}`);
  } else {
    failed++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

const TEST_SCOPE = 'vendor:test-login-branding' as const;

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('MONGODB_URI not set');
    process.exit(1);
  }
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
  console.log('Connected to MongoDB.\n');

  try {
    // ---------------- Sanitizer ----------------
    console.log('1. sanitizeLoginBrandingContent');
    const clean = sanitizeLoginBrandingContent({
      brandName: '  Bella Vista  ',
      logoUrl: 'https://cdn.example.com/logo.png',
      primaryColor: '#0F766E',
      secondaryColor: 'red', // invalid → dropped
      buttonColor: '#fff',
      backgroundColor: 'javascript:alert(1)', // invalid → dropped
      leftSection: {
        heading: ' Welcome in ',
        highlightedText: 'Bella Vista',
        tagline: 'Eat. Relax. Repeat.',
        description: 'A cozy neighborhood bistro.',
        backgroundImageUrl: '/src/assets/images/hero_bistro_banner_1796549760024.jpg',
        decorativeImageUrl: 'data:image/png;base64,AAAA',
        overlayOpacity: 150, // clamped to 95
      },
      loginCard: {
        logoUrl: 'ftp://bad.example/x.png', // invalid protocol → dropped
        heading: 'Staff Sign In',
        description: 'Access your dashboard.',
        buttonLabel: 'Enter',
        securityMessage: 'Secure & Trusted',
      },
    });
    assert('brandName trimmed', clean.brandName === 'Bella Vista');
    assert('logo https kept', clean.logoUrl === 'https://cdn.example.com/logo.png');
    assert('valid hex kept', clean.primaryColor === '#0F766E');
    assert('invalid hex dropped', clean.secondaryColor === undefined);
    assert('3-digit hex kept', clean.buttonColor === '#fff');
    assert('javascript: bg dropped', clean.backgroundColor === undefined);
    assert('heading trimmed', clean.leftSection?.heading === 'Welcome in');
    assert('overlay clamped to 95', clean.leftSection?.overlayOpacity === 95);
    assert('data:image decorative kept', clean.leftSection?.decorativeImageUrl === 'data:image/png;base64,AAAA');
    assert('ftp logo dropped', clean.loginCard?.logoUrl === undefined);
    assert('card heading kept', clean.loginCard?.heading === 'Staff Sign In');

    const zero = sanitizeLoginBrandingContent({ leftSection: { overlayOpacity: 0 } });
    assert('overlayOpacity 0 preserved', zero.leftSection?.overlayOpacity === 0);
    const neg = sanitizeLoginBrandingContent({ leftSection: { overlayOpacity: -10 } });
    assert('overlayOpacity clamped to 0', neg.leftSection?.overlayOpacity === 0);
    const nonObj = sanitizeLoginBrandingContent('nope');
    assert('non-object → {}', Object.keys(nonObj).length === 0);
    const emptySections = sanitizeLoginBrandingContent({ leftSection: { heading: '  ' }, loginCard: {} });
    assert('empty sections omitted', !emptySections.leftSection && !emptySections.loginCard);
    const evilImg = sanitizeLoginBrandingContent({
      leftSection: { backgroundImageUrl: 'javascript:alert(1)' },
      loginCard: { logoUrl: 'data:text/html,<script>x</script>' },
    });
    assert('unsafe bg image dropped', evilImg.leftSection?.backgroundImageUrl === undefined);
    assert('non-image data URL dropped', evilImg.loginCard?.logoUrl === undefined);
    assert('hasOwnBranding false for empty', !hasOwnBranding(evilImg));
    assert('hasOwnBranding true for content', hasOwnBranding(clean));
    assert('hasOwnBranding ignores publishedAt metadata', !hasOwnBranding({ publishedAt: '2026-01-01' }));
    assert('hasOwnBranding true with content+metadata', hasOwnBranding({ brandName: 'X', publishedAt: '2026-01-01' }));

    // ---------------- Merge / resolution ----------------
    console.log('\n2. Layered merge & tenant resolution');
    const defs = defaultLoginBranding();
    assert('defaults have brand name', defs.brandName === 'TableCraft');
    assert('defaults have heading', defs.leftSection?.heading === 'Welcome to TableCraft');
    assert('defaults have card heading', defs.loginCard?.heading === 'Sign in to your account');
    assert('defaults have bg image', Boolean(defs.leftSection?.backgroundImageUrl));

    const platform: LoginBrandingContent = {
      brandName: 'TableCraft',
      primaryColor: '#7C3AED',
      leftSection: { heading: 'Platform Hello', tagline: 'Platform tagline' },
    };
    const vendorB: LoginBrandingContent = {
      brandName: 'Bella Vista',
      leftSection: { heading: 'Vendor Hello', overlayOpacity: 70 },
      loginCard: { buttonLabel: 'Staff Login' },
    };
    const vendorA: LoginBrandingContent = { loginCard: { heading: 'A Restaurant' } };

    const resolvedPlatform = resolveLoginBranding(platform, null);
    assert('platform overrides default heading', resolvedPlatform.leftSection?.heading === 'Platform Hello');
    assert('platform color applied', resolvedPlatform.primaryColor === '#7C3AED');
    assert('untouched default kept (tagline)', resolvedPlatform.leftSection?.tagline === 'Platform tagline');
    assert('default card heading kept', resolvedPlatform.loginCard?.heading === 'Sign in to your account');

    const resolvedVendor = resolveLoginBranding(platform, vendorB);
    assert('vendor brandName wins', resolvedVendor.brandName === 'Bella Vista');
    assert('vendor heading wins', resolvedVendor.leftSection?.heading === 'Vendor Hello');
    assert('vendor overlay applied', resolvedVendor.leftSection?.overlayOpacity === 70);
    assert('platform color inherited', resolvedVendor.primaryColor === '#7C3AED');
    assert('platform tagline inherited', resolvedVendor.leftSection?.tagline === 'Platform tagline');
    assert('vendor button label wins', resolvedVendor.loginCard?.buttonLabel === 'Staff Login');
    assert('default card heading still fallback', resolvedVendor.loginCard?.heading === 'Sign in to your account');

    const resolvedA = resolveLoginBranding(platform, vendorA);
    assert('vendor A only overrides card heading', resolvedA.loginCard?.heading === 'A Restaurant');
    assert('vendor A inherits platform heading', resolvedA.leftSection?.heading === 'Platform Hello');
    assert('vendor A inherits platform brandName', resolvedA.brandName === 'TableCraft');

    const emptyStringLayer = mergeLoginBranding(defs, { brandName: '' }, { leftSection: { heading: '' } });
    assert('empty strings fall back to earlier layer', emptyStringLayer.brandName === 'TableCraft' && emptyStringLayer.leftSection?.heading === 'Welcome to TableCraft');

    const noBranding = resolveLoginBranding(null, null);
    assert('no branding → pure defaults', noBranding.brandName === 'TableCraft' && noBranding.leftSection?.heading === 'Welcome to TableCraft');

    // ---------------- Draft store round-trip ----------------
    console.log('\n3. Draft collection isolation');
    await deleteLoginBrandingDraft(TEST_SCOPE);
    const before = await getLoginBrandingDraft(TEST_SCOPE);
    assert('no draft initially', before === null);

    const draftPayload = sanitizeLoginBrandingContent({
      brandName: 'Draft Brand',
      leftSection: { heading: 'Draft Heading' },
    });
    await saveLoginBrandingDraft(TEST_SCOPE, 'vendor', 'test-login-branding', draftPayload);
    const saved = await getLoginBrandingDraft(TEST_SCOPE);
    const savedDraft = saved?.draft as LoginBrandingContent | undefined;
    assert('draft persisted', savedDraft?.brandName === 'Draft Brand');
    assert('draft scope is vendor', saved?.scope === 'vendor' && saved?.vendorId === 'test-login-branding');

    // Simulate publish: draft content becomes settings.loginBranding shape.
    const published = { ...savedDraft!, publishedAt: new Date().toISOString() };
    await deleteLoginBrandingDraft(TEST_SCOPE);
    const afterDelete = await getLoginBrandingDraft(TEST_SCOPE);
    assert('draft deleted after publish', afterDelete === null);
    const resolvedPublished = resolveLoginBranding(platform, published);
    assert('published draft resolves on public path', resolvedPublished.brandName === 'Draft Brand' && resolvedPublished.leftSection?.heading === 'Draft Heading');

    // Tenant isolation: another vendor scope sees nothing.
    const other = await getLoginBrandingDraft('vendor:other-vendor' as typeof TEST_SCOPE);
    assert('other vendor scope unaffected', other === null);
  } finally {
    await deleteLoginBrandingDraft(TEST_SCOPE);
    await mongoose.disconnect();
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
