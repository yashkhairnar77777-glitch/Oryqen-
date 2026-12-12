import crypto from 'node:crypto';
import type { AdminPermission, AdminRole } from '../src/types/admin.ts';

export interface ServerAdminSession {
  jti: string;
  uid: string;
  email: string;
  displayName: string;
  role: AdminRole;
  permissions: AdminPermission[];
  issuedAtMs: number;
  expiresAtMs: number;
  revoked: boolean;
}

interface SignedSessionPayload {
  jti: string;
  uid: string;
  email: string;
  role: AdminRole;
  iat: number;
  exp: number;
}

const SESSION_PREFIX = 'osess.';
const DEFAULT_SESSION_TTL_MS = 60 * 60 * 1000; // 1 hour max
const MAX_ACTIVE_SESSIONS = 2000;

// Use server env signing secret if configured, otherwise a cryptographically random ephemeral key in memory
const ephemeralSigningKey = crypto.randomBytes(32);

function getSessionSigningKey(): Buffer {
  const configured = (process.env.ORYQEN_SESSION_SECRET ?? '').trim();
  if (configured.length >= 32) {
    return crypto.createHash('sha256').update(configured).digest();
  }
  return ephemeralSigningKey;
}

function signPayload(encodedPayload: string): string {
  return crypto
    .createHmac('sha256', getSessionSigningKey())
    .update(encodedPayload)
    .digest('base64url');
}

export class AdminSessionStore {
  private sessions = new Map<string, ServerAdminSession>();

  private pruneExpired(nowMs: number): void {
    if (this.sessions.size < MAX_ACTIVE_SESSIONS) return;
    for (const [jti, session] of this.sessions.entries()) {
      if (session.revoked || session.expiresAtMs <= nowMs) {
        this.sessions.delete(jti);
      }
    }
    if (this.sessions.size >= MAX_ACTIVE_SESSIONS) {
      const oldestKey = this.sessions.keys().next().value;
      if (oldestKey) this.sessions.delete(oldestKey);
    }
  }

  issueSession(params: {
    uid: string;
    email: string;
    displayName: string;
    role: AdminRole;
    permissions: AdminPermission[];
    firebaseExpMs?: number | null;
    nowMs?: number;
  }): { token: string; session: ServerAdminSession } {
    const nowMs = params.nowMs ?? Date.now();
    this.pruneExpired(nowMs);

    const defaultExpMs = nowMs + DEFAULT_SESSION_TTL_MS;
    const expiresAtMs =
      typeof params.firebaseExpMs === 'number' && params.firebaseExpMs > nowMs
        ? Math.min(defaultExpMs, params.firebaseExpMs)
        : defaultExpMs;

    const jti = crypto.randomUUID();
    const session: ServerAdminSession = {
      jti,
      uid: params.uid,
      email: params.email,
      displayName: params.displayName,
      role: params.role,
      permissions: params.permissions,
      issuedAtMs: nowMs,
      expiresAtMs,
      revoked: false,
    };

    this.sessions.set(jti, session);

    const payload: SignedSessionPayload = {
      jti,
      uid: params.uid,
      email: params.email,
      role: params.role,
      iat: Math.floor(nowMs / 1000),
      exp: Math.floor(expiresAtMs / 1000),
    };

    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = signPayload(encoded);
    return {
      token: `${SESSION_PREFIX}${encoded}.${sig}`,
      session,
    };
  }

  verifySessionToken(
    token: string,
    nowMs: number = Date.now()
  ):
    | { ok: true; session: ServerAdminSession }
    | { ok: false; code: 'NOT_SESSION_TOKEN' | 'SESSION_INVALID' | 'SESSION_EXPIRED' | 'SESSION_REVOKED' } {
    if (!token.startsWith(SESSION_PREFIX)) {
      return { ok: false, code: 'NOT_SESSION_TOKEN' };
    }

    const rest = token.slice(SESSION_PREFIX.length);
    const dotIdx = rest.indexOf('.');
    if (dotIdx <= 0 || dotIdx === rest.length - 1) {
      return { ok: false, code: 'SESSION_INVALID' };
    }

    const encoded = rest.slice(0, dotIdx);
    const providedSig = rest.slice(dotIdx + 1);
    const expectedSig = signPayload(encoded);

    const providedBuf = Buffer.from(providedSig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (
      providedBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(providedBuf, expectedBuf)
    ) {
      return { ok: false, code: 'SESSION_INVALID' };
    }

    let payload: SignedSessionPayload;
    try {
      payload = JSON.parse(
        Buffer.from(encoded, 'base64url').toString('utf8')
      ) as SignedSessionPayload;
    } catch {
      return { ok: false, code: 'SESSION_INVALID' };
    }

    if (!payload.jti || !payload.uid || !payload.email || typeof payload.exp !== 'number') {
      return { ok: false, code: 'SESSION_INVALID' };
    }

    const stored = this.sessions.get(payload.jti);
    if (!stored) {
      return { ok: false, code: 'SESSION_REVOKED' };
    }
    if (stored.revoked) {
      return { ok: false, code: 'SESSION_REVOKED' };
    }
    if (nowMs >= stored.expiresAtMs || nowMs >= payload.exp * 1000) {
      return { ok: false, code: 'SESSION_EXPIRED' };
    }
    if (stored.uid !== payload.uid || stored.email !== payload.email) {
      return { ok: false, code: 'SESSION_INVALID' };
    }

    return { ok: true, session: stored };
  }

  revokeSession(jti: string): void {
    const entry = this.sessions.get(jti);
    if (entry) {
      entry.revoked = true;
    }
  }

  revokeAllForUid(uid: string): void {
    for (const session of this.sessions.values()) {
      if (session.uid === uid) {
        session.revoked = true;
      }
    }
  }
}

export function isServerSessionToken(token: string): boolean {
  return token.startsWith(SESSION_PREFIX);
}
