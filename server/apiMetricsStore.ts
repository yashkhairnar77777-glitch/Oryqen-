import { isIP } from 'node:net';
import { performance } from 'node:perf_hooks';
import type {
  ApiEndpointMetric,
  ApiHealthSnapshot,
  ApiHealthStatus,
  ApiLatencySample,
  UpstreamBackendHealth,
} from '../src/types/admin.ts';
import { loadServerSecurityConfig } from './config.ts';

interface RecordedRequest {
  timestamp: string;
  timestampMs: number;
  method: string;
  endpoint: string;
  statusCode: number;
  latencyMs: number;
  isError: boolean;
}

const MAX_SAMPLES = 500;
const serverStartMs = Date.now();
const recordedRequests: RecordedRequest[] = [];

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)
  );
  return Math.round(sorted[idx] * 10) / 10;
}

function normalizeEndpointPath(rawPath: string): string {
  const clean = rawPath.split('?')[0] || '/';
  return clean
    .replace(/\/api\/admin\/users\/[^/]+\/status$/, '/api/admin/users/:uid/status')
    .replace(/\/api\/admin\/payments\/[^/]+\/decision$/, '/api/admin/payments/:id/decision')
    .replace(
      /\/api\/admin\/subscriptions\/[^/]+\/adjust$/,
      '/api/admin/subscriptions/:id/adjust'
    );
}

export function recordApiRequestMetric(params: {
  method: string;
  path: string;
  statusCode: number;
  latencyMs: number;
}): void {
  const nowMs = Date.now();
  const entry: RecordedRequest = {
    timestamp: new Date(nowMs).toISOString(),
    timestampMs: nowMs,
    method: params.method.toUpperCase(),
    endpoint: normalizeEndpointPath(params.path),
    statusCode: params.statusCode,
    latencyMs: Math.round(params.latencyMs * 10) / 10,
    isError: params.statusCode >= 400,
  };
  recordedRequests.push(entry);
  if (recordedRequests.length > MAX_SAMPLES) {
    recordedRequests.shift();
  }
}

function isBlockedInternalHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '::1' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  const ipVersion = isIP(lower);
  if (ipVersion === 4) {
    const parts = lower.split('.').map(Number);
    if (parts[0] === 127 || parts[0] === 10 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
  } else if (ipVersion === 6) {
    if (lower === '::1' || lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) {
      return true;
    }
  }
  return false;
}

