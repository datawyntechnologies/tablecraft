import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import type { AuthSessionUser, SidebarModuleKey } from '../src/shared/types.js';
import { getVendorById } from './store.js';

const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

const TOKEN_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

export function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(plain: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, hashHex] = parts;
  const expectedBuf = Buffer.from(hashHex, 'hex');
  const actualBuf = crypto.scryptSync(plain, salt, 64);
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

interface TokenPayload extends AuthSessionUser {
  exp: number;
}

export function signSessionToken(user: AuthSessionUser): string {
  const payload: TokenPayload = {
    ...user,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): AuthSessionUser | null {
  try {
    const [encoded, sig] = token.split('.');
    if (!encoded || !sig) return null;
    const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed.exp || parsed.exp < Date.now()) return null;
    const { exp: _exp, ...user } = parsed;
    return user;
  } catch {
    return null;
  }
}

export interface AuthedRequest extends Request {
  authUser?: AuthSessionUser;
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const user = verifySessionToken(token);
  if (!user) {
    res.status(401).json({ error: 'Invalid or expired session token' });
    return;
  }
  req.authUser = user;
  next();
}

export function requireSuperAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    if (req.authUser?.role !== 'super_admin') {
      res.status(403).json({ error: 'Super Admin access required' });
      return;
    }
    next();
  });
}

export function requireVendor(req: AuthedRequest, res: Response, next: NextFunction): void {
  requireAuth(req, res, async () => {
    if (req.authUser?.role !== 'vendor' || !req.authUser.vendorId) {
      res.status(403).json({ error: 'Vendor access required' });
      return;
    }
    const vendor = await getVendorById(req.authUser.vendorId);
    if (!vendor) {
      res.status(404).json({ error: 'Vendor account not found' });
      return;
    }
    if (vendor.status === 'suspended') {
      res.status(403).json({ error: 'Account suspended by platform administrator' });
      return;
    }
    next();
  });
}

export function requireVendorModule(moduleKey: SidebarModuleKey) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    requireVendor(req, res, async () => {
      const vendorId = req.authUser?.vendorId;
      if (!vendorId) {
        res.status(403).json({ error: 'Vendor scope missing' });
        return;
      }
      const vendor = await getVendorById(vendorId);
      if (!vendor) {
        res.status(404).json({ error: 'Vendor not found' });
        return;
      }
      if (!vendor.entitlements.sidebarModules[moduleKey]) {
        res.status(403).json({
          error: `Module "${moduleKey}" is disabled for your restaurant. Contact Super Admin.`,
          code: 'MODULE_DISABLED',
        });
        return;
      }
      next();
    });
  };
}
