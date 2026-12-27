import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import {
  SIDEBAR_PERMISSION_MAP,
  type AuthSessionUser,
  type PermissionModuleKey,
  type SidebarModuleKey,
  type Vendor,
} from '../src/shared/types.js';
import { getVendorById, getVendorRoleById, getVendorUserById } from './store.js';
import { getEffectiveSidebarModules } from './saas.js';

const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

// Restaurant POS terminals stay logged in across full service days and
// overnight; 12h expired mid-shift and broke billing actions. Sessions are
// still bounded by sessionStorage (cleared when the tab/browser closes).
const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days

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
  /** Vendor doc fetched once per request by requireVendor — reused by
   *  permission guards and handlers to avoid duplicate DB round-trips. */
  authVendor?: Vendor;
}

/** Vendor resolved earlier in the same request chain, if any. */
export async function requestVendor(req: AuthedRequest, vendorId: string): Promise<Vendor | undefined> {
  if (req.authVendor?.id === vendorId) return req.authVendor;
  const vendor = await getVendorById(vendorId);
  if (vendor) req.authVendor = vendor;
  return vendor;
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
    const vendor = await requestVendor(req, req.authUser.vendorId);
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
      const vendor = await requestVendor(req, vendorId);
      if (!vendor) {
        res.status(404).json({ error: 'Vendor not found' });
        return;
      }
      if (req.authUser?.vendorUserId) {
        const staffUser = await getVendorUserById(req.authUser.vendorUserId);
        if (!staffUser || staffUser.vendorId !== vendorId || !staffUser.active) {
          res.status(403).json({ error: 'Staff account is inactive or not found.' });
          return;
        }
      }
      const effectiveModules = await getEffectiveSidebarModules(vendor);
      if (!effectiveModules[moduleKey]) {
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

// Reverse lookup: which sidebar module gates a given RBAC permission module.
const PERM_TO_SIDEBAR = new Map<PermissionModuleKey, SidebarModuleKey>();
for (const [sbKey, meta] of Object.entries(SIDEBAR_PERMISSION_MAP) as [
  SidebarModuleKey,
  { perm: PermissionModuleKey; sidebar: SidebarModuleKey },
][]) {
  if (!PERM_TO_SIDEBAR.has(meta.perm)) PERM_TO_SIDEBAR.set(meta.perm, meta.sidebar);
}

/**
 * Three-level authorization:
 *  1. Super Admin module entitlement (sidebarModules) must be enabled.
 *  2. Vendor "owner" sessions (no vendorUserId) get full access.
 *  3. Staff vendor users must have the requested action in their role's permissions.
 */
export function requireVendorPermission(perm: PermissionModuleKey, action: string, sidebarKey?: SidebarModuleKey) {
  const gateKey = sidebarKey ?? PERM_TO_SIDEBAR.get(perm) ?? 'settings';
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    requireVendor(req, res, async () => {
      const vendorId = req.authUser?.vendorId;
      if (!vendorId) {
        res.status(403).json({ error: 'Vendor scope missing' });
        return;
      }
      try {
        const vendor = await requestVendor(req, vendorId);
        if (!vendor) {
          res.status(404).json({ error: 'Vendor not found' });
          return;
        }
        const effectiveModules = await getEffectiveSidebarModules(vendor);
        if (!effectiveModules[gateKey]) {
          res.status(403).json({
            error: `Module "${gateKey}" is disabled for your restaurant. Contact Super Admin.`,
            code: 'MODULE_DISABLED',
          });
          return;
        }

        // Owner account (primary vendor login) has unrestricted access.
        if (!req.authUser?.vendorUserId) {
          next();
          return;
        }

        const staffUser = await getVendorUserById(req.authUser.vendorUserId);
        if (!staffUser || staffUser.vendorId !== vendorId || !staffUser.active) {
          res.status(403).json({ error: 'Staff account is inactive or not found.' });
          return;
        }
        const role = await getVendorRoleById(staffUser.roleId);
        const allowed = role?.permissions?.[perm] || [];
        if (!allowed.includes(action)) {
          res.status(403).json({
            error: `You do not have "${action}" permission for ${perm}.`,
            code: 'PERMISSION_DENIED',
          });
          return;
        }
        next();
      } catch (err) {
        next(err);
      }
    });
  };
}
