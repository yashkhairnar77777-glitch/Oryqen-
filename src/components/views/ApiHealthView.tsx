import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  RefreshCw,
  Server,
  XCircle,
} from 'lucide-react';
import { formatDateTime, formatNumber } from '../../lib/formatters';
import { fetchApiHealthTelemetry, getEffectiveApiBaseUrl } from '../../services/adminApi';
import type {
  AdminSession,
  ApiHealthSnapshot,
  ApiHealthStatus,
  ApiLatencySample,
} from '../../types/admin';

interface ApiHealthViewProps {
  session: AdminSession;
}

type PollIntervalOption = 5000 | 15000 | 0;

function formatUptime(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `${mins}m ${seconds % 60}s`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m`;
}

export function ApiHealthView({ session }: ApiHealthViewProps) {
  const [snapshot, setSnapshot] = useState<ApiHealthSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pollIntervalMs, setPollIntervalMs] = useState<PollIntervalOption>(5000);

  const loadHealth = useCallback(
    async (isInitial = false) => {
      if (isInitial) {
        setLoading(true);
      } else {
        setRefreshing(true);
      }
      setError(null);
      try {
        const next = await fetchApiHealthTelemetry(session);
        setSnapshot(next);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to fetch real-time API health telemetry.'
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [session]
  );

  useEffect(() => {
    void loadHealth(true);
  }, [loadHealth]);

  useEffect(() => {
    if (pollIntervalMs === 0) return;
    const timer = window.setInterval(() => {
      void loadHealth(false);
    }, pollIntervalMs);
    return () => window.clearInterval(timer);
  }, [pollIntervalMs, loadHealth]);

  const effectiveBaseUrl = snapshot?.apiBaseUrl || getEffectiveApiBaseUrl();

  return (
    <div className="space-y-8">
      {/* Section Header & Live Polling Controls */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-white">
            API Health
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Real-time response latency, error rates, and request counts fetched via{' '}
            <span className="font-mono text-xs text-slate-300">{effectiveBaseUrl}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-[#0D1322] p-1"
            role="group"
            aria-label="Polling interval"
          >
            {(
              [
                { label: '5s Live', value: 5000 },
                { label: '15s', value: 15000 },
                { label: 'Paused', value: 0 },
              ] as const
            ).map((option) => (
              <button
                key={option.label}
                type="button"
                onClick={() => setPollIntervalMs(option.value)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  pollIntervalMs === option.value
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void loadHealth(false)}
            disabled={refreshing || loading}
            className="inline-flex min-h-[36px] items-center gap-2 rounded-lg border border-white/10 bg-[#0D1322] px-3.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-white/5 disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Probing...' : 'Refresh Now'}</span>
          </button>
        </div>
      </div>

      {/* Mode & Source Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#0D1322] px-4 py-3 text-xs text-slate-300">
        <span>
          {snapshot?.source === 'server_telemetry'
            ? 'Authenticated server telemetry active: tracking live Express API routes and upstream backend probes.'
            : 'Live probe mode: measuring real HTTP response latency, status codes, and server request counters from the active admin API base URL.'}
        </span>
        {snapshot && (
          <span className="font-mono text-[11px] tabular-nums text-slate-400">
            Updated {formatDateTime(snapshot.collectedAt)} · Uptime{' '}
            {formatUptime(snapshot.uptimeSeconds)}
          </span>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            <div>
              <p className="font-medium text-red-100">API telemetry probe failed</p>
              <p className="mt-0.5 text-red-200/80">{error}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadHealth(false)}
            className="rounded-lg border border-red-400/30 px-3 py-1.5 text-xs font-medium text-red-100 hover:bg-red-500/20"
          >
            Retry
          </button>
        </div>
      )}

      {loading && !snapshot ? (
        <ApiHealthSkeleton />
      ) : snapshot ? (
        <>
          {/* 4-Column KPI Strip */}
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-white/[0.08] bg-[#0D1322] p-5 space-y-2">
              <span className="text-xs font-medium text-slate-400">
                Overall API Status
              </span>
              <div className="pt-0.5">
                <HealthStatusBadge status={snapshot.summary.status} large />
              </div>
              <p className="text-xs text-slate-400">
                {snapshot.source === 'server_telemetry'
                  ? 'Protected /api/admin/api-health'
                  : 'Public /api/health & /api/auth/status'}
              </p>
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-[#0D1322] p-5 space-y-2">
              <span className="text-xs font-medium text-slate-400">
                Response Latency (Avg / P95)
              </span>
              <p className="font-display text-2xl font-semibold tracking-tight tabular-nums text-white">
                {snapshot.summary.avgLatencyMs.toFixed(1)} ms
              </p>
              <p className="font-mono text-xs tabular-nums text-slate-400">
                P50: {snapshot.summary.p50LatencyMs.toFixed(1)} ms · P95:{' '}
                {snapshot.summary.p95LatencyMs.toFixed(1)} ms
              </p>
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-[#0D1322] p-5 space-y-2">
              <span className="text-xs font-medium text-slate-400">
                Error Rate (4xx / 5xx)
              </span>
              <p
                className={`font-display text-2xl font-semibold tracking-tight tabular-nums ${
                  snapshot.summary.errorRatePercent >= 5
                    ? 'text-red-400'
                    : snapshot.summary.errorRatePercent > 0
                    ? 'text-amber-300'
                    : 'text-white'
                }`}
              >
                {snapshot.summary.errorRatePercent.toFixed(2)}%
              </p>
              <p className="font-mono text-xs tabular-nums text-slate-400">
                {formatNumber(snapshot.summary.errorCount)} failed of{' '}
                {formatNumber(snapshot.summary.totalRequests)} requests
              </p>
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-[#0D1322] p-5 space-y-2">
              <span className="text-xs font-medium text-slate-400">
                Request Counts
              </span>
              <p className="font-display text-2xl font-semibold tracking-tight tabular-nums text-white">
                {formatNumber(snapshot.summary.totalRequests)}
              </p>
              <p className="font-mono text-xs tabular-nums text-slate-400">
                {formatNumber(snapshot.summary.requestsPerMinute)} req / last 60s
              </p>
            </div>
          </section>

          {/* Latency Timeline Chart + Upstream Backend Status */}
          <section className="grid gap-6 lg:grid-cols-12">
            <div className="rounded-xl border border-white/[0.08] bg-[#0D1322] p-6 lg:col-span-7">
              <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h3 className="font-display text-base font-semibold text-white">
                    Live Response Latency Timeline
                  </h3>
                  <p className="text-xs text-slate-400">
                    Recent measured request latency across the last {snapshot.recentSamples.length} calls
                  </p>
                </div>
                <span className="font-mono text-xs tabular-nums text-slate-400">
                  Rolling window (ms)
                </span>
              </div>

              <LatencyTimelineChart samples={snapshot.recentSamples} />
            </div>

            <div className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#0D1322] p-6 lg:col-span-5">
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-semibold text-white">
                      Upstream Oryqen Backend
                    </h3>
                    <p className="mt-1 text-xs text-slate-400">
                      Server-to-server bridge target configured via ORYQEN_BACKEND_BASE_URL
                    </p>
                  </div>
                  <HealthStatusBadge status={snapshot.upstream.status} />
                </div>

                <div className="space-y-3 border-y border-white/[0.06] py-4 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Target Host</span>
                    <span className="font-mono text-slate-200">
                      {snapshot.upstream.targetHost ?? 'Not configured'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Upstream Latency</span>
                    <span className="font-mono tabular-nums text-slate-200">
                      {snapshot.upstream.latencyMs !== null
                        ? `${snapshot.upstream.latencyMs.toFixed(1)} ms`
                        : '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">HTTP Status</span>
                    <span className="font-mono tabular-nums text-slate-200">
                      {snapshot.upstream.httpStatus !== null
                        ? `HTTP ${snapshot.upstream.httpStatus}`
                        : '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Upstream Requests / Errors</span>
                    <span className="font-mono tabular-nums text-slate-200">
                      {snapshot.upstream.requestCount !== null
                        ? `${formatNumber(snapshot.upstream.requestCount)} req`
                        : '—'}
                      {snapshot.upstream.errorRatePercent !== null
                        ? ` · ${snapshot.upstream.errorRatePercent.toFixed(2)}%`
                        : ''}
                    </span>
                  </div>
                </div>

                <p className="text-xs leading-relaxed text-slate-300">
                  {snapshot.upstream.message}
                </p>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-white/[0.06] pt-3 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <Server className="h-3.5 w-3.5" />
                  <span>
                    {snapshot.upstream.configured
                      ? 'Bridge configured'
                      : 'Bridge setup pending'}
                  </span>
                </span>
                <span className="font-mono tabular-nums">
                  Checked {formatDateTime(snapshot.upstream.checkedAt)}
                </span>
              </div>
            </div>
          </section>

          {/* Per-Endpoint Breakdown */}
          <section className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0D1322]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] px-6 py-4">
              <div>
                <h3 className="font-display text-base font-semibold text-white">
                  Endpoint Performance Breakdown
                </h3>
                <p className="text-xs text-slate-400">
                  Per-route request volume, error rates, and response latency percentiles
                </p>
              </div>
              <span className="font-mono text-xs tabular-nums text-slate-400">
                {snapshot.endpoints.length} tracked endpoints
              </span>
            </div>

            {snapshot.endpoints.length === 0 ? (
              <div className="px-6 py-12 text-center text-xs text-slate-500">
                No API requests recorded yet. Trigger a refresh to collect endpoint metrics.
              </div>
            ) : (
              <>
                {/* Mobile Stacked Cards */}
                <div className="divide-y divide-white/[0.06] md:hidden">
                  {snapshot.endpoints.map((ep) => (
                    <div key={`${ep.method}-${ep.endpoint}`} className="space-y-2 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-medium text-white truncate">
                          {ep.method} {ep.endpoint}
                        </span>
                        <span
                          className={`font-mono text-xs tabular-nums ${
                            ep.lastStatusCode >= 400
                              ? 'text-red-400'
                              : 'text-emerald-400'
                          }`}
                        >
                          HTTP {ep.lastStatusCode}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-[11px]">
                        <div>
                          <span className="text-slate-500">Requests</span>
                          <p className="font-mono tabular-nums text-slate-200">
                            {formatNumber(ep.requestCount)}
                          </p>
                        </div>
                        <div>
                          <span className="text-slate-500">Error Rate</span>
                          <p className="font-mono tabular-nums text-slate-200">
                            {ep.errorRatePercent.toFixed(2)}%
                          </p>
                        </div>
                        <div>
                          <span className="text-slate-500">Avg / P95</span>
                          <p className="font-mono tabular-nums text-slate-200">
                            {ep.avgLatencyMs.toFixed(1)} / {ep.p95LatencyMs.toFixed(1)} ms
                          </p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop Table */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-white/[0.07] text-xs font-medium text-slate-400">
                        <th className="px-6 py-3">Endpoint</th>
                        <th className="px-4 py-3 text-right">Requests</th>
                        <th className="px-4 py-3 text-right">Errors</th>
                        <th className="px-4 py-3 text-right">Error Rate</th>
                        <th className="px-4 py-3 text-right">Avg Latency</th>
                        <th className="px-4 py-3 text-right">P95 Latency</th>
                        <th className="px-6 py-3 text-right">Last Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.05]">
                      {snapshot.endpoints.map((ep) => (
                        <tr
                          key={`${ep.method}-${ep.endpoint}`}
                          className="transition-colors hover:bg-white/[0.02]"
                        >
                          <td className="px-6 py-3.5 font-mono text-xs text-white whitespace-nowrap">
                            <span className="mr-2 text-blue-400">{ep.method}</span>
                            <span>{ep.endpoint}</span>
                          </td>
                          <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-slate-200">
                            {formatNumber(ep.requestCount)}
                          </td>
                          <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-slate-400">
                            {formatNumber(ep.errorCount)}
                          </td>
                          <td
                            className={`px-4 py-3.5 text-right font-mono text-xs tabular-nums ${
                              ep.errorRatePercent > 0 ? 'text-amber-300' : 'text-slate-300'
                            }`}
                          >
                            {ep.errorRatePercent.toFixed(2)}%
                          </td>
                          <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-slate-200">
                            {ep.avgLatencyMs.toFixed(1)} ms
                          </td>
                          <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-slate-200">
                            {ep.p95LatencyMs.toFixed(1)} ms
                          </td>
                          <td className="px-6 py-3.5 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                            <span
                              className={
                                ep.lastStatusCode >= 400
                                  ? 'text-red-400'
                                  : 'text-emerald-400'
                              }
                            >
                              HTTP {ep.lastStatusCode}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}

function LatencyTimelineChart({ samples }: { samples: ApiLatencySample[] }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (samples.length === 0) {
    return (
      <div className="flex h-48 items-center justify-center text-xs text-slate-500">
        Collecting initial latency samples...
      </div>
    );
  }

  const width = 600;
  const height = 190;
  const padLeft = 48;
  const padRight = 16;
  const padTop = 16;
  const padBottom = 26;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;

  const maxLatency = Math.max(...samples.map((s) => s.latencyMs), 10);
  const niceMax = Math.max(20, Math.ceil(maxLatency / 10) * 10);

  const points = samples.map((sample, i) => {
    const x =
      samples.length === 1
        ? padLeft + innerW / 2
        : padLeft + (i / (samples.length - 1)) * innerW;
    const y = padTop + innerH - (sample.latencyMs / niceMax) * innerH;
    return { x, y, sample };
  });

  const linePath = points
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');

  const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(
    padTop + innerH
  ).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padTop + innerH).toFixed(1)} Z`;

  const active = hoveredIdx !== null ? points[hoveredIdx] : points[points.length - 1];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
        <div className="flex items-center gap-2.5 truncate">
          <span className="font-mono text-slate-200">{active.sample.endpoint}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums text-blue-400">
            {active.sample.latencyMs.toFixed(1)} ms
          </span>
          <span aria-hidden="true">·</span>
          <span
            className={`font-mono ${
              active.sample.isError ? 'text-red-400' : 'text-emerald-400'
            }`}
          >
            HTTP {active.sample.statusCode || 'ERR'}
          </span>
        </div>
        <span className="font-mono text-[11px] tabular-nums text-slate-500">
          {formatDateTime(active.sample.timestamp)}
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-48 w-full select-none"
        role="img"
        aria-label="Live API response latency chart"
      >
        <defs>
          <linearGradient id="apiLatencyFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#3B82F6" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {[0, 0.5, 1].map((ratio) => {
          const y = padTop + innerH * (1 - ratio);
          const labelVal = Math.round(niceMax * ratio);
          return (
            <g key={ratio}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke="rgba(148,163,184,0.12)"
                strokeDasharray="3 4"
              />
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                className="fill-slate-500 font-mono text-[10px]"
              >
                {labelVal}ms
              </text>
            </g>
          );
        })}

        <path d={areaPath} fill="url(#apiLatencyFill)" />
        <path
          d={linePath}
          fill="none"
          stroke="#3B82F6"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {points.map((pt, i) => {
          const isHovered = hoveredIdx === i;
          return (
            <g key={`${pt.sample.timestamp}-${i}`}>
              <circle
                cx={pt.x}
                cy={pt.y}
                r={isHovered ? 4.5 : pt.sample.isError ? 3.5 : 2.5}
                fill={pt.sample.isError ? '#EF4444' : isHovered ? '#60A5FA' : '#0D1322'}
                stroke={pt.sample.isError ? '#EF4444' : '#3B82F6'}
                strokeWidth="1.75"
              />
              <rect
                x={pt.x - innerW / Math.max(samples.length * 2, 2)}
                y={padTop}
                width={innerW / Math.max(samples.length, 1)}
                height={innerH + 10}
                fill="transparent"
                className="cursor-pointer"
                onMouseEnter={() => setHoveredIdx(i)}
                onMouseLeave={() => setHoveredIdx(null)}
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function HealthStatusBadge({
  status,
  large = false,
}: {
  status: ApiHealthStatus;
  large?: boolean;
}) {
  const sizeClass = large ? 'text-lg font-semibold' : 'text-xs font-medium';
  if (status === 'healthy') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 text-emerald-400 whitespace-nowrap ${sizeClass}`}
      >
        <CheckCircle2 className={large ? 'h-5 w-5' : 'h-3.5 w-3.5'} />
        <span>Healthy</span>
      </span>
    );
  }
  if (status === 'degraded') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 text-amber-300 whitespace-nowrap ${sizeClass}`}
      >
        <AlertTriangle className={large ? 'h-5 w-5' : 'h-3.5 w-3.5'} />
        <span>Degraded</span>
      </span>
    );
  }
  if (status === 'not_configured') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 text-slate-400 whitespace-nowrap ${sizeClass}`}
      >
        <Clock className={large ? 'h-5 w-5' : 'h-3.5 w-3.5'} />
        <span>Setup required</span>
      </span>
    );
  }
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-red-400 whitespace-nowrap ${sizeClass}`}
    >
      <XCircle className={large ? 'h-5 w-5' : 'h-3.5 w-3.5'} />
      <span>Unreachable</span>
    </span>
  );
}

function ApiHealthSkeleton() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[1, 2, 3, 4].map((key) => (
          <div
            key={key}
            className="h-28 rounded-xl border border-white/[0.08] bg-[#0D1322] p-5"
          >
            <div className="h-3 w-24 rounded bg-white/[0.06]" />
            <div className="mt-4 h-7 w-28 rounded bg-white/[0.08]" />
          </div>
        ))}
      </div>
      <div className="h-64 rounded-xl border border-white/[0.08] bg-[#0D1322]" />
    </div>
  );
}
