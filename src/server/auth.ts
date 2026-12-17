import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { db, hashPassword, verifyPassword } from './db.ts';

export interface AuthSession {
  token: string;
  role: 'customer' | 'admin';
  customerId: string | null;
  displayName: string;
  expiresAt: string;
}

export interface AuthenticatedRequest extends Request {
  session?: AuthSession;
}

const SESSION_DURATION_HOURS = 24;

export function createSession(
  role: 'customer' | 'admin',
  customerId: string | null,
  displayName: string
): AuthSession {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_DURATION_HOURS * 3600 * 1000).toISOString();

  db.prepare(`
    INSERT INTO auth_sessions (token, role, customer_id, display_name, expires_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(token, role, customerId, displayName, expiresAt);

  return { token, role, customerId, displayName, expiresAt };
}

export function getSessionFromToken(token: string): AuthSession | null {
  if (!token) return null;
  const row = db
    .prepare(`
      SELECT token, role, customer_id, display_name, expires_at
      FROM auth_sessions
      WHERE token = ?
    `)
    .get(token) as
    | {
        token: string;
        role: 'customer' | 'admin';
        customer_id: string | null;
        display_name: string;
        expires_at: string;
      }
    | undefined;

  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM auth_sessions WHERE token = ?').run(token);
    return null;
  }

  return {
    token: row.token,
    role: row.role,
    customerId: row.customer_id,
    displayName: row.display_name,
    expiresAt: row.expires_at,
  };
}

export function revokeSession(token: string): void {
  db.prepare('DELETE FROM auth_sessions WHERE token = ?').run(token);
}

export function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  const session = getSessionFromToken(token);
  if (!session) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }
  req.session = session;
  next();
}

export function requireAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.session) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (req.session.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privileges required for this resource.' });
    return;
  }
  next();
}

export function isAdminConfigured(): { configuredViaEnv: boolean; claimedInDb: boolean } {
  const envPass = (process.env.ADMIN_PASSCODE || '').trim();
  if (envPass.length > 0) {
    return { configuredViaEnv: true, claimedInDb: true };
  }
  const row = db
    .prepare("SELECT value FROM system_config WHERE key = 'admin_passcode_hash'")
    .get() as { value: string } | undefined;
  return { configuredViaEnv: false, claimedInDb: Boolean(row?.value) };
}

export function verifyAdminPasscode(passcode: string): boolean {
  const envPass = (process.env.ADMIN_PASSCODE || '').trim();
  if (envPass.length > 0) {
    const a = Buffer.from(passcode);
    const b = Buffer.from(envPass);
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }
  const row = db
    .prepare("SELECT value FROM system_config WHERE key = 'admin_passcode_hash'")
    .get() as { value: string } | undefined;
  if (!row?.value) return false;
  return verifyPassword(passcode, row.value);
}

export function claimAdminPasscode(passcode: string): boolean {
  const status = isAdminConfigured();
  if (status.configuredViaEnv || status.claimedInDb) {
    return false;
  }
  const hashed = hashPassword(passcode);
  const res = db
    .prepare(`
      INSERT INTO system_config (key, value)
      VALUES ('admin_passcode_hash', ?)
      ON CONFLICT(key) DO NOTHING
    `)
    .run(hashed);
  return res.changes > 0;
}
