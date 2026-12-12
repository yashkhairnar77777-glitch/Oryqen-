import type {
  AccountStatus,
  AdminSession,
  ApiEndpointMetric,
  ApiHealthSnapshot,
  ApiLatencySample,
  AuditLogEntry,
  CouponCode,
  PaymentDecisionStatus,
  SecurityStatusResponse,
} from '../types/admin';

export const ADMIN_API_BASE_URL = (
  import.meta.env.VITE_ADMIN_API_BASE_URL ?? ''
).replace(/\/+$/, '');

export function getEffectiveApiBaseUrl(): string {
  if (ADMIN_API_BASE_URL) return ADMIN_API_BASE_URL;
  if (typeof window !== 'undefined') return `${window.location.origin}/api`;
  return '/api';
}

export interface BackendActionResult {
  ok: boolean;
  mode: 'verified_backend' | 'demo_simulation';
  message: string;
  code?: string;
}

async function parseJsonSafe<T>(response: Response): Promise<T | null> {
  try {
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

export async function fetchSecurityStatus(): Promise<SecurityStatusResponse> {
  const res = await fetch(`${ADMIN_API_BASE_URL}/api/auth/status`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  });
  if (!res.ok) {
    const err = await parseJsonSafe<{ error?: string }>(res);
    throw new Error(
      err?.error || `Unable to inspect server security configuration (HTTP ${res.status}).`
    );
  }
  return (await res.json()) as SecurityStatusResponse;
}

export async function fetchProtectedSecurityStatus(
  token: string
): Promise<SecurityStatusResponse> {
  const res = await fetch(`${ADMIN_API_BASE_URL}/api/admin/config-status`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
    cache: 'no-store',
  });
  if (!res.ok) {
    const err = await parseJsonSafe<{ error?: string }>(res);
    throw new Error(
      err?.error || `Unable to fetch protected security configuration (HTTP ${res.status}).`
    );
  }
  return (await res.json()) as SecurityStatusResponse;
}

export async function verifyServerEnvironment(
  session?: AdminSession | null
): Promise<{
  status: SecurityStatusResponse;
  verification: import('../types/admin').EnvironmentVerificationSnapshot;
}> {
  const bearer = session ? getSessionBearerToken(session) : '';
  const useProtectedConfig = Boolean(
    session?.mode === 'verified' &&
      bearer &&
      session.permissions.includes('manage_integrations')
  );
  const configEndpoint: '/api/admin/config-status' | '/api/auth/status' =
    useProtectedConfig ? '/api/admin/config-status' : '/api/auth/status';

  const started = performance.now();
  const [configRes, healthRes] = await Promise.all([
    fetch(`${ADMIN_API_BASE_URL}${configEndpoint}`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        ...(useProtectedConfig ? { Authorization: `Bearer ${bearer}` } : {}),
      },
      cache: 'no-store',
    }),
    fetch(`${ADMIN_API_BASE_URL}/api/health`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    }),
  ]);
  const latencyMs = Math.round((performance.now() - started) * 10) / 10;

  const configPayload = await parseJsonSafe<SecurityStatusResponse & { error?: string }>(
    configRes
  );
  if (!configRes.ok || !configPayload || !Array.isArray(configPayload.missingServerRequirements)) {
    throw new Error(
      configPayload?.error ||
        `Server configuration endpoint (${configEndpoint}) failed with HTTP ${configRes.status}.`
    );
  }

  const healthPayload = await parseJsonSafe<{
    ok?: boolean;
    uptimeSeconds?: number;
    timestamp?: string;
  }>(healthRes);

  return {
    status: configPayload,
    verification: {
      configEndpoint,
      healthEndpoint: '/api/health',
      healthOk: healthRes.ok && Boolean(healthPayload?.ok),
      configStatusHttp: configRes.status,
      healthStatusHttp: healthRes.status,
      latencyMs,
      uptimeSeconds:
        typeof healthPayload?.uptimeSeconds === 'number'
          ? healthPayload.uptimeSeconds
          : null,
      checkedAt: configPayload.checkedAt || new Date().toISOString(),
    },
  };
}

