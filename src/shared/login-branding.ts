import type { LoginBranding, LoginBrandingContent, LoginBrandingLeftSection, LoginBrandingLoginCard } from './types';

/**
 * Default login-page branding. Used when no published customization exists and
 * as the base layer under platform/vendor overrides. Image paths follow the
 * repo convention of root-relative /src/assets URLs copied into dist/.
 */
export const DEFAULT_LOGIN_BACKGROUND_IMAGE = '/src/assets/images/hero_bistro_banner_1796549760024.jpg';

export function defaultLoginBranding(): LoginBranding {
  return {
    brandName: 'TableCraft',
    logoUrl: '',
    primaryColor: '#F97316',
    secondaryColor: '#EA580C',
    buttonColor: '#F97316',
    backgroundColor: '#020617',
    leftSection: {
      heading: 'Welcome to TableCraft',
      highlightedText: 'TableCraft',
      tagline: 'Manage. Serve. Grow.',
      description: 'The complete restaurant management platform for your business.',
      backgroundImageUrl: DEFAULT_LOGIN_BACKGROUND_IMAGE,
      overlayOpacity: 55,
      decorativeImageUrl: '',
    },
    loginCard: {
      heading: 'Sign in to your account',
      description: 'Access your restaurant dashboard.',
      buttonLabel: 'Sign in',
      securityMessage: 'Secure & Trusted',
    },
  };
}

function cleanSection<T extends object>(s?: T | null): T | undefined {
  if (!s) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(s)) {
    if (v !== undefined && v !== '') out[k] = v;
  }
  return Object.keys(out).length ? (out as T) : undefined;
}

function mergeLeft(a?: LoginBrandingLeftSection, b?: LoginBrandingLeftSection): LoginBrandingLeftSection | undefined {
  const ca = cleanSection(a);
  const cb = cleanSection(b);
  if (!ca && !cb) return undefined;
  return { ...(ca || {}), ...(cb || {}) } as LoginBrandingLeftSection;
}

function mergeCard(a?: LoginBrandingLoginCard, b?: LoginBrandingLoginCard): LoginBrandingLoginCard | undefined {
  const ca = cleanSection(a);
  const cb = cleanSection(b);
  if (!ca && !cb) return undefined;
  return { ...(ca || {}), ...(cb || {}) } as LoginBrandingLoginCard;
}

/**
 * Layered merge: later layers override earlier ones field-by-field.
 * Empty strings in a later layer fall back to the earlier value so clearing
 * a field in the editor restores the inherited/default content.
 */
export function mergeLoginBranding(...layers: (LoginBrandingContent | null | undefined)[]): LoginBranding {
  const out: LoginBranding = {};
  for (const layer of layers) {
    if (!layer) continue;
    for (const k of ['logoUrl', 'brandName', 'primaryColor', 'secondaryColor', 'buttonColor', 'backgroundColor'] as const) {
      const v = layer[k];
      if (v !== undefined && v !== '') out[k] = v;
    }
    const left = mergeLeft(out.leftSection, layer.leftSection);
    if (left) out.leftSection = left;
    else delete out.leftSection;
    const card = mergeCard(out.loginCard, layer.loginCard);
    if (card) out.loginCard = card;
    else delete out.loginCard;
  }
  return out;
}

/** Resolve the effective branding: built-in defaults <- platform <- vendor. */
export function resolveLoginBranding(
  platformBranding?: LoginBrandingContent | null,
  vendorBranding?: LoginBrandingContent | null
): LoginBranding {
  return mergeLoginBranding(defaultLoginBranding(), platformBranding, vendorBranding);
}
