import type { NextFunction, Request, Response } from 'express';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import {
  ROLE_PERMISSIONS,
  type AdminPermission,
  type AdminRole,
} from '../src/types/admin.ts';
import { appendServerAuditLog, hashRequestOrigin } from './auditStore.ts';
import { loadServerSecurityConfig, type ServerSecurityConfig } from './config.ts';
import { AdminSessionStore, isServerSessionToken } from './sessionStore.ts';

export interface VerifiedFirebaseToken {
  uid: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  exp?: number;
  role?: string;
}

export interface AuthenticatedAdminRequest extends Request {
  adminPrincipal?: {
    uid: string;
    email: string;
    displayName: string;
    role: AdminRole;
    permissions: AdminPermission[];
    expIso: string | null;
    sessionJti?: string;
    authMethod: 'firebase_id_token' | 'server_session';
  };
}

export interface AuthDependencies {
  getConfig?: () => ServerSecurityConfig;
  verifyFirebaseIdToken?: (
    idToken: string,
    checkRevoked: boolean
  ) => Promise<VerifiedFirebaseToken>;
  revokeFirebaseTokens?: (uid: string) => Promise<void>;
  sessionStore?: AdminSessionStore;
  nowMs?: () => number;
}

const FORBIDDEN_QUERY_PARAMS = new Set([
  'token',
  'jwt',
  'idtoken',
  'id_token',
  'id-token',
  'accesstoken',
  'access_token',
  'access-token',
  'admintoken',
  'admin_token',
  'admin-token',
  'session',
  'sessiontoken',
  'session_token',
  'session-token',
  'auth',
  'authorization',
  'password',
  'adminpassword',
  'admin_password',
  'admin-password',
  'passcode',
  'secret',
  'apikey',
  'api_key',
  'api-key',
]);

const FORBIDDEN_IDENTITY_HEADERS = [
  'x-admin-email',
  'x-student-email',
  'x-admin-token',
  'x-user-email',
  'x-user-id',
  'x-user-role',
  'x-admin-role',
] as const;

const FORBIDDEN_PASSWORD_HEADERS = [
  'x-admin-password',
  'x-password',
  'x-passcode',
  'x-admin-passcode',
  'x-admin-secret',
] as const;

const FORBIDDEN_AUTH_BODY_FIELDS = [
  'adminEmail',
  'admin_email',
  'studentEmail',
  'student_email',
  'email',
  'password',
  'adminPassword',
  'admin_password',
  'passcode',
  'role',
  'permissions',
  'isAdmin',
  'token',
  'jwt',
  'idToken',
  'sessionToken',
] as const;

let initializedProjectId: string | null = null;
const defaultSessionStore = new AdminSessionStore();

function getDefaultFirebaseAdminAuth(cfg: ServerSecurityConfig): Auth | null {
  if (!cfg.firebaseProjectId || !cfg.firebaseClientEmail || !cfg.firebasePrivateKey) {
    return null;
  }

  const existingApps = getApps();
  if (existingApps.length === 0) {
    const app = initializeApp({
      credential: cert({
        projectId: cfg.firebaseProjectId,
        clientEmail: cfg.firebaseClientEmail,
        privateKey: cfg.firebasePrivateKey,
      }),
    });
    initializedProjectId = cfg.firebaseProjectId;
    return getAuth(app);
  } else if (initializedProjectId !== cfg.firebaseProjectId) {
    return null;
  }

  return getAuth(existingApps[0]);
}

function isSecurityConfigComplete(cfg: ServerSecurityConfig): boolean {
  return Boolean(
    cfg.firebaseProjectId &&
      cfg.firebaseClientEmail &&
      cfg.firebasePrivateKey &&
      cfg.adminAllowlist.length > 0
  );
}

function resolveAdminRole(
  email: string,
  claims: Record<string, unknown>,
  rolesMap: Record<string, AdminRole>
): AdminRole {
  const mapped = rolesMap[email];
  if (mapped) return mapped;

  const claimRole = typeof claims.role === 'string' ? claims.role : '';
  if (
    claimRole === 'super_admin' ||
    claimRole === 'operations_admin' ||
    claimRole === 'finance_admin' ||
    claimRole === 'support_viewer'
  ) {
    return claimRole;
  }

  return 'support_viewer';
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return null;
  }
  const token = header.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

