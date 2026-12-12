import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createAdminApp, type CreateAppOptions } from '../server/app.ts';
import type { VerifiedFirebaseToken } from '../server/auth.ts';
import type { ServerSecurityConfig } from '../server/config.ts';
import { AdminSessionStore } from '../server/sessionStore.ts';

function createBaseConfig(
  overrides: Partial<ServerSecurityConfig> = {}
): ServerSecurityConfig {
  return {
    firebaseProjectId: 'oryqen-study-ai-test',
    firebaseClientEmail: 'firebase-adminsdk@oryqen-study-ai-test.iam.gserviceaccount.com',
    firebasePrivateKey: '-----BEGIN PRIVATE KEY-----\nTEST_KEY\n-----END PRIVATE KEY-----',
    adminAllowlist: ['owner@oryqen.ai', 'finance@oryqen.ai', 'viewer@oryqen.ai'],
    adminRolesMap: {
      'owner@oryqen.ai': 'super_admin',
      'finance@oryqen.ai': 'finance_admin',
      'viewer@oryqen.ai': 'support_viewer',
    },
    backendBaseUrl: '',
    backendServiceToken: '',
    firebaseClientConfigured: true,
    ...overrides,
  };
}

interface TestHarness {
  baseUrl: string;
  close: () => Promise<void>;
  setConfig: (next: ServerSecurityConfig) => void;
  setNowMs: (ms: number) => void;
  advanceTime: (deltaMs: number) => void;
  revokedUids: string[];
}

async function startTestServer(options?: {
  config?: ServerSecurityConfig;
  tokens?: Record<string, VerifiedFirebaseToken>;
  rateLimits?: CreateAppOptions['rateLimits'];
}): Promise<TestHarness> {
  let activeConfig = options?.config ?? createBaseConfig();
  let currentNowMs = 1_800_000_000_000;
  const revokedUids: string[] = [];
  const tokenMap: Record<string, VerifiedFirebaseToken> = options?.tokens ?? {
    'valid-super-admin-token': {
      uid: 'uid-super-1',
      email: 'owner@oryqen.ai',
      email_verified: true,
      name: 'Oryqen Owner',
      exp: Math.floor((currentNowMs + 3600_000) / 1000),
    },
    'valid-finance-admin-token': {
      uid: 'uid-finance-1',
      email: 'finance@oryqen.ai',
      email_verified: true,
      name: 'Finance Admin',
      exp: Math.floor((currentNowMs + 3600_000) / 1000),
    },
    'valid-viewer-token': {
      uid: 'uid-viewer-1',
      email: 'viewer@oryqen.ai',
      email_verified: true,
      name: 'Support Viewer',
      exp: Math.floor((currentNowMs + 3600_000) / 1000),
    },
    'valid-student-token': {
      uid: 'uid-student-99',
      email: 'student@gmail.com',
      email_verified: true,
      name: 'Regular Student',
      exp: Math.floor((currentNowMs + 3600_000) / 1000),
    },
    'unverified-allowlisted-token': {
      uid: 'uid-unverified-1',
      email: 'owner@oryqen.ai',
      email_verified: false,
      name: 'Unverified Email',
      exp: Math.floor((currentNowMs + 3600_000) / 1000),
    },
  };

  const sessionStore = new AdminSessionStore();
  const app = createAdminApp({
    auth: {
      getConfig: () => activeConfig,
      sessionStore,
      nowMs: () => currentNowMs,
      verifyFirebaseIdToken: async (idToken: string) => {
        if (idToken === 'expired-firebase-token') {
          throw new Error('auth/id-token-expired');
        }
        if (idToken === 'revoked-firebase-token') {
          throw new Error('auth/id-token-revoked');
        }
        const matched = tokenMap[idToken];
        if (!matched) {
          throw new Error('auth/argument-error: invalid signature');
        }
        return matched;
      },
      revokeFirebaseTokens: async (uid: string) => {
        revokedUids.push(uid);
      },
    },
    rateLimits: options?.rateLimits,
  });

  const server: Server = await new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });

  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    baseUrl,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
    setConfig: (next) => {
      activeConfig = next;
    },
    setNowMs: (ms) => {
      currentNowMs = ms;
    },
    advanceTime: (deltaMs) => {
      currentNowMs += deltaMs;
    },
    revokedUids,
  };
}

