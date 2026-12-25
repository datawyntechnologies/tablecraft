import { apiUrl } from '../api';

/**
 * Returns an optimized image URL for remote (http/https) images.
 * Remote vendor images are routed through /api/img which resizes them to
 * WebP at the requested width. Local assets, data URIs and blob URIs are
 * returned unchanged.
 */
export function optimizedImageUrl(
  url: string | undefined | null,
  width = 800,
  quality = 72,
): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  if (!/^https?:\/\//i.test(trimmed)) return trimmed;
  return apiUrl(`/api/img?src=${encodeURIComponent(trimmed)}&w=${width}&q=${quality}`);
}
