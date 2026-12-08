import { AlertTriangle, CheckCircle2, Lock, XCircle } from 'lucide-react';
import { formatCompactNumber, formatDateTime, formatNumber } from '../../lib/formatters';
import type { AIProviderMetric, ProviderHealth } from '../../types/admin';

interface AIProvidersViewProps {
  providers: AIProviderMetric[];
  isDemoMode: boolean;
}

export function AIProvidersView({ providers, isDemoMode }: AIProvidersViewProps) {
  const totalRequests = providers.reduce((acc, p) => acc + p.requests24h, 0);
  const maxLatency = Math.max(...providers.map((p) => p.p95LatencyMs), 1);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-white">
            AI Provider Monitoring
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Health, request throughput, error rates, latency percentiles, and quota consumption across inference providers.
          </p>
        </div>
        <div className="inline-flex items-center gap-2 text-xs text-slate-400">
          <Lock className="h-3.5 w-3.5 text-slate-500" />
          <span>Provider credentials remain strictly server-side and are never exposed here.</span>
        </div>
      </div>

      {/* Provider Cards Grid */}
      <section className="grid gap-5 md:grid-cols-2">
        {providers.map((provider) => (
          <div
            key={provider.id}
            className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#0D1322] p-6"
          >
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2.5">
                    <h3 className="font-display text-lg font-semibold text-white">
                      {provider.name}
                    </h3>
                    {isDemoMode && (
                      <span className="text-[11px] text-slate-500">Demo</span>
                    )}
                  </div>
                  <p className="mt-1 font-mono text-xs text-slate-400">
                    {provider.primaryModels.join(' · ')}
                  </p>
                </div>

                <ProviderHealthLabel health={provider.health} />
              </div>

              <div className="grid grid-cols-2 gap-4 border-y border-white/[0.06] py-4 sm:grid-cols-4">
                <div>
                  <p className="text-[11px] text-slate-500">Requests (24h)</p>
                  <p className="mt-1 font-mono text-sm font-medium tabular-nums text-white">
                    {formatNumber(provider.requests24h)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Error Rate</p>
                  <p
                    className={`mt-1 font-mono text-sm font-medium tabular-nums ${
                      provider.errorRatePercent >= 2
                        ? 'text-amber-300'
                        : 'text-slate-100'
                    }`}
                  >
                    {provider.errorRatePercent.toFixed(2)}%
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">P50 / P95 Latency</p>
                  <p className="mt-1 font-mono text-sm font-medium tabular-nums text-white">
                    {provider.p50LatencyMs > 0
                      ? `${provider.p50LatencyMs} / ${provider.p95LatencyMs}ms`
                      : '—'}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Tokens (24h)</p>
                  <p className="mt-1 font-mono text-sm font-medium tabular-nums text-white">
                    {provider.tokensUsed24h > 0
                      ? formatCompactNumber(provider.tokensUsed24h)
                      : '—'}
                  </p>
                </div>
              </div>

              {provider.quotaUtilizationPercent !== null && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-400">Daily quota utilization</span>
                    <span className="font-mono tabular-nums text-slate-200">
                      {provider.quotaUtilizationPercent}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                    <div
                      className={`h-full ${
                        provider.quotaUtilizationPercent > 80
                          ? 'bg-amber-400'
                          : 'bg-blue-500'
                      }`}
                      style={{ width: `${provider.quotaUtilizationPercent}%` }}
                    />
                  </div>
                </div>
              )}

              {provider.lastErrorSummary && (
                <p className="text-xs leading-relaxed text-amber-200/80">
                  Last alert: {provider.lastErrorSummary}
                </p>
              )}
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-white/[0.06] pt-3 text-[11px] text-slate-500">
              <span>
                Key status:{' '}
                {provider.keyConfiguredStatus === 'configured_on_server'
                  ? 'Configured in server environment'
                  : 'Not configured'}
              </span>
              <span className="font-mono tabular-nums">
                Checked {formatDateTime(provider.lastCheckedAt)}
              </span>
            </div>
          </div>
        ))}
      </section>

      {/* Latency & Traffic Comparison Table */}
      <section className="rounded-xl border border-white/[0.08] bg-[#0D1322] p-6 space-y-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-semibold text-white">
              Traffic Share & P95 Latency Comparison
            </h3>
            <p className="text-xs text-slate-400">
              Relative request routing volume and tail latency across active providers
            </p>
          </div>
          <span className="font-mono text-xs tabular-nums text-slate-300">
            Total 24h requests: {formatNumber(totalRequests)}
          </span>
        </div>

        <div className="space-y-4">
          {providers.map((provider) => {
            const sharePct =
              totalRequests > 0
                ? Math.round((provider.requests24h / totalRequests) * 100)
                : 0;
            const latencyPct =
              provider.p95LatencyMs > 0
                ? Math.max(6, Math.round((provider.p95LatencyMs / maxLatency) * 100))
                : 0;

            return (
              <div key={provider.id} className="grid gap-3 border-b border-white/[0.05] pb-4 last:border-b-0 last:pb-0 sm:grid-cols-12 sm:items-center">
                <div className="sm:col-span-3">
                  <p className="text-sm font-medium text-white">{provider.name}</p>
                  <p className="font-mono text-xs tabular-nums text-slate-500">
                    {sharePct}% traffic share
                  </p>
                </div>
                <div className="sm:col-span-6">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.06]">
                    <div
                      className="h-full bg-blue-500"
                      style={{ width: `${latencyPct}%` }}
                    />
                  </div>
                </div>
                <div className="text-right font-mono text-xs tabular-nums text-slate-300 sm:col-span-3">
                  {provider.p95LatencyMs > 0 ? `P95: ${provider.p95LatencyMs} ms` : 'No traffic'}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

function ProviderHealthLabel({ health }: { health: ProviderHealth }) {
  if (health === 'operational') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 whitespace-nowrap">
        <CheckCircle2 className="h-3.5 w-3.5" />
        Operational
      </span>
    );
  }
  if (health === 'degraded') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-300 whitespace-nowrap">
        <AlertTriangle className="h-3.5 w-3.5" />
        Degraded
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 whitespace-nowrap">
      <XCircle className="h-3.5 w-3.5" />
      Unavailable
    </span>
  );
}
