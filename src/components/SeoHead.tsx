import { useEffect } from 'react';
import type { SeoConfig } from '../shared/types';

interface SeoHeadProps {
  seo?: Partial<SeoConfig>;
  siteName?: string;
  defaultTitle: string;
  defaultDescription: string;
  structuredData?: Record<string, unknown> | null;
}

function upsertMeta(attr: 'name' | 'property', key: string, content: string): void {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonical(href: string): void {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', 'canonical');
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

function resolveAbsoluteUrl(url: string | undefined): string {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://')) return url;
  if (typeof window !== 'undefined' && url.startsWith('/')) {
    return `${window.location.origin}${url}`;
  }
  return url;
}

export function SeoHead({
  seo,
  siteName = 'TableCraft',
  defaultTitle,
  defaultDescription,
  structuredData,
}: SeoHeadProps) {
  useEffect(() => {
    const title = seo?.metaTitle?.trim() || defaultTitle;
    const description = seo?.metaDescription?.trim() || defaultDescription;
    const keywords = seo?.keywords?.trim() || '';
    const ogTitle = seo?.ogTitle?.trim() || title;
    const ogDescription = seo?.ogDescription?.trim() || description;
    const ogImage = resolveAbsoluteUrl(seo?.ogImageUrl?.trim());
    const currentUrl =
      seo?.canonicalUrl?.trim() ||
      (typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : '');
    const robots = seo?.robotsIndex === false ? 'noindex, nofollow' : 'index, follow';

    document.title = title;

    upsertMeta('name', 'description', description);
    if (keywords) upsertMeta('name', 'keywords', keywords);
    upsertMeta('name', 'robots', robots);

    upsertMeta('property', 'og:type', 'website');
    upsertMeta('property', 'og:site_name', siteName);
    upsertMeta('property', 'og:title', ogTitle);
    upsertMeta('property', 'og:description', ogDescription);
    if (currentUrl) upsertMeta('property', 'og:url', currentUrl);
    if (ogImage) upsertMeta('property', 'og:image', ogImage);

    upsertMeta('name', 'twitter:card', 'summary_large_image');
    upsertMeta('name', 'twitter:title', ogTitle);
    upsertMeta('name', 'twitter:description', ogDescription);
    if (ogImage) upsertMeta('name', 'twitter:image', ogImage);

    if (currentUrl) {
      upsertCanonical(currentUrl);
    }

    const scriptId = 'tablecraft-json-ld';
    let script = document.getElementById(scriptId) as HTMLScriptElement | null;
    if (structuredData && seo?.structuredDataEnabled !== false) {
      if (!script) {
        script = document.createElement('script');
        script.id = scriptId;
        script.type = 'application/ld+json';
        document.head.appendChild(script);
      }
      script.textContent = JSON.stringify(structuredData);
    } else if (script) {
      script.remove();
    }
  }, [seo, siteName, defaultTitle, defaultDescription, structuredData]);

  return null;
}