export async function verifyAdminTokenOnServer(idToken: string): Promise<AdminSession> {
  const res = await fetch(`${ADMIN_API_BASE_URL}/api/auth/bootstrap`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
  });

  const payload = await parseJsonSafe<{
    verified?: boolean;
    uid?: string;
    email?: string;
    displayName?: string;
    role?: AdminSession['role'];
    permissions?: AdminSession['permissions'];
    sessionToken?: string;
    expiresAt?: string | null;
    error?: string;
  }>(res);

  if (!res.ok || !payload?.verified || !payload.uid || !payload.email || !payload.role) {
    throw new Error(
      payload?.error || `Server rejected admin verification (HTTP ${res.status}).`
    );
  }

  return {
    mode: 'verified',
    uid: payload.uid,
    email: payload.email,
    displayName: payload.displayName || payload.email,
    role: payload.role,
    permissions: payload.permissions || [],
    verifiedByBackend: true,
    expiresAt: payload.expiresAt ?? null,
    idToken,
    sessionToken: payload.sessionToken,
  };
}

export function getSessionBearerToken(session: AdminSession): string {
  return session.sessionToken || session.idToken || '';
}

export async function logoutFromServer(token?: string): Promise<void> {
  if (!token) return;
  try {
    await fetch(`${ADMIN_API_BASE_URL}/api/auth/logout`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
  } catch {
    // Best-effort server logout revocation
  }
}

export async function fetchServerAuditLogs(idToken: string): Promise<AuditLogEntry[]> {
  const res = await fetch(`${ADMIN_API_BASE_URL}/api/admin/audit-logs`, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!res.ok) {
    const err = await parseJsonSafe<{ error?: string }>(res);
    throw new Error(err?.error || `Failed to load audit logs (HTTP ${res.status}).`);
  }
  const data = (await res.json()) as { entries: AuditLogEntry[] };
  return data.entries;
}

const probeHistory: ApiLatencySample[] = [];
const endpointProbeStats = new Map<
  string,
  {
    endpoint: string;
    method: string;
    latencies: number[];
    errorCount: number;
    lastStatusCode: number;
    lastSeenAt: string;
  }
>();

function percentileValue(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)
  );
  return Math.round(sorted[idx] * 10) / 10;
}

