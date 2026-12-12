import express, { type Express } from 'express';
import { performance } from 'node:perf_hooks';
import {
  buildServerApiHealthSnapshot,
  recordApiRequestMetric,
} from './apiMetricsStore.ts';
import { appendServerAuditLog, listServerAuditLogs } from './auditStore.ts';
import {
  createAuthGuards,
  createLegacyBypassGuard,
  rejectQueryTokens,
  requirePermission,
  type AuthDependencies,
  type AuthenticatedAdminRequest,
} from './auth.ts';
import { getPublicSecurityStatus, loadServerSecurityConfig } from './config.ts';
import { createRateLimiter } from './rateLimit.ts';

export interface CreateAppOptions {
  auth?: AuthDependencies;
  rateLimits?: {
    windowMs?: number;
    bootstrapMax?: number;
    verifyMax?: number;
    logoutMax?: number;
    statusMax?: number;
    adminMax?: number;
  };
}

export function createAdminApp(options: CreateAppOptions = {}): Express {
  const app = express();
  app.set('trust proxy', 1);

  const getConfig = options.auth?.getConfig ?? loadServerSecurityConfig;
  const guards = createAuthGuards(options.auth);

  const windowMs = options.rateLimits?.windowMs ?? 15 * 60 * 1000;
  const authBootstrapLimiter = createRateLimiter({
    bucketName: 'auth_bootstrap',
    windowMs,
    maxRequests: options.rateLimits?.bootstrapMax ?? 15,
  });
  const authVerifyLimiter = createRateLimiter({
    bucketName: 'auth_verify',
    windowMs,
    maxRequests: options.rateLimits?.verifyMax ?? 20,
  });
  const authLogoutLimiter = createRateLimiter({
    bucketName: 'auth_logout',
    windowMs,
    maxRequests: options.rateLimits?.logoutMax ?? 20,
  });
  const authStatusLimiter = createRateLimiter({
    bucketName: 'auth_status',
    windowMs,
    maxRequests: options.rateLimits?.statusMax ?? 60,
  });
  const adminApiLimiter = createRateLimiter({
    bucketName: 'admin_api',
    windowMs: 60 * 1000,
    maxRequests: options.rateLimits?.adminMax ?? 120,
  });

  const rejectAuthSpoofAndPassword = createLegacyBypassGuard({
    rejectAuthBodyFields: true,
  });
  const rejectAdminHeadersOnly = createLegacyBypassGuard({
    rejectAuthBodyFields: false,
  });

  // Security headers compatible with iframe preview (never X-Frame-Options: DENY)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.use(express.json({ limit: '1mb' }));

  // Real-time response latency, error rate, and request count telemetry for /api/* routes
  app.use('/api', (req, res, next) => {
    const start = performance.now();
    res.on('finish', () => {
      const durationMs = performance.now() - start;
      recordApiRequestMetric({
        method: req.method,
        path: req.originalUrl || req.url,
        statusCode: res.statusCode,
        latencyMs: durationMs,
      });
    });
    next();
  });

  // Public health check (no secrets, no PII, no student/admin data)
  app.get('/api/health', async (_req, res) => {
    const snapshot = await buildServerApiHealthSnapshot('');
    res.json({
      ok: true,
      service: 'oryqen-admin',
      timestamp: new Date().toISOString(),
      uptimeSeconds: snapshot.uptimeSeconds,
      requestCount: snapshot.summary.totalRequests,
      requestsPerMinute: snapshot.summary.requestsPerMinute,
      errorCount: snapshot.summary.errorCount,
      errorRatePercent: snapshot.summary.errorRatePercent,
      avgLatencyMs: snapshot.summary.avgLatencyMs,
      p95LatencyMs: snapshot.summary.p95LatencyMs,
    });
  });

  // Public readiness check (redacts internal allowlist counts)
  app.get(
    '/api/auth/status',
    authStatusLimiter,
    rejectQueryTokens,
    (_req, res) => {
      res.json(getPublicSecurityStatus(getConfig(), false));
    }
  );

  // Admin Bootstrap: requires cryptographically verified Firebase ID token + verified email + server allowlist
  app.post(
    '/api/auth/bootstrap',
    authBootstrapLimiter,
    rejectQueryTokens,
    rejectAuthSpoofAndPassword,
    guards.requireFirebaseBootstrap,
    (req: AuthenticatedAdminRequest, res) => {
      const principal = req.adminPrincipal!;
      const issued = guards.issueAdminSession(principal);

      appendServerAuditLog({
        actorUid: principal.uid,
        actorEmail: principal.email,
        actorRole: principal.role,
        category: 'auth',
        severity: 'info',
        action: 'ADMIN_BOOTSTRAP_VERIFIED',
        targetType: 'session',
        targetId: issued.session.jti,
        summary: `Issued server admin session for ${principal.email} (${principal.role}) via verified Firebase ID token.`,
        outcome: 'success',
        metadata: {
          expiresAt: new Date(issued.session.expiresAtMs).toISOString(),
        },
      });

      res.json({
        verified: true,
        uid: principal.uid,
        email: principal.email,
        displayName: principal.displayName,
        role: principal.role,
        permissions: principal.permissions,
        sessionToken: issued.token,
        expiresAt: new Date(issued.session.expiresAtMs).toISOString(),
      });
    }
  );

  // Verify Firebase ID token + server allowlist + issue/refresh server session
  app.post(
    '/api/auth/verify',
    authVerifyLimiter,
    rejectQueryTokens,
    rejectAuthSpoofAndPassword,
    guards.requireFirebaseBootstrap,
    (req: AuthenticatedAdminRequest, res) => {
      const principal = req.adminPrincipal!;
      const issued = guards.issueAdminSession(principal);

      appendServerAuditLog({
        actorUid: principal.uid,
        actorEmail: principal.email,
        actorRole: principal.role,
        category: 'auth',
        severity: 'info',
        action: 'ADMIN_LOGIN_VERIFIED',
        targetType: 'session',
        targetId: issued.session.jti,
        summary: `Verified admin session for ${principal.email} (${principal.role}).`,
        outcome: 'success',
        metadata: {
          expiresAt: new Date(issued.session.expiresAtMs).toISOString(),
        },
      });

      res.json({
        verified: true,
        uid: principal.uid,
        email: principal.email,
        displayName: principal.displayName,
        role: principal.role,
        permissions: principal.permissions,
        sessionToken: issued.token,
        expiresAt: new Date(issued.session.expiresAtMs).toISOString(),
      });
    }
  );

  app.post(
    '/api/auth/logout',
    authLogoutLimiter,
    rejectQueryTokens,
    rejectAdminHeadersOnly,
    guards.requireAdmin,
    async (req: AuthenticatedAdminRequest, res) => {
      const principal = req.adminPrincipal!;
      try {
        await guards.revokeSessionAndTokens(principal);
      } catch {
        // Proceed even if upstream Firebase refresh revocation fails transiently
      }

      appendServerAuditLog({
        actorUid: principal.uid,
        actorEmail: principal.email,
        actorRole: principal.role,
        category: 'auth',
        severity: 'info',
        action: 'ADMIN_LOGOUT',
        targetType: 'session',
        targetId: principal.sessionJti ?? principal.uid,
        summary: `Admin session ended and tokens revoked for ${principal.email}.`,
        outcome: 'success',
      });

      res.json({ ok: true });
    }
  );

  // Mandatory fail-closed security gate for EVERY /api/admin/* route
  app.use(
    '/api/admin',
    adminApiLimiter,
    rejectQueryTokens,
    rejectAdminHeadersOnly,
    guards.requireAdmin
  );

  // Current verified admin session metadata
  app.get(
    '/api/admin/session',
    requirePermission('view_dashboard'),
    (req: AuthenticatedAdminRequest, res) => {
      const principal = req.adminPrincipal!;
      res.json({
        verified: true,
        uid: principal.uid,
        email: principal.email,
        displayName: principal.displayName,
        role: principal.role,
        permissions: principal.permissions,
        authMethod: principal.authMethod,
        expiresAt: principal.expIso,
      });
    }
  );

  // Protected security configuration status (includes allowlist count)
  app.get(
    '/api/admin/config-status',
    requirePermission('manage_integrations'),
    (_req, res) => {
      res.json(getPublicSecurityStatus(getConfig(), true));
    }
  );

  // Protected audit log read endpoint
  app.get(
    '/api/admin/audit-logs',
    requirePermission('view_audit_logs'),
    (_req, res) => {
      res.json({
        source: 'server_memory_buffer',
        entries: listServerAuditLogs(),
      });
    }
  );

  // Protected real-time API health & latency telemetry endpoint
  app.get(
    '/api/admin/api-health',
    requirePermission('view_api_health'),
    async (req, res) => {
      const apiBaseUrl = `${req.protocol}://${req.get('host') || 'localhost'}/api`;
      const snapshot = await buildServerApiHealthSnapshot(apiBaseUrl);
      res.json(snapshot);
    }
  );

  // Protected read routes for overview, analytics, users, payments, subscriptions, coupons
  // Fail honestly with 501 until live ORYQEN STUDY AI backend bridge schema is configured
  app.get('/api/admin/overview', requirePermission('view_dashboard'), (_req, res) => {
    res.status(501).json({
      error: 'Live overview statistics endpoint awaits verified ORYQEN STUDY AI backend bridge configuration.',
      code: 'BACKEND_BRIDGE_NOT_CONFIGURED',
    });
  });

  app.get('/api/admin/analytics', requirePermission('view_dashboard'), (_req, res) => {
    res.status(501).json({
      error: 'Live analytics endpoint awaits verified ORYQEN STUDY AI backend bridge configuration.',
      code: 'BACKEND_BRIDGE_NOT_CONFIGURED',
    });
  });

  app.get('/api/admin/users', requirePermission('view_users'), (_req, res) => {
    res.status(501).json({
      error: 'Live student users endpoint awaits verified ORYQEN STUDY AI backend bridge configuration.',
      code: 'BACKEND_BRIDGE_NOT_CONFIGURED',
    });
  });

  app.get('/api/admin/payments', requirePermission('view_payments'), (_req, res) => {
    res.status(501).json({
      error: 'Live payment requests endpoint awaits verified ORYQEN STUDY AI backend bridge configuration.',
      code: 'BACKEND_BRIDGE_NOT_CONFIGURED',
    });
  });

  app.get(
    '/api/admin/subscriptions',
    requirePermission('view_subscriptions'),
    (_req, res) => {
      res.status(501).json({
        error: 'Live subscriptions endpoint awaits verified ORYQEN STUDY AI backend bridge configuration.',
        code: 'BACKEND_BRIDGE_NOT_CONFIGURED',
      });
    }
  );

  app.get('/api/admin/coupons', requirePermission('view_coupons'), (_req, res) => {
    res.status(501).json({
      error: 'Live coupons endpoint awaits verified ORYQEN STUDY AI backend bridge configuration.',
      code: 'BACKEND_BRIDGE_NOT_CONFIGURED',
    });
  });

  app.get('/api/admin/providers', requirePermission('view_providers'), (_req, res) => {
    res.status(501).json({
      error: 'Live AI provider telemetry endpoint awaits verified ORYQEN STUDY AI backend bridge configuration.',
      code: 'BACKEND_BRIDGE_NOT_CONFIGURED',
    });
  });

  // Protected mutation routes (always audit-logged; never invent student DB writes when bridge is unconfigured)
  app.post(
    '/api/admin/users/:uid/status',
    requirePermission('manage_users'),
    (req: AuthenticatedAdminRequest, res) => {
      const principal = req.adminPrincipal!;
      const uid = String(req.params.uid || '').trim();
      const { accountStatus, reason } = req.body ?? {};

      if (
        !uid ||
        !['active', 'suspended'].includes(accountStatus) ||
        typeof reason !== 'string' ||
        reason.trim().length < 5
      ) {
        res.status(400).json({
          error:
            'Valid uid, accountStatus (active|suspended), and reason (>= 5 chars) are required.',
        });
        return;
      }

      const cfg = getConfig();
      appendServerAuditLog({
        actorUid: principal.uid,
        actorEmail: principal.email,
        actorRole: principal.role,
        category: 'user',
        severity: accountStatus === 'suspended' ? 'warning' : 'info',
        action:
          accountStatus === 'suspended'
            ? 'USER_SUSPEND_REQUESTED'
            : 'USER_REINSTATE_REQUESTED',
        targetType: 'student_user',
        targetId: uid,
        summary: `Requested status=${accountStatus} for user ${uid}. Reason: ${reason.trim()}`,
        outcome: cfg.backendBaseUrl ? 'pending_backend' : 'denied',
      });

      if (!cfg.backendBaseUrl || !cfg.backendServiceToken) {
        res.status(501).json({
          error:
            'Existing ORYQEN STUDY AI backend bridge is not configured yet. No live student records were modified.',
          code: 'BACKEND_BRIDGE_NOT_CONFIGURED',
        });
        return;
      }

      res.status(501).json({
        error: 'Live backend endpoint mapping is awaiting verified schema confirmation.',
        code: 'ENDPOINT_MAPPING_PENDING_APPROVAL',
      });
    }
  );

  app.post(
    '/api/admin/payments/:id/decision',
    requirePermission('manage_payments'),
    (req: AuthenticatedAdminRequest, res) => {
      const principal = req.adminPrincipal!;
      const id = String(req.params.id || '').trim();
      const { decision, note } = req.body ?? {};

      if (
        !id ||
        !['approved', 'rejected'].includes(decision) ||
        typeof note !== 'string' ||
        note.trim().length < 5
      ) {
        res.status(400).json({
          error:
            'Valid payment id, decision (approved|rejected), and review note (>= 5 chars) are required.',
        });
        return;
      }

      appendServerAuditLog({
        actorUid: principal.uid,
        actorEmail: principal.email,
        actorRole: principal.role,
        category: 'payment',
        severity: decision === 'rejected' ? 'warning' : 'info',
        action:
          decision === 'approved'
            ? 'PAYMENT_APPROVAL_REQUESTED'
            : 'PAYMENT_REJECTION_REQUESTED',
        targetType: 'payment_request',
        targetId: id,
        summary: `Payment ${id} marked ${decision}. Note: ${note.trim()}`,
        outcome: 'pending_backend',
      });

      res.status(501).json({
        error:
          'Live payment verification webhook/endpoint is awaiting confirmation from the existing ORYQEN STUDY AI backend.',
        code: 'BACKEND_BRIDGE_NOT_CONFIGURED',
      });
    }
  );

  app.post(
    '/api/admin/subscriptions/:id/adjust',
    requirePermission('manage_subscriptions'),
    (req: AuthenticatedAdminRequest, res) => {
      const principal = req.adminPrincipal!;
      const id = String(req.params.id || '').trim();
      const { action, reason } = req.body ?? {};

      if (
        !id ||
        typeof action !== 'string' ||
        typeof reason !== 'string' ||
        reason.trim().length < 5
      ) {
        res.status(400).json({
          error:
            'Valid subscription id, adjustment action, and reason (>= 5 chars) are required.',
        });
        return;
      }

      appendServerAuditLog({
        actorUid: principal.uid,
        actorEmail: principal.email,
        actorRole: principal.role,
        category: 'subscription',
        severity: action === 'revoke' ? 'warning' : 'info',
        action: 'SUBSCRIPTION_ADJUSTMENT_REQUESTED',
        targetType: 'subscription',
        targetId: id,
        summary: `Adjustment "${action}" requested for ${id}. Reason: ${reason.trim()}`,
        outcome: 'pending_backend',
      });

      res.status(501).json({
        error:
          'Live subscription adjustment endpoint is awaiting confirmation from the existing ORYQEN STUDY AI backend.',
        code: 'BACKEND_BRIDGE_NOT_CONFIGURED',
      });
    }
  );

  app.post(
    '/api/admin/coupons',
    requirePermission('manage_coupons'),
    (req: AuthenticatedAdminRequest, res) => {
      const principal = req.adminPrincipal!;
      const { code } = req.body ?? {};
      if (
        typeof code !== 'string' ||
        !/^[A-Z0-9_-]{3,24}$/.test(code.trim().toUpperCase())
      ) {
        res.status(400).json({
          error: 'Coupon code must be 3-24 uppercase alphanumeric characters.',
        });
        return;
      }

      appendServerAuditLog({
        actorUid: principal.uid,
        actorEmail: principal.email,
        actorRole: principal.role,
        category: 'coupon',
        severity: 'info',
        action: 'COUPON_MUTATION_REQUESTED',
        targetType: 'coupon',
        targetId: code.trim().toUpperCase(),
        summary: `Coupon ${code.trim().toUpperCase()} save requested.`,
        outcome: 'pending_backend',
      });

      res.status(501).json({
        error:
          'Live coupon persistence endpoint is awaiting confirmation from the existing ORYQEN STUDY AI backend.',
        code: 'BACKEND_BRIDGE_NOT_CONFIGURED',
      });
    }
  );

  app.patch(
    '/api/admin/coupons/:id',
    requirePermission('manage_coupons'),
    (req: AuthenticatedAdminRequest, res) => {
      const principal = req.adminPrincipal!;
      const id = String(req.params.id || '').trim();
      if (!id) {
        res.status(400).json({ error: 'Valid coupon id is required.' });
        return;
      }

      appendServerAuditLog({
        actorUid: principal.uid,
        actorEmail: principal.email,
        actorRole: principal.role,
        category: 'coupon',
        severity: 'info',
        action: 'COUPON_UPDATE_REQUESTED',
        targetType: 'coupon',
        targetId: id,
        summary: `Coupon ${id} update requested.`,
        outcome: 'pending_backend',
      });

      res.status(501).json({
        error:
          'Live coupon update endpoint is awaiting confirmation from the existing ORYQEN STUDY AI backend.',
        code: 'BACKEND_BRIDGE_NOT_CONFIGURED',
      });
    }
  );

  // Catch-all for unknown /api routes so they never fall through to Vite HTML
  app.all('/api/{*splat}', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  return app;
}