test('fail closed (503) when Firebase verification or allowlist config is missing', async () => {
  const harness = await startTestServer({
    config: createBaseConfig({
      firebasePrivateKey: '',
      adminAllowlist: [],
    }),
  });

  try {
    const statusRes = await fetch(`${harness.baseUrl}/api/auth/status`);
    assert.equal(statusRes.status, 200);
    const statusJson = (await statusRes.json()) as {
      secureModeReady: boolean;
      allowlistEntryCount: number;
    };
    assert.equal(statusJson.secureModeReady, false);
    assert.equal(statusJson.allowlistEntryCount, 0);

    const bootstrapRes = await fetch(`${harness.baseUrl}/api/auth/bootstrap`, {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-super-admin-token' },
    });
    assert.equal(bootstrapRes.status, 503);
    const bootstrapBody = (await bootstrapRes.json()) as { code: string };
    assert.equal(bootstrapBody.code, 'AUTH_BACKEND_NOT_CONFIGURED');

    const paymentsRes = await fetch(`${harness.baseUrl}/api/admin/payments`, {
      headers: { Authorization: 'Bearer valid-super-admin-token' },
    });
    assert.equal(paymentsRes.status, 503);

    const logsRes = await fetch(`${harness.baseUrl}/api/admin/audit-logs`, {
      headers: { Authorization: 'Bearer valid-super-admin-token' },
    });
    assert.equal(logsRes.status, 503);
  } finally {
    await harness.close();
  }
});

test('unauthorized access without token or with forged bearer token is denied across all admin routes', async () => {
  const harness = await startTestServer();
  try {
    const protectedRoutes: Array<{ method: string; path: string; body?: unknown }> = [
      { method: 'POST', path: '/api/auth/bootstrap' },
      { method: 'POST', path: '/api/auth/verify' },
      { method: 'POST', path: '/api/auth/logout' },
      { method: 'GET', path: '/api/admin/session' },
      { method: 'GET', path: '/api/admin/config-status' },
      { method: 'GET', path: '/api/admin/overview' },
      { method: 'GET', path: '/api/admin/analytics' },
      { method: 'GET', path: '/api/admin/users' },
      { method: 'POST', path: '/api/admin/users/u1/status', body: { accountStatus: 'suspended', reason: 'abuse' } },
      { method: 'GET', path: '/api/admin/payments' },
      { method: 'POST', path: '/api/admin/payments/p1/decision', body: { decision: 'approved', note: 'verified' } },
      { method: 'GET', path: '/api/admin/subscriptions' },
      { method: 'POST', path: '/api/admin/subscriptions/s1/adjust', body: { action: 'extend', reason: 'support' } },
      { method: 'GET', path: '/api/admin/coupons' },
      { method: 'POST', path: '/api/admin/coupons', body: { code: 'TEST20' } },
      { method: 'PATCH', path: '/api/admin/coupons/c1', body: { active: false } },
      { method: 'GET', path: '/api/admin/providers' },
      { method: 'GET', path: '/api/admin/api-health' },
      { method: 'GET', path: '/api/admin/audit-logs' },
    ];

    for (const route of protectedRoutes) {
      const noAuthRes = await fetch(`${harness.baseUrl}${route.path}`, {
        method: route.method,
        headers: route.body ? { 'Content-Type': 'application/json' } : undefined,
        body: route.body ? JSON.stringify(route.body) : undefined,
      });
      assert.equal(
        noAuthRes.status,
        401,
        `Expected 401 without token for ${route.method} ${route.path}`
      );

      const forgedRes = await fetch(`${harness.baseUrl}${route.path}`, {
        method: route.method,
        headers: {
          Authorization: 'Bearer forged-arbitrary-string',
          ...(route.body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: route.body ? JSON.stringify(route.body) : undefined,
      });
      assert.equal(
        forgedRes.status,
        401,
        `Expected 401 for forged token on ${route.method} ${route.path}`
      );
    }
  } finally {
    await harness.close();
  }
});

test('non-admin student accounts and unverified-email accounts are denied', async () => {
  const harness = await startTestServer();
  try {
    const studentBootstrap = await fetch(`${harness.baseUrl}/api/auth/bootstrap`, {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-student-token' },
    });
    assert.equal(studentBootstrap.status, 403);
    const studentBootstrapBody = (await studentBootstrap.json()) as { code: string };
    assert.equal(studentBootstrapBody.code, 'NOT_IN_ADMIN_ALLOWLIST');

    const studentAdminRoute = await fetch(`${harness.baseUrl}/api/admin/payments`, {
      headers: { Authorization: 'Bearer valid-student-token' },
    });
    assert.equal(studentAdminRoute.status, 403);

    const studentLogsRoute = await fetch(`${harness.baseUrl}/api/admin/audit-logs`, {
      headers: { Authorization: 'Bearer valid-student-token' },
    });
    assert.equal(studentLogsRoute.status, 403);

    const unverifiedRes = await fetch(`${harness.baseUrl}/api/auth/bootstrap`, {
      method: 'POST',
      headers: { Authorization: 'Bearer unverified-allowlisted-token' },
    });
    assert.equal(unverifiedRes.status, 403);
    const unverifiedBody = (await unverifiedRes.json()) as { code: string };
    assert.equal(unverifiedBody.code, 'EMAIL_NOT_VERIFIED');
  } finally {
    await harness.close();
  }
});

test('spoofed adminEmail/x-admin-email/x-student-email and password-only auth are rejected', async () => {
  const harness = await startTestServer();
  try {
    const spoofedAdminEmailHeader = await fetch(`${harness.baseUrl}/api/admin/payments`, {
      headers: { 'x-admin-email': 'owner@oryqen.ai' },
    });
    assert.equal(spoofedAdminEmailHeader.status, 403);
    assert.equal(
      ((await spoofedAdminEmailHeader.json()) as { code: string }).code,
      'SPOOFED_IDENTITY_HEADER_REJECTED'
    );

    const spoofedStudentEmailWithAdminToken = await fetch(
      `${harness.baseUrl}/api/admin/users`,
      {
        headers: {
          Authorization: 'Bearer valid-super-admin-token',
          'x-student-email': 'student@gmail.com',
        },
      }
    );
    assert.equal(spoofedStudentEmailWithAdminToken.status, 403);

    const spoofedRoleHeader = await fetch(`${harness.baseUrl}/api/admin/overview`, {
      headers: {
        Authorization: 'Bearer valid-viewer-token',
        'x-admin-role': 'super_admin',
      },
    });
    assert.equal(spoofedRoleHeader.status, 403);

    const passwordHeaderRes = await fetch(`${harness.baseUrl}/api/admin/coupons`, {
      headers: { 'x-admin-password': 'some-legacy-password' },
    });
    assert.equal(passwordHeaderRes.status, 401);
    assert.equal(
      ((await passwordHeaderRes.json()) as { code: string }).code,
      'PASSWORD_AUTH_DISABLED'
    );

    const spoofedBodyRes = await fetch(`${harness.baseUrl}/api/auth/bootstrap`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer valid-super-admin-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ adminEmail: 'owner@oryqen.ai', role: 'super_admin' }),
    });
    assert.equal(spoofedBodyRes.status, 403);
    assert.equal(
      ((await spoofedBodyRes.json()) as { code: string }).code,
      'UNTRUSTED_AUTH_PAYLOAD_REJECTED'
    );
  } finally {
    await harness.close();
  }
});