async function runLiveEndpointProbe(path: string): Promise<{
  statusCode: number;
  latencyMs: number;
  isError: boolean;
  body: Record<string, unknown> | null;
}> {
  const started = performance.now();
  try {
    const res = await fetch(`${ADMIN_API_BASE_URL}${path}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    const latencyMs = Math.round((performance.now() - started) * 10) / 10;
    const body = await parseJsonSafe<Record<string, unknown>>(res);
    const sample: ApiLatencySample = {
      timestamp: new Date().toISOString(),
      endpoint: path,
      statusCode: res.status,
      latencyMs,
      isError: !res.ok,
    };
    probeHistory.push(sample);
    if (probeHistory.length > 30) probeHistory.shift();

    const prev = endpointProbeStats.get(path) ?? {
      endpoint: path,
      method: 'GET',
      latencies: [],
      errorCount: 0,
      lastStatusCode: res.status,
      lastSeenAt: sample.timestamp,
    };
    prev.latencies.push(latencyMs);
    if (prev.latencies.length > 100) prev.latencies.shift();
    if (!res.ok) prev.errorCount += 1;
    prev.lastStatusCode = res.status;
    prev.lastSeenAt = sample.timestamp;
    endpointProbeStats.set(path, prev);

    return { statusCode: res.status, latencyMs, isError: !res.ok, body };
  } catch (err) {
    const latencyMs = Math.round((performance.now() - started) * 10) / 10;
    const sample: ApiLatencySample = {
      timestamp: new Date().toISOString(),
      endpoint: path,
      statusCode: 0,
      latencyMs,
      isError: true,
    };
    probeHistory.push(sample);
    if (probeHistory.length > 30) probeHistory.shift();
    throw err;
  }
}

export async function fetchApiHealthTelemetry(
  session: AdminSession
): Promise<ApiHealthSnapshot> {
  const bearer = getSessionBearerToken(session);
  if (session.mode === 'verified' && bearer) {
    const res = await fetch(`${ADMIN_API_BASE_URL}/api/admin/api-health`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${bearer}`,
        Accept: 'application/json',
      },
      cache: 'no-store',
    });

    const body = await parseJsonSafe<ApiHealthSnapshot & { error?: string }>(res);
    if (!res.ok || !body || !body.summary) {
      throw new Error(
        body?.error || `Failed to load API health telemetry (HTTP ${res.status}).`
      );
    }
    return {
      ...body,
      apiBaseUrl: getEffectiveApiBaseUrl(),
    };
  }

  // Unverified / Demo preview mode: run real probes against public backend health & status routes
  const [healthProbe, statusProbe] = await Promise.all([
    runLiveEndpointProbe('/api/health'),
    runLiveEndpointProbe('/api/auth/status'),
  ]);

  const healthBody = healthProbe.body ?? {};
  const statusBody = statusProbe.body as SecurityStatusResponse | null;

  const totalServerRequests =
    typeof healthBody.requestCount === 'number'
      ? healthBody.requestCount
      : probeHistory.length;
  const requestsPerMinute =
    typeof healthBody.requestsPerMinute === 'number'
      ? healthBody.requestsPerMinute
      : probeHistory.length;
  const serverErrorCount =
    typeof healthBody.errorCount === 'number'
      ? healthBody.errorCount
      : probeHistory.filter((p) => p.isError).length;
  const serverErrorRate =
    typeof healthBody.errorRatePercent === 'number'
      ? healthBody.errorRatePercent
      : probeHistory.length > 0
      ? Math.round((serverErrorCount / probeHistory.length) * 10000) / 100
      : 0;

  const probeLatencies = probeHistory.map((p) => p.latencyMs);
  const avgProbeLatency =
    probeLatencies.length > 0
      ? Math.round(
          (probeLatencies.reduce((a, b) => a + b, 0) / probeLatencies.length) * 10
        ) / 10
      : healthProbe.latencyMs;

  const endpoints: ApiEndpointMetric[] = Array.from(endpointProbeStats.values()).map(
    (stat) => {
      const avg =
        stat.latencies.length > 0
          ? Math.round(
              (stat.latencies.reduce((a, b) => a + b, 0) / stat.latencies.length) * 10
            ) / 10
          : 0;
      return {
        endpoint: stat.endpoint,
        method: stat.method,
        requestCount: stat.latencies.length,
        errorCount: stat.errorCount,
        errorRatePercent:
          stat.latencies.length > 0
            ? Math.round((stat.errorCount / stat.latencies.length) * 10000) / 100
            : 0,
        avgLatencyMs: avg,
        p95LatencyMs: percentileValue(stat.latencies, 95),
        lastStatusCode: stat.lastStatusCode,
        lastSeenAt: stat.lastSeenAt,
      };
    }
  );

  const p95Probe = percentileValue(probeLatencies, 95);
  const status =
    serverErrorRate >= 10 || p95Probe > 1500 ? 'degraded' : 'healthy';

  return {
    source: 'client_probe',
    apiBaseUrl: getEffectiveApiBaseUrl(),
    collectedAt: new Date().toISOString(),
    uptimeSeconds:
      typeof healthBody.uptimeSeconds === 'number' ? healthBody.uptimeSeconds : 0,
    summary: {
      status,
      totalRequests: totalServerRequests,
      requestsPerMinute,
      errorCount: serverErrorCount,
      errorRatePercent: serverErrorRate,
      avgLatencyMs:
        typeof healthBody.avgLatencyMs === 'number' && healthBody.avgLatencyMs > 0
          ? healthBody.avgLatencyMs
          : avgProbeLatency,
      p50LatencyMs: percentileValue(probeLatencies, 50),
      p95LatencyMs:
        typeof healthBody.p95LatencyMs === 'number' && healthBody.p95LatencyMs > 0
          ? healthBody.p95LatencyMs
          : p95Probe,
    },
    endpoints,
    recentSamples: [...probeHistory],
    upstream: {
      configured: Boolean(statusBody?.backendBridgeConfigured),
      targetHost: statusBody?.studentAppUrl
        ? statusBody.studentAppUrl.replace(/^https?:\/\//, '')
        : null,
      status: statusBody?.backendBridgeConfigured ? 'degraded' : 'not_configured',
      httpStatus: null,
      latencyMs: null,
      requestCount: null,
      errorRatePercent: null,
      checkedAt: new Date().toISOString(),
      message: statusBody?.backendBridgeConfigured
        ? 'Sign in with a verified Firebase admin account to inspect protected upstream metrics.'
        : 'ORYQEN_BACKEND_BASE_URL is not configured yet. Showing live metrics from the Admin API backend.',
    },
  };
}

