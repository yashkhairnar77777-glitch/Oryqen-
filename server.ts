import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { appendServerAuditLog, listServerAuditLogs } from './server/auditStore.ts';
import {
  requireAdmin,
  requirePermission,
  revokeAdminSessionTokens,
  type AuthenticatedAdminRequest,
} from './server/auth.ts';
import { getPublicSecurityStatus, loadServerSecurityConfig } from './server/config.ts';

const PORT = Number(process.env.PORT) || 3000;

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);

  // Security headers compatible with iframe preview (never X-Frame-Options: DENY)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  app.use(express.json({ limit: '1mb' }));

  // Public health check & non-sensitive configuration readiness status
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'oryqen-admin', timestamp: new Date().toISOString() });
  });

  app.get('/api/auth/status', (_req, res) => {
    res.json(getPublicSecurityStatus());
  });

  // Verify Firebase ID token + server allowlist + resolve role/permissions
  app.post('/api/auth/verify', requireAdmin, (req: AuthenticatedAdminRequest, res) => {
    const principal = req.adminPrincipal!;
    appendServerAuditLog({
      actorUid: principal.uid,
      actorEmail: principal.email,
      actorRole: principal.role,
      category: 'auth',
      action: 'ADMIN_LOGIN_VERIFIED',
      targetType: 'session',
      targetId: principal.uid,
      summary: `Verified admin session for ${principal.email} (${principal.role}).`,
      outcome: 'success',
      metadata: { expiresAt: principal.expIso },
    });

    res.json({
      verified: true,
      uid: principal.uid,
      email: principal.email,
      displayName: principal.displayName,
      role: principal.role,
      permissions: principal.permissions,
      expiresAt: principal.expIso,
    });
  });

  app.post('/api/auth/logout', requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const principal = req.adminPrincipal!;
    try {
      await revokeAdminSessionTokens(principal.uid);
    } catch {
      // Proceed even if token revocation fails transiently
    }
    appendServerAuditLog({
      actorUid: principal.uid,
      actorEmail: principal.email,
      actorRole: principal.role,
      category: 'auth',
      action: 'ADMIN_LOGOUT',
      targetType: 'session',
      targetId: principal.uid,
      summary: `Admin session ended and refresh tokens revoked for ${principal.email}.`,
      outcome: 'success',
    });
    res.json({ ok: true });
  });

  // Protected audit log read endpoint
  app.get(
    '/api/admin/audit-logs',
    requireAdmin,
    requirePermission('view_audit_logs'),
    (_req, res) => {
      res.json({
        source: 'server_memory_buffer',
        entries: listServerAuditLogs(),
      });
    }
  );

  // Protected gateway stubs: never invent student DB writes when bridge is unconfigured
  app.post(
    '/api/admin/users/:uid/status',
    requireAdmin,
    requirePermission('manage_users'),
    (req: AuthenticatedAdminRequest, res) => {
      const principal = req.adminPrincipal!;
      const uid = String(req.params.uid || '').trim();
      const { accountStatus, reason } = req.body ?? {};

      if (!uid || !['active', 'suspended'].includes(accountStatus) || typeof reason !== 'string' || reason.trim().length < 5) {
        res.status(400).json({ error: 'Valid uid, accountStatus (active|suspended), and reason (>= 5 chars) are required.' });
        return;
      }

      const cfg = loadServerSecurityConfig();
      appendServerAuditLog({
        actorUid: principal.uid,
        actorEmail: principal.email,
        actorRole: principal.role,
        category: 'user',
        action: accountStatus === 'suspended' ? 'USER_SUSPEND_REQUESTED' : 'USER_REINSTATE_REQUESTED',
        targetType: 'student_user',
        targetId: uid,
        summary: `Requested status=${accountStatus} for user ${uid}. Reason: ${reason.trim()}`,
        outcome: cfg.backendBaseUrl ? 'pending_backend' : 'denied',
      });

      if (!cfg.backendBaseUrl || !cfg.backendServiceToken) {
        res.status(501).json({
          error: 'Existing ORYQEN STUDY AI backend bridge is not configured yet. No live student records were modified.',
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
    requireAdmin,
    requirePermission('manage_payments'),
    (req: AuthenticatedAdminRequest, res) => {
      const principal = req.adminPrincipal!;
      const id = String(req.params.id || '').trim();
      const { decision, note } = req.body ?? {};

      if (!id || !['approved', 'rejected'].includes(decision) || typeof note !== 'string' || note.trim().length < 5) {
        res.status(400).json({ error: 'Valid payment id, decision (approved|rejected), and review note (>= 5 chars) are required.' });
        return;
      }

      appendServerAuditLog({
        actorUid: principal.uid,
        actorEmail: principal.email,
        actorRole: principal.role,
        category: 'payment',
        action: decision === 'approved' ? 'PAYMENT_APPROVAL_REQUESTED' : 'PAYMENT_REJECTION_REQUESTED',
        targetType: 'payment_request',
        targetId: id,
        summary: `Payment ${id} marked ${decision}. Note: ${note.trim()}`,
        outcome: 'pending_backend',
      });

      res.status(501).json({
        error: 'Live payment verification webhook/endpoint is awaiting confirmation from the existing ORYQEN STUDY AI backend.',
        code: 'BACKEND_BRIDGE_NOT_CONFIGURED',
      });
    }
  );

  app.post(
    '/api/admin/subscriptions/:id/adjust',
    requireAdmin,
    requirePermission('manage_subscriptions'),
    (req: AuthenticatedAdminRequest, res) => {
      const principal = req.adminPrincipal!;
      const id = String(req.params.id || '').trim();
      const { action, reason } = req.body ?? {};

      if (!id || typeof action !== 'string' || typeof reason !== 'string' || reason.trim().length < 5) {
        res.status(400).json({ error: 'Valid subscription id, adjustment action, and reason (>= 5 chars) are required.' });
        return;
      }

      appendServerAuditLog({
        actorUid: principal.uid,
        actorEmail: principal.email,
        actorRole: principal.role,
        category: 'subscription',
        action: 'SUBSCRIPTION_ADJUSTMENT_REQUESTED',
        targetType: 'subscription',
        targetId: id,
        summary: `Adjustment "${action}" requested for ${id}. Reason: ${reason.trim()}`,
        outcome: 'pending_backend',
      });

      res.status(501).json({
        error: 'Live subscription adjustment endpoint is awaiting confirmation from the existing ORYQEN STUDY AI backend.',
        code: 'BACKEND_BRIDGE_NOT_CONFIGURED',
      });
    }
  );

  app.post(
    '/api/admin/coupons',
    requireAdmin,
    requirePermission('manage_coupons'),
    (req: AuthenticatedAdminRequest, res) => {
      const principal = req.adminPrincipal!;
      const { code } = req.body ?? {};
      if (typeof code !== 'string' || !/^[A-Z0-9_-]{3,24}$/.test(code.trim().toUpperCase())) {
        res.status(400).json({ error: 'Coupon code must be 3-24 uppercase alphanumeric characters.' });
        return;
      }

      appendServerAuditLog({
        actorUid: principal.uid,
        actorEmail: principal.email,
        actorRole: principal.role,
        category: 'coupon',
        action: 'COUPON_MUTATION_REQUESTED',
        targetType: 'coupon',
        targetId: code.trim().toUpperCase(),
        summary: `Coupon ${code.trim().toUpperCase()} save requested.`,
        outcome: 'pending_backend',
      });

      res.status(501).json({
        error: 'Live coupon persistence endpoint is awaiting confirmation from the existing ORYQEN STUDY AI backend.',
        code: 'BACKEND_BRIDGE_NOT_CONFIGURED',
      });
    }
  );

  // Catch-all for unknown /api routes so they never fall through to Vite HTML
  app.all('/api/{*splat}', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('/{*splat}', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ORYQEN ADMIN server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ORYQEN ADMIN server:', err);
  process.exit(1);
});
