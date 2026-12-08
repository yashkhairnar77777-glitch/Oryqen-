import type { NextFunction, Request, Response } from 'express';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import {
  ROLE_PERMISSIONS,
  type AdminPermission,
  type AdminRole,
} from '../src/types/admin.ts';
import { appendServerAuditLog, hashRequestOrigin } from './auditStore.ts';
import { loadServerSecurityConfig } from './config.ts';

export interface AuthenticatedAdminRequest extends Request {
  adminPrincipal?: {
    uid: string;
    email: string;
    displayName: string;
    role: AdminRole;
    permissions: AdminPermission[];
    expIso: string | null;
  };
}

let initializedProjectId: string | null = null;

function getFirebaseAdminAuth(): Auth | null {
  const cfg = loadServerSecurityConfig();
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

export async function requireAdmin(
  req: AuthenticatedAdminRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const cfg = loadServerSecurityConfig();
  const auth = getFirebaseAdminAuth();
  const originHash = hashRequestOrigin(req.ip);

  if (!auth || cfg.adminAllowlist.length === 0) {
    appendServerAuditLog({
      actorUid: 'unauthenticated',
      actorEmail: 'unknown',
      actorRole: 'unauthenticated',
      category: 'security',
      action: 'ADMIN_AUTH_UNCONFIGURED_BLOCK',
      targetType: 'route',
      targetId: req.originalUrl,
      summary: 'Denied admin API request because server-side Firebase verification or allowlist is not configured.',
      outcome: 'denied',
      metadata: { ipHash: originHash },
    });

    res.status(503).json({
      error: 'Admin verification is not configured on the server.',
      code: 'AUTH_BACKEND_NOT_CONFIGURED',
    });
    return;
  }

  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({
      error: 'Missing Firebase ID token in Authorization Bearer header.',
      code: 'MISSING_BEARER_TOKEN',
    });
    return;
  }

  const idToken = header.slice('Bearer '.length).trim();
  if (!idToken) {
    res.status(401).json({
      error: 'Empty bearer token.',
      code: 'INVALID_BEARER_TOKEN',
    });
    return;
  }

  try {
    // Check token signature, expiry, and revocation status against existing Firebase project
    const decoded = await auth.verifyIdToken(idToken, true);
    const email = (decoded.email ?? '').trim().toLowerCase();

    if (!email || decoded.email_verified !== true) {
      appendServerAuditLog({
        actorUid: decoded.uid,
        actorEmail: email || 'unverified',
        actorRole: 'unauthenticated',
        category: 'auth',
        action: 'LOGIN_DENIED_UNVERIFIED_EMAIL',
        targetType: 'admin_portal',
        targetId: 'auth_gate',
        summary: 'Blocked sign-in with missing or unverified email.',
        outcome: 'denied',
        metadata: { ipHash: originHash },
      });

      res.status(403).json({
        error: 'Verified Google email address is required.',
        code: 'EMAIL_NOT_VERIFIED',
      });
      return;
    }

    // Deny-by-default: ordinary students and non-allowlisted users are strictly rejected
    const isAllowlisted = cfg.adminAllowlist.includes(email);
    if (!isAllowlisted) {
      appendServerAuditLog({
        actorUid: decoded.uid,
        actorEmail: email,
        actorRole: 'unauthenticated',
        category: 'security',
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
      return;
    }

    const role = resolveAdminRole(email, decoded as Record<string, unknown>, cfg.adminRolesMap);
    const permissions = ROLE_PERMISSIONS[role];
    const expIso = typeof decoded.exp === 'number' ? new Date(decoded.exp * 1000).toISOString() : null;

    req.adminPrincipal = {
      uid: decoded.uid,
      email,
      displayName: typeof decoded.name === 'string' && decoded.name ? decoded.name : email,
      role,
      permissions,
      expIso,
    };

    next();
  } catch (err) {
    appendServerAuditLog({
      actorUid: 'unauthenticated',
      actorEmail: 'token_rejected',
      actorRole: 'unauthenticated',
      category: 'security',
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
  }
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

export async function revokeAdminSessionTokens(uid: string): Promise<void> {
  const auth = getFirebaseAdminAuth();
  if (!auth) return;
  await auth.revokeRefreshTokens(uid);
}