export function rejectQueryTokens(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const queryKeys = Object.keys(req.query ?? {});
  const flaggedKey = queryKeys.find((k) =>
    FORBIDDEN_QUERY_PARAMS.has(k.toLowerCase())
  );

  if (flaggedKey) {
    appendServerAuditLog({
      actorUid: 'unauthenticated',
      actorEmail: 'query_token_blocked',
      actorRole: 'unauthenticated',
      category: 'security',
      severity: 'critical',
      action: 'QUERY_TOKEN_REJECTED',
      targetType: 'route',
      targetId: req.path,
      summary: `Rejected request carrying forbidden credential query parameter (${flaggedKey}).`,
      outcome: 'denied',
      metadata: { ipHash: hashRequestOrigin(req.ip), parameter: flaggedKey },
    });

    res.status(400).json({
      error: 'Authentication tokens and passwords must never be sent in URL query parameters.',
      code: 'QUERY_TOKEN_FORBIDDEN',
    });
    return;
  }

  next();
}

export function createLegacyBypassGuard(options: { rejectAuthBodyFields: boolean }) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const originHash = hashRequestOrigin(req.ip);

    for (const hdr of FORBIDDEN_PASSWORD_HEADERS) {
      if (req.headers[hdr] !== undefined) {
        appendServerAuditLog({
          actorUid: 'unauthenticated',
          actorEmail: 'password_header_blocked',
          actorRole: 'unauthenticated',
          category: 'security',
          severity: 'critical',
          action: 'PASSWORD_AUTH_DISABLED_BLOCK',
          targetType: 'route',
          targetId: req.path,
          summary: `Rejected legacy password header (${hdr}) on protected endpoint.`,
          outcome: 'denied',
          metadata: { ipHash: originHash, header: hdr },
        });

        res.status(401).json({
          error: 'Password-only and header password authentication are disabled. Use verified Firebase Authentication.',
          code: 'PASSWORD_AUTH_DISABLED',
        });
        return;
      }
    }

    for (const hdr of FORBIDDEN_IDENTITY_HEADERS) {
      if (req.headers[hdr] !== undefined) {
        appendServerAuditLog({
          actorUid: 'unauthenticated',
          actorEmail: 'spoofed_header_blocked',
          actorRole: 'unauthenticated',
          category: 'security',
          severity: 'critical',
          action: 'SPOOFED_IDENTITY_HEADER_BLOCKED',
          targetType: 'route',
          targetId: req.path,
          summary: `Rejected untrusted client identity header (${hdr}).`,
          outcome: 'denied',
          metadata: { ipHash: originHash, header: hdr },
        });

        res.status(403).json({
          error: 'Client-supplied identity headers are not trusted or permitted.',
          code: 'SPOOFED_IDENTITY_HEADER_REJECTED',
        });
        return;
      }
    }

    if (options.rejectAuthBodyFields && req.body && typeof req.body === 'object') {
      const bodyObj = req.body as Record<string, unknown>;
      for (const field of FORBIDDEN_AUTH_BODY_FIELDS) {
        if (bodyObj[field] !== undefined) {
          appendServerAuditLog({
            actorUid: 'unauthenticated',
            actorEmail: 'spoofed_body_blocked',
            actorRole: 'unauthenticated',
            category: 'security',
            severity: 'critical',
            action: 'UNTRUSTED_AUTH_PAYLOAD_BLOCKED',
            targetType: 'route',
            targetId: req.path,
            summary: `Rejected untrusted authentication payload field (${field}).`,
            outcome: 'denied',
            metadata: { ipHash: originHash, field },
          });

          res.status(403).json({
            error: 'Client-supplied email, role, or password fields are not accepted for admin authentication.',
            code: 'UNTRUSTED_AUTH_PAYLOAD_REJECTED',
          });
          return;
        }
      }
    }

    next();
  };
}