async function probeUpstreamOryqenBackend(): Promise<UpstreamBackendHealth> {
  const cfg = loadServerSecurityConfig();
  const checkedAt = new Date().toISOString();

  if (!cfg.backendBaseUrl) {
    return {
      configured: false,
      targetHost: null,
      status: 'not_configured',
      httpStatus: null,
      latencyMs: null,
      requestCount: null,
      errorRatePercent: null,
      checkedAt,
      message:
        'ORYQEN_BACKEND_BASE_URL is not configured on the server. Live upstream metrics will appear once connected.',
    };
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(cfg.backendBaseUrl);
  } catch {
    return {
      configured: true,
      targetHost: null,
      status: 'unreachable',
      httpStatus: null,
      latencyMs: null,
      requestCount: null,
      errorRatePercent: null,
      checkedAt,
      message: 'Configured ORYQEN_BACKEND_BASE_URL is not a valid URL.',
    };
  }

  if (
    (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') ||
    isBlockedInternalHost(parsedUrl.hostname)
  ) {
    return {
      configured: true,
      targetHost: parsedUrl.host,
      status: 'unreachable',
      httpStatus: null,
      latencyMs: null,
      requestCount: null,
      errorRatePercent: null,
      checkedAt,
      message: 'Blocked upstream host outside allowed public HTTP/HTTPS targets.',
    };
  }

  const baseClean = cfg.backendBaseUrl.replace(/\/+$/, '');
  const probeUrl = `${baseClean}/api/health`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);
  const start = performance.now();

  try {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (cfg.backendServiceToken) {
      headers.Authorization = `Bearer ${cfg.backendServiceToken}`;
    }

    const res = await fetch(probeUrl, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });
    const latencyMs = Math.round((performance.now() - start) * 10) / 10;

    let requestCount: number | null = null;
    let errorRatePercent: number | null = null;
    try {
      const body = (await res.json()) as Record<string, unknown>;
      if (typeof body.requestCount === 'number') requestCount = body.requestCount;
      if (typeof body.totalRequests === 'number') requestCount = body.totalRequests;
      if (typeof body.errorRatePercent === 'number') errorRatePercent = body.errorRatePercent;
      if (typeof body.errorRate === 'number') errorRatePercent = body.errorRate;
    } catch {
      // Upstream health endpoint may return non-JSON or minimal payload
    }

    const status: ApiHealthStatus = res.ok
      ? latencyMs > 1500
        ? 'degraded'
        : 'healthy'
      : 'degraded';

    return {
      configured: true,
      targetHost: parsedUrl.host,
      status,
      httpStatus: res.status,
      latencyMs,
      requestCount,
      errorRatePercent,
      checkedAt: new Date().toISOString(),
      message: res.ok
        ? `Upstream health check responded HTTP ${res.status} in ${latencyMs} ms.`
        : `Upstream health check returned HTTP ${res.status}.`,
    };
  } catch (err) {
    const latencyMs = Math.round((performance.now() - start) * 10) / 10;
    return {
      configured: true,
      targetHost: parsedUrl.host,
      status: 'unreachable',
      httpStatus: null,
      latencyMs,
      requestCount: null,
      errorRatePercent: null,
      checkedAt: new Date().toISOString(),
      message:
        err instanceof Error && err.name === 'AbortError'
          ? 'Upstream health probe timed out after 4500 ms.'
          : 'Unable to reach upstream ORYQEN STUDY AI backend.',
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function buildServerApiHealthSnapshot(
  apiBaseUrl: string
): Promise<ApiHealthSnapshot> {
  const nowMs = Date.now();
  const oneMinuteAgoMs = nowMs - 60_000;

  const totalRequests = recordedRequests.length;
  const errorCount = recordedRequests.filter((r) => r.isError).length;
  const errorRatePercent =
    totalRequests > 0 ? Math.round((errorCount / totalRequests) * 10000) / 100 : 0;

  const latencies = recordedRequests.map((r) => r.latencyMs).sort((a, b) => a - b);
  const avgLatencyMs =
    latencies.length > 0
      ? Math.round((latencies.reduce((acc, v) => acc + v, 0) / latencies.length) * 10) /
        10
      : 0;
  const p50LatencyMs = percentile(latencies, 50);
  const p95LatencyMs = percentile(latencies, 95);

  const requestsPerMinute = recordedRequests.filter(
    (r) => r.timestampMs >= oneMinuteAgoMs
  ).length;

  const endpointMap = new Map<string, RecordedRequest[]>();
  for (const item of recordedRequests) {
    const key = `${item.method} ${item.endpoint}`;
    const list = endpointMap.get(key) ?? [];
    list.push(item);
    endpointMap.set(key, list);
  }

  const endpoints: ApiEndpointMetric[] = Array.from(endpointMap.entries())
    .map(([, items]) => {
      const sorted = items.map((i) => i.latencyMs).sort((a, b) => a - b);
      const errs = items.filter((i) => i.isError).length;
      const latest = items[items.length - 1];
      return {
        endpoint: latest.endpoint,
        method: latest.method,
        requestCount: items.length,
        errorCount: errs,
        errorRatePercent:
          items.length > 0 ? Math.round((errs / items.length) * 10000) / 100 : 0,
        avgLatencyMs:
          Math.round((sorted.reduce((a, b) => a + b, 0) / sorted.length) * 10) / 10,
        p95LatencyMs: percentile(sorted, 95),
        lastStatusCode: latest.statusCode,
        lastSeenAt: latest.timestamp,
      };
    })
    .sort((a, b) => b.requestCount - a.requestCount);

  const recentSamples: ApiLatencySample[] = recordedRequests.slice(-30).map((r) => ({
    timestamp: r.timestamp,
    endpoint: r.endpoint,
    statusCode: r.statusCode,
    latencyMs: r.latencyMs,
    isError: r.isError,
  }));

  const upstream = await probeUpstreamOryqenBackend();

  let status: ApiHealthStatus = 'healthy';
  if (errorRatePercent >= 10 || p95LatencyMs > 1500) {
    status = 'degraded';
  } else if (upstream.configured && upstream.status === 'unreachable') {
    status = 'degraded';
  }

  return {
    source: 'server_telemetry',
    apiBaseUrl,
    collectedAt: new Date(nowMs).toISOString(),
    uptimeSeconds: Math.floor((nowMs - serverStartMs) / 1000),
    summary: {
      status,
      totalRequests,
      requestsPerMinute,
      errorCount,
      errorRatePercent,
      avgLatencyMs,
      p50LatencyMs,
      p95LatencyMs,
    },
    endpoints,
    recentSamples,
    upstream,
  };
}
