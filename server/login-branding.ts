import type { LoginBrandingContent, LoginBranding } from '../src/shared/types.js';
import { isSafeHexColor, isSafeImageUrl } from './validators.js';

// Login-page branding is display-only content. Every field is optional;
// empty/invalid values are dropped so layered resolution falls back to the
// inherited (platform/default) value. Image URLs and hex colors are validated.
export function sanitizeLoginBrandingContent(raw: unknown): LoginBrandingContent {
  const out: LoginBrandingContent = {};
  if (!raw || typeof raw !== 'object') return out;
  const b = raw as Record<string, unknown>;

  const text = (v: unknown, max: number): string | undefined => {
    if (typeof v !== 'string') return undefined;
    const t = v.trim().slice(0, max);
    return t || undefined;
  };
  const image = (v: unknown): string | undefined => {
    const t = text(v, 2000);
    return t && isSafeImageUrl(t) ? t : undefined;
  };
  const color = (v: unknown): string | undefined => {
    const t = text(v, 20);
    return t && isSafeHexColor(t) ? t : undefined;
  };

  const logoUrl = image(b.logoUrl);
  if (logoUrl) out.logoUrl = logoUrl;
  const brandName = text(b.brandName, 80);
  if (brandName) out.brandName = brandName;
  const primaryColor = color(b.primaryColor);
  if (primaryColor) out.primaryColor = primaryColor;
  const secondaryColor = color(b.secondaryColor);
  if (secondaryColor) out.secondaryColor = secondaryColor;
  const buttonColor = color(b.buttonColor);
  if (buttonColor) out.buttonColor = buttonColor;
  const backgroundColor = color(b.backgroundColor);
  if (backgroundColor) out.backgroundColor = backgroundColor;

  const left = b.leftSection;
  if (left && typeof left === 'object') {
    const l = left as Record<string, unknown>;
    const section: NonNullable<LoginBrandingContent['leftSection']> = {};
    const heading = text(l.heading, 160);
    if (heading) section.heading = heading;
    const highlightedText = text(l.highlightedText, 120);
    if (highlightedText) section.highlightedText = highlightedText;
    const tagline = text(l.tagline, 200);
    if (tagline) section.tagline = tagline;
    const description = text(l.description, 500);
    if (description) section.description = description;
    const bg = image(l.backgroundImageUrl);
    if (bg) section.backgroundImageUrl = bg;
    const decorative = image(l.decorativeImageUrl);
    if (decorative) section.decorativeImageUrl = decorative;
    const opacity = Number(l.overlayOpacity);
    if (Number.isFinite(opacity)) section.overlayOpacity = Math.max(0, Math.min(95, Math.round(opacity)));
    if (Object.keys(section).length) out.leftSection = section;
  }

  const card = b.loginCard;
  if (card && typeof card === 'object') {
    const c = card as Record<string, unknown>;
    const section: NonNullable<LoginBrandingContent['loginCard']> = {};
    const cardLogo = image(c.logoUrl);
    if (cardLogo) section.logoUrl = cardLogo;
    const heading = text(c.heading, 160);
    if (heading) section.heading = heading;
    const description = text(c.description, 300);
    if (description) section.description = description;
    const buttonLabel = text(c.buttonLabel, 60);
    if (buttonLabel) section.buttonLabel = buttonLabel;
    const securityMessage = text(c.securityMessage, 120);
    if (securityMessage) section.securityMessage = securityMessage;
    if (Object.keys(section).length) out.loginCard = section;
  }

  return out;
}

export function hasOwnBranding(b: LoginBrandingContent | LoginBranding | null | undefined): boolean {
  if (!b) return false;
  // Ignore metadata keys — a doc containing only publishedAt is effectively empty.
  return Object.keys(b).some((k) => k !== 'publishedAt' && k !== 'updatedAt');
}
