import crypto from 'crypto';
import type { Request, Response } from 'express';
import {
  createCustomerSession,
  getCustomerSessionByTokenHash,
  touchCustomerSession,
  type CustomerSession,
} from './store.js';

/**
 * Persistent QR-menu customer sessions.
 *
 * The browser holds an opaque bearer token (localStorage + an HttpOnly cookie
 * as a same-origin bonus). The server stores only its SHA-256 hash, so a
 * database leak never exposes usable tokens. Tokens are vendor-scoped: a
 * session issued for restaurant A can never read restaurant B's orders.
 *
 * Cookie note: the production frontend (tablecraft.datawyntechnologies.com)
 * calls the API cross-origin (table-cart-backend-omega.vercel.app), so the
 * cookie is SameSite=None;Secure best-effort — the `x-customer-session`
 * header is the authoritative channel and what the client actually sends.
 */

export const CUSTOMER_SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days, sliding
export const CUSTOMER_SESSION_COOKIE = 'tc_cs';
const SESSION_TOKEN_PREFIX = 'tcs_';

export function generateCustomerSessionToken(): string {
  return `${SESSION_TOKEN_PREFIX}${crypto.randomBytes(32).toString('base64url')}`;
}

export function hashCustomerSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token.trim()).digest('hex');
}

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(value);
  }
  return out;
}

/** Raw session token from the dedicated header or the HttpOnly cookie. */
export function extractCustomerSessionToken(req: Request): string {
  const header = req.headers['x-customer-session'];
  if (typeof header === 'string' && header.trim()) return header.trim();
  const cookies = parseCookies(req.headers.cookie);
  return cookies[CUSTOMER_SESSION_COOKIE]?.trim() || '';
}

function setSessionCookie(res: Response, token: string, req: Request): void {
  const maxAge = Math.floor(CUSTOMER_SESSION_TTL_MS / 1000);
  const secure =
    req.secure || req.headers['x-forwarded-proto'] === 'https' || process.env.NODE_ENV === 'production';
  const sameSite = secure ? 'None' : 'Lax';
  const parts = [
    `${CUSTOMER_SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${maxAge}`,
    'HttpOnly',
    `SameSite=${sameSite}`,
  ];
  if (secure) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

/**
 * Resolve a valid, unexpired, unrevoked session for this vendor from the
 * request's token. Returns undefined for missing/invalid/expired tokens —
 * callers decide whether to create a fresh session.
 */
export async function resolveCustomerSession(
  vendorId: string,
  req: Request
): Promise<CustomerSession | undefined> {
  const token = extractCustomerSessionToken(req);
  if (!token || token.length > 200) return undefined;
  const session = await getCustomerSessionByTokenHash(vendorId, hashCustomerSessionToken(token));
  if (!session || session.revokedAt) return undefined;
  if (session.expiresAt.getTime() <= Date.now()) return undefined;
  // Sliding expiration: activity keeps the session alive for another TTL.
  void touchCustomerSession(session.id, new Date(Date.now() + CUSTOMER_SESSION_TTL_MS)).catch(() => {});
  return session;
}

export interface EnsuredCustomerSession {
  session: CustomerSession;
  /** Raw token — only present when a NEW session was minted. Never log it. */
  token?: string;
}

/**
 * Return the caller's existing session or create a new one. On creation the
 * raw token is returned once (client stores it) and mirrored into an HttpOnly
 * cookie for same-origin deployments.
 */
export async function ensureCustomerSession(
  vendorId: string,
  req: Request,
  res: Response
): Promise<EnsuredCustomerSession> {
  const existing = await resolveCustomerSession(vendorId, req);
  if (existing) return { session: existing };

  const token = generateCustomerSessionToken();
  const now = new Date();
  const session: CustomerSession = {
    id: `csess-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`,
    vendorId,
    tokenHash: hashCustomerSessionToken(token),
    createdAt: now.toISOString(),
    lastSeenAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + CUSTOMER_SESSION_TTL_MS),
  };
  await createCustomerSession(session);
  setSessionCookie(res, token, req);
  return { session, token };
}