export function createAuthGuards(deps: AuthDependencies = {}) {
  const getConfig = deps.getConfig ?? loadServerSecurityConfig;
  const sessionStore = deps.sessionStore ?? defaultSessionStore;
  const nowMs = deps.nowMs ?? (() => Date.now());

  const verifyFirebase = async (
    cfg: ServerSecurityConfig,
    idToken: string
  ): Promise<VerifiedFirebaseToken> => {
    if (deps.verifyFirebaseIdToken) {
      return deps.verifyFirebaseIdToken(idToken, true);
    }
    const auth = getDefaultFirebaseAdminAuth(cfg);
    if (!auth) {
      throw new Error('FIREBASE_ADMIN_UNAVAILABLE');
    }
    const decoded = await auth.verifyIdToken(idToken, true);
    return decoded as VerifiedFirebaseToken;
  };

  const revokeFirebase = async (
    cfg: ServerSecurityConfig,
    uid: string
  ): Promise<void> => {
    if (deps.revokeFirebaseTokens) {
      await deps.revokeFirebaseTokens(uid);
      return;
    }
    const auth = getDefaultFirebaseAdminAuth(cfg);
    if (auth) {
      await auth.revokeRefreshTokens(uid);
    }
  };

  const verifyFirebasePrincipal = async (
    req: AuthenticatedAdminRequest,
    res: Response,
    idToken: string
  ): Promise<{
    uid: string;
    email: string;
    displayName: string;
    role: AdminRole;
    permissions: AdminPermission[];
    expMs: number | null;
    expIso: string | null;
  } | null> => {
    const cfg = getConfig();
    const originHash = hashRequestOrigin(req.ip);

    try {
      const decoded = await verifyFirebase(cfg, idToken);
      const email = (decoded.email ?? '').trim().toLowerCase();

      if (!email || decoded.email_verified !== true) {
        appendServerAuditLog({
          actorUid: decoded.uid || 'unknown',
          actorEmail: email || 'unverified',
          actorRole: 'unauthenticated',
          category: 'auth',
          severity: 'warning',
          action: 'LOGIN_DENIED_UNVERIFIED_EMAIL',
          targetType: 'admin_portal',
          targetId: 'auth_gate',
          summary: 'Blocked sign-in with missing or unverified Firebase email.',
          outcome: 'denied',
          metadata: { ipHash: originHash },
        });

        res.status(403).json({
          error: 'Verified Google email address is required.',
          code: 'EMAIL_NOT_VERIFIED',
        });
        return null;
      }

      if (!cfg.adminAllowlist.includes(email)) {
        appendServerAuditLog({
          actorUid: decoded.uid,
          actorEmail: email,
          actorRole: 'unauthenticated',
          category: 'security',
          severity: 'critical',
          action: 'UNAUTHORIZED_ADMIN_ACCESS_DENIED',
          targetType: 'admin_portal',
          targetId: req.originalUrl,
          summary: `Blocked non-allowlisted Firebase account (${email}) from accessing ORYQEN ADMIN.`,
          outcome: 'denied',
          metadata: { ipHash: originHash },
        });

        res.status(403).json({
          error: 'Access denied. Your account is not authorized for ORYQEN ADMIN.',
          code: 'NOT_IN_ADMIN_ALLOWLIST',
        });
        return null;
      }

      const role = resolveAdminRole(
        email,
        decoded as unknown as Record<string, unknown>,
        cfg.adminRolesMap
      );
      const permissions = ROLE_PERMISSIONS[role];
      const expMs = typeof decoded.exp === 'number' ? decoded.exp * 1000 : null;
      const expIso = expMs !== null ? new Date(expMs).toISOString() : null;

      return {
        uid: decoded.uid,
        email,
        displayName:
          typeof decoded.name === 'string' && decoded.name ? decoded.name : email,
        role,
        permissions,
        expMs,
        expIso,
      };
    } catch (err) {
      appendServerAuditLog({
        actorUid: 'unauthenticated',
        actorEmail: 'token_rejected',
        actorRole: 'unauthenticated',
        category: 'security',
        severity: 'warning',
        action: 'TOKEN_VERIFICATION_FAILED',
        targetType: 'admin_portal',
        targetId: req.originalUrl,
        summary: 'Rejected expired, revoked, or invalid Firebase ID token.',
        outcome: 'denied',
        metadata: {
          ipHash: originHash,
          reason: err instanceof Error ? err.message : 'verification_error',
        },
      });

      res.status(401).json({
        error: 'Firebase session token is invalid or expired. Please sign in again.',
        code: 'TOKEN_INVALID_OR_EXPIRED',
      });
      return null;
    }
  };

  /**
   * Used strictly on /api/auth/bootstrap and /api/auth/verify.
   * Requires a cryptographically verified Firebase ID token (never a server session token).
   */
  const requireFirebaseBootstrap = async (
    req: AuthenticatedAdminRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    const cfg = getConfig();
    const originHash = hashRequestOrigin(req.ip);

    if (!isSecurityConfigComplete(cfg)) {
      appendServerAuditLog({
        actorUid: 'unauthenticated',
        actorEmail: 'unknown',
        actorRole: 'unauthenticated',
        category: 'security',
        severity: 'critical',
        action: 'ADMIN_AUTH_UNCONFIGURED_BLOCK',
        targetType: 'route',
        targetId: req.originalUrl,
        summary:
          'Fail-closed: rejected admin bootstrap because Firebase verification or allowlist is not configured.',
        outcome: 'denied',
        metadata: { ipHash: originHash },
      });

      res.status(503).json({
        error: 'Admin verification is not configured on the server.',
        code: 'AUTH_BACKEND_NOT_CONFIGURED',
      });
      return;
    }

    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({
        error: 'Missing Firebase ID token in Authorization Bearer header.',
        code: 'MISSING_BEARER_TOKEN',
      });
      return;
    }

    if (isServerSessionToken(token)) {
      res.status(401).json({
        error: 'Admin bootstrap requires a fresh Firebase ID token.',
        code: 'FIREBASE_ID_TOKEN_REQUIRED',
      });
      return;
    }

    const verified = await verifyFirebasePrincipal(req, res, token);
    if (!verified) return;

    req.adminPrincipal = {
      uid: verified.uid,
      email: verified.email,
      displayName: verified.displayName,
      role: verified.role,
      permissions: verified.permissions,
      expIso: verified.expIso,
      authMethod: 'firebase_id_token',
    };

    next();
  };

  /**
   * Used on all /api/admin/* endpoints and /api/auth/logout.
   * Fails closed if Firebase/allowlist config is missing.
   * Accepts a verified server-issued session token OR a verified Firebase ID token.
   */
  const requireAdmin = async (
    req: AuthenticatedAdminRequest,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    const cfg = getConfig();
    const originHash = hashRequestOrigin(req.ip);

    if (!isSecurityConfigComplete(cfg)) {
      appendServerAuditLog({
        actorUid: 'unauthenticated',
        actorEmail: 'unknown',
        actorRole: 'unauthenticated',
        category: 'security',
        severity: 'critical',
        action: 'ADMIN_AUTH_UNCONFIGURED_BLOCK',
        targetType: 'route',
        targetId: req.originalUrl,
        summary:
          'Fail-closed: denied admin API request because Firebase verification or allowlist is not configured.',
        outcome: 'denied',
        metadata: { ipHash: originHash },
      });

      res.status(503).json({
        error: 'Admin verification is not configured on the server.',
        code: 'AUTH_BACKEND_NOT_CONFIGURED',
      });
      return;
    }

    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({
        error: 'Missing authentication token in Authorization Bearer header.',
        code: 'MISSING_BEARER_TOKEN',
      });
      return;
    }

    if (isServerSessionToken(token)) {
      const check = sessionStore.verifySessionToken(token, nowMs());
      if (!check.ok) {
        appendServerAuditLog({
          actorUid: 'unauthenticated',
          actorEmail: 'session_rejected',
          actorRole: 'unauthenticated',
          category: 'security',
          severity: 'warning',
          action: 'SESSION_VERIFICATION_FAILED',
          targetType: 'admin_portal',
          targetId: req.originalUrl,
          summary: `Rejected invalid, expired, or revoked admin session (${check.code}).`,
          outcome: 'denied',
          metadata: { ipHash: originHash, code: check.code },
        });

        res.status(401).json({
          error: 'Admin session is invalid, expired, or revoked. Please sign in again.',
          code: check.code,
        });
        return;
      }

      // Re-verify allowlist membership on every request in case admin access was revoked
      if (!cfg.adminAllowlist.includes(check.session.email)) {
        sessionStore.revokeSession(check.session.jti);
        appendServerAuditLog({
          actorUid: check.session.uid,
          actorEmail: check.session.email,
          actorRole: 'unauthenticated',
          category: 'security',
          severity: 'critical',
          action: 'ALLOWLIST_REVOCATION_BLOCK',
          targetType: 'admin_portal',
          targetId: req.originalUrl,
          summary: `Revoked active session for ${check.session.email} after removal from allowlist.`,
          outcome: 'denied',
          metadata: { ipHash: originHash },
        });

        res.status(403).json({
          error: 'Access denied. Your account is no longer in the admin allowlist.',
          code: 'NOT_IN_ADMIN_ALLOWLIST',
        });
        return;
      }

      const role = resolveAdminRole(
        check.session.email,
        { role: check.session.role },
        cfg.adminRolesMap
      );
      req.adminPrincipal = {
        uid: check.session.uid,
        email: check.session.email,
        displayName: check.session.displayName,
        role,
        permissions: ROLE_PERMISSIONS[role],
        expIso: new Date(check.session.expiresAtMs).toISOString(),
        sessionJti: check.session.jti,
        authMethod: 'server_session',
      };
      next();
      return;
    }

    const verified = await verifyFirebasePrincipal(req, res, token);
    if (!verified) return;

    req.adminPrincipal = {
      uid: verified.uid,
      email: verified.email,
      displayName: verified.displayName,
      role: verified.role,
      permissions: verified.permissions,
      expIso: verified.expIso,
      authMethod: 'firebase_id_token',
    };
    next();
  };

  const issueAdminSession = (
    principal: NonNullable<AuthenticatedAdminRequest['adminPrincipal']>
  ) => {
    const firebaseExpMs = principal.expIso
      ? new Date(principal.expIso).getTime()
      : null;
    return sessionStore.issueSession({
      uid: principal.uid,
      email: principal.email,
      displayName: principal.displayName,
      role: principal.role,
      permissions: principal.permissions,
      firebaseExpMs,
      nowMs: nowMs(),
    });
  };

  const revokeSessionAndTokens = async (
    principal: NonNullable<AuthenticatedAdminRequest['adminPrincipal']>
  ) => {
    if (principal.sessionJti) {
      sessionStore.revokeSession(principal.sessionJti);
    }
    sessionStore.revokeAllForUid(principal.uid);
    const cfg = getConfig();
    await revokeFirebase(cfg, principal.uid);
  };

  return {
    requireFirebaseBootstrap,
    requireAdmin,
    issueAdminSession,
    revokeSessionAndTokens,
    sessionStore,
  };
}

export function requirePermission(permission: AdminPermission) {
  return (req: AuthenticatedAdminRequest, res: Response, next: NextFunction): void => {
    const principal = req.adminPrincipal;
    if (!principal) {
      res.status(401).json({ error: 'Unauthenticated.', code: 'UNAUTHENTICATED' });
      return;
    }
    if (!principal.permissions.includes(permission)) {
      appendServerAuditLog({
        actorUid: principal.uid,
        actorEmail: principal.email,
        actorRole: principal.role,
        category: 'security',
        severity: 'warning',
        action: 'PERMISSION_DENIED',
        targetType: 'permission',
        targetId: permission,
        summary: `Role ${principal.role} attempted action requiring ${permission}.`,
        outcome: 'denied',
      });
      res.status(403).json({
        error: `Insufficient permissions. Required: ${permission}`,
        code: 'INSUFFICIENT_ROLE_PERMISSION',
      });
      return;
    }
    next();
  };
}
