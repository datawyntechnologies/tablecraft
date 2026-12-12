const configuredApiUrl = import.meta.env.VITE_API_URL?.trim().replace(/\/+$/, '') ?? '';

export function apiUrl(path = '/'): string {
  if (/^https?:\/\//i.test(path)) return path;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${configuredApiUrl}${normalizedPath}`;
}

export function apiWebSocketUrl(path = '/ws'): string {
  const base = configuredApiUrl || (typeof window !== 'undefined' ? window.location.origin : 'http://localhost');
  const url = new URL(path, base);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.toString();
}