export async function submitUserStatusChange(
  session: AdminSession,
  uid: string,
  accountStatus: AccountStatus,
  reason: string
): Promise<BackendActionResult> {
  if (session.mode === 'demo_preview') {
    return {
      ok: true,
      mode: 'demo_simulation',
      message: `Demo preview updated only. No live student account (${uid}) was modified.`,
    };
  }

  const res = await fetch(`${ADMIN_API_BASE_URL}/api/admin/users/${encodeURIComponent(uid)}/status`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${getSessionBearerToken(session)}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ accountStatus, reason }),
  });

  const body = await parseJsonSafe<{ error?: string; code?: string }>(res);
  if (!res.ok) {
    throw new Error(body?.error || `Action rejected by server (HTTP ${res.status}).`);
  }
  return {
    ok: true,
    mode: 'verified_backend',
    message: 'User status updated via server authorization.',
  };
}

export async function submitPaymentDecision(
  session: AdminSession,
  paymentId: string,
  decision: Exclude<PaymentDecisionStatus, 'pending'>,
  note: string
): Promise<BackendActionResult> {
  if (session.mode === 'demo_preview') {
    return {
      ok: true,
      mode: 'demo_simulation',
      message: `Demo simulation recorded (${decision}). Backend confirmation is required before treating payment ${paymentId} as verified.`,
    };
  }

  const res = await fetch(`${ADMIN_API_BASE_URL}/api/admin/payments/${encodeURIComponent(paymentId)}/decision`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${getSessionBearerToken(session)}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ decision, note }),
  });

  const body = await parseJsonSafe<{ error?: string }>(res);
  if (!res.ok) {
    throw new Error(body?.error || `Payment decision rejected (HTTP ${res.status}).`);
  }
  return {
    ok: true,
    mode: 'verified_backend',
    message: `Payment ${paymentId} ${decision} and recorded on backend.`,
  };
}

export async function submitSubscriptionAdjustment(
  session: AdminSession,
  subscriptionId: string,
  action: string,
  reason: string
): Promise<BackendActionResult> {
  if (session.mode === 'demo_preview') {
    return {
      ok: true,
      mode: 'demo_simulation',
      message: `Demo subscription adjustment applied locally only. Live student database unchanged.`,
    };
  }

  const res = await fetch(
    `${ADMIN_API_BASE_URL}/api/admin/subscriptions/${encodeURIComponent(subscriptionId)}/adjust`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${getSessionBearerToken(session)}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ action, reason }),
    }
  );

  const body = await parseJsonSafe<{ error?: string }>(res);
  if (!res.ok) {
    throw new Error(body?.error || `Subscription adjustment failed (HTTP ${res.status}).`);
  }
  return {
    ok: true,
    mode: 'verified_backend',
    message: 'Subscription adjustment authorized and saved.',
  };
}

export async function submitCouponMutation(
  session: AdminSession,
  coupon: Omit<CouponCode, 'id' | 'createdAt' | 'updatedBy' | 'usedCount' | 'isDemoData'>
): Promise<BackendActionResult> {
  if (session.mode === 'demo_preview') {
    return {
      ok: true,
      mode: 'demo_simulation',
      message: `Demo coupon ${coupon.code} saved in local preview state only.`,
    };
  }

  const res = await fetch(`${ADMIN_API_BASE_URL}/api/admin/coupons`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${getSessionBearerToken(session)}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(coupon),
  });

  const body = await parseJsonSafe<{ error?: string }>(res);
  if (!res.ok) {
    throw new Error(body?.error || `Coupon save failed (HTTP ${res.status}).`);
  }
  return {
    ok: true,
    mode: 'verified_backend',
    message: `Coupon ${coupon.code} persisted via server.`,
  };
}