test('admin tokens or passwords in URL query parameters are rejected (400)', async () => {
  const harness = await startTestServer();
  try {
    const queryAttempts = [
      '/api/auth/bootstrap?token=valid-super-admin-token',
      '/api/auth/verify?idToken=valid-super-admin-token',
      '/api/auth/verify?id-token=valid-super-admin-token',
      '/api/admin/payments?adminToken=secret',
      '/api/admin/audit-logs?password=1234',
      '/api/admin/session?access_token=abc',
    ];

    for (const path of queryAttempts) {
      const res = await fetch(`${harness.baseUrl}${path}`, {
        method: path.startsWith('/api/auth/') ? 'POST' : 'GET',
        headers: { Authorization: 'Bearer valid-super-admin-token' },
      });
      assert.equal(res.status, 400, `Expected 400 for query token on ${path}`);
      const body = (await res.json()) as { code: string };
      assert.equal(body.code, 'QUERY_TOKEN_FORBIDDEN');
    }
  } finally {
    await harness.close();
  }
});

test('authorized admin bootstrap issues server session, enforces RBAC, and expires/revokes cleanly', async () => {
  const harness = await startTestServer();
  try {
    // 1. Authorized super_admin bootstraps with cryptographically verified Firebase ID token
    const bootstrapRes = await fetch(`${harness.baseUrl}/api/auth/bootstrap`, {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-super-admin-token' },
    });
    assert.equal(bootstrapRes.status, 200);
    const bootstrapData = (await bootstrapRes.json()) as {
      verified: boolean;
      email: string;
      role: string;
      sessionToken: string;
    };
    assert.equal(bootstrapData.verified, true);
    assert.equal(bootstrapData.email, 'owner@oryqen.ai');
    assert.equal(bootstrapData.role, 'super_admin');
    assert.ok(bootstrapData.sessionToken.startsWith('osess.'));

    // 2. Server session token cannot re-bootstrap without a fresh Firebase ID token
    const reBootstrapWithSession = await fetch(`${harness.baseUrl}/api/auth/bootstrap`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bootstrapData.sessionToken}` },
    });
    assert.equal(reBootstrapWithSession.status, 401);
    assert.equal(
      ((await reBootstrapWithSession.json()) as { code: string }).code,
      'FIREBASE_ID_TOKEN_REQUIRED'
    );

    // 3. Authorized admin accesses protected endpoints with server-issued session token
    const sessionRes = await fetch(`${harness.baseUrl}/api/admin/session`, {
      headers: { Authorization: `Bearer ${bootstrapData.sessionToken}` },
    });
    assert.equal(sessionRes.status, 200);
    const sessionMeta = (await sessionRes.json()) as { authMethod: string; role: string };
    assert.equal(sessionMeta.authMethod, 'server_session');
    assert.equal(sessionMeta.role, 'super_admin');

    const configStatusRes = await fetch(`${harness.baseUrl}/api/admin/config-status`, {
      headers: { Authorization: `Bearer ${bootstrapData.sessionToken}` },
    });
    assert.equal(configStatusRes.status, 200);
    const configStatusBody = (await configStatusRes.json()) as { allowlistEntryCount: number };
    assert.equal(configStatusBody.allowlistEntryCount, 3);

    const healthRes = await fetch(`${harness.baseUrl}/api/admin/api-health`, {
      headers: { Authorization: `Bearer ${bootstrapData.sessionToken}` },
    });
    assert.equal(healthRes.status, 200);

    const logsRes = await fetch(`${harness.baseUrl}/api/admin/audit-logs`, {
      headers: { Authorization: `Bearer ${bootstrapData.sessionToken}` },
    });
    assert.equal(logsRes.status, 200);
    const logsData = (await logsRes.json()) as { entries: Array<{ action: string }> };
    assert.ok(logsData.entries.some((e) => e.action === 'ADMIN_BOOTSTRAP_VERIFIED'));

    // Bridge-pending routes are protected & honestly return 501 (not 200 fake data)
    const overviewRes = await fetch(`${harness.baseUrl}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${bootstrapData.sessionToken}` },
    });
    assert.equal(overviewRes.status, 501);

    // 4. Support viewer RBAC denies privileged payment/coupon/audit-log actions
    const viewerPayments = await fetch(`${harness.baseUrl}/api/admin/payments/p1/decision`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer valid-viewer-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ decision: 'approved', note: 'unauthorized role test' }),
    });
    assert.equal(viewerPayments.status, 403);
    assert.equal(
      ((await viewerPayments.json()) as { code: string }).code,
      'INSUFFICIENT_ROLE_PERMISSION'
    );

    const viewerLogs = await fetch(`${harness.baseUrl}/api/admin/audit-logs`, {
      headers: { Authorization: 'Bearer valid-viewer-token' },
    });
    assert.equal(viewerLogs.status, 403);

    // 5. Expired Firebase ID token rejected with 401
    const expiredFbRes = await fetch(`${harness.baseUrl}/api/auth/bootstrap`, {
      method: 'POST',
      headers: { Authorization: 'Bearer expired-firebase-token' },
    });
    assert.equal(expiredFbRes.status, 401);
    assert.equal(
      ((await expiredFbRes.json()) as { code: string }).code,
      'TOKEN_INVALID_OR_EXPIRED'
    );

    // 6. Logout revokes server session immediately + revokes Firebase refresh tokens
    const logoutRes = await fetch(`${harness.baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bootstrapData.sessionToken}` },
    });
    assert.equal(logoutRes.status, 200);
    assert.ok(harness.revokedUids.includes('uid-super-1'));

    const afterLogoutRes = await fetch(`${harness.baseUrl}/api/admin/session`, {
      headers: { Authorization: `Bearer ${bootstrapData.sessionToken}` },
    });
    assert.equal(afterLogoutRes.status, 401);
    assert.equal(
      ((await afterLogoutRes.json()) as { code: string }).code,
      'SESSION_REVOKED'
    );

    // 7. Expired server-issued session is rejected once TTL elapses
    const secondBootstrap = await fetch(`${harness.baseUrl}/api/auth/bootstrap`, {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-finance-admin-token' },
    });
    assert.equal(secondBootstrap.status, 200);
    const secondData = (await secondBootstrap.json()) as { sessionToken: string };

    harness.advanceTime(61 * 60 * 1000); // Advance 61 minutes past 1h max TTL
    const expiredSessionRes = await fetch(`${harness.baseUrl}/api/admin/session`, {
      headers: { Authorization: `Bearer ${secondData.sessionToken}` },
    });
    assert.equal(expiredSessionRes.status, 401);
    assert.equal(
      ((await expiredSessionRes.json()) as { code: string }).code,
      'SESSION_EXPIRED'
    );

    // 8. Removing an admin from server allowlist invalidates their active session immediately
    harness.setNowMs(1_800_000_000_000);
    const thirdBootstrap = await fetch(`${harness.baseUrl}/api/auth/bootstrap`, {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-finance-admin-token' },
    });
    assert.equal(thirdBootstrap.status, 200);
    const thirdData = (await thirdBootstrap.json()) as { sessionToken: string };

    harness.setConfig(
      createBaseConfig({
        adminAllowlist: ['owner@oryqen.ai'],
      })
    );
    const deauthorizedRes = await fetch(`${harness.baseUrl}/api/admin/payments`, {
      headers: { Authorization: `Bearer ${thirdData.sessionToken}` },
    });
    assert.equal(deauthorizedRes.status, 403);
    assert.equal(
      ((await deauthorizedRes.json()) as { code: string }).code,
      'NOT_IN_ADMIN_ALLOWLIST'
    );
  } finally {
    await harness.close();
  }
});

test('rate limiting blocks excessive requests to admin auth bootstrap', async () => {
  const harness = await startTestServer({
    rateLimits: {
      windowMs: 60_000,
      bootstrapMax: 3,
      verifyMax: 3,
      logoutMax: 5,
      statusMax: 20,
      adminMax: 20,
    },
  });

  try {
    for (let i = 0; i < 3; i += 1) {
      const res = await fetch(`${harness.baseUrl}/api/auth/bootstrap`, {
        method: 'POST',
        headers: { Authorization: 'Bearer forged-token' },
      });
      assert.equal(res.status, 401);
    }

    const blockedRes = await fetch(`${harness.baseUrl}/api/auth/bootstrap`, {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-super-admin-token' },
    });
    assert.equal(blockedRes.status, 429);
    assert.ok(blockedRes.headers.get('retry-after'));
    const blockedBody = (await blockedRes.json()) as { code: string };
    assert.equal(blockedBody.code, 'RATE_LIMIT_EXCEEDED');
  } finally {
    await harness.close();
  }
});

test('health and configuration status endpoints report real missing config items without exposing secrets', async () => {
  const harness = await startTestServer({
    config: createBaseConfig({
      backendBaseUrl: '',
      backendServiceToken: '',
    }),
  });

  try {
    const publicRes = await fetch(`${harness.baseUrl}/api/auth/status`);
    assert.equal(publicRes.status, 200);
    const publicText = await publicRes.text();
    const publicJson = JSON.parse(publicText) as {
      allowlistEntryCount: number;
      checkedAt?: string;
      missingServerRequirements: string[];
    };
    assert.equal(publicJson.allowlistEntryCount, 0);
    assert.ok(publicJson.checkedAt);
    assert.deepEqual(publicJson.missingServerRequirements, [
      'ORYQEN_BACKEND_BASE_URL',
      'ORYQEN_BACKEND_SERVICE_TOKEN',
    ]);
    assert.equal(publicText.includes('TEST_KEY'), false);
    assert.equal(publicText.includes('owner@oryqen.ai'), false);

    const bootstrapRes = await fetch(`${harness.baseUrl}/api/auth/bootstrap`, {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-super-admin-token' },
    });
    assert.equal(bootstrapRes.status, 200);
    const { sessionToken } = (await bootstrapRes.json()) as { sessionToken: string };

    const protectedRes = await fetch(`${harness.baseUrl}/api/admin/config-status`, {
      headers: { Authorization: `Bearer ${sessionToken}` },
    });
    assert.equal(protectedRes.status, 200);
    const protectedJson = (await protectedRes.json()) as {
      allowlistEntryCount: number;
      missingServerRequirements: string[];
    };
    assert.equal(protectedJson.allowlistEntryCount, 3);
    assert.deepEqual(protectedJson.missingServerRequirements, [
      'ORYQEN_BACKEND_BASE_URL',
      'ORYQEN_BACKEND_SERVICE_TOKEN',
    ]);

    const healthRes = await fetch(`${harness.baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as { ok: boolean; uptimeSeconds: number };
    assert.equal(healthJson.ok, true);
    assert.equal(typeof healthJson.uptimeSeconds, 'number');
  } finally {
    await harness.close();
  }
});
