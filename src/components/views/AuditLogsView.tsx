import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  ChevronRight,
  Info,
  Lock,
  RefreshCw,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import { formatDateTime, formatRoleLabel } from '../../lib/formatters';
import type { AuditCategory, AuditLogEntry, AuditSeverity } from '../../types/admin';

interface AuditLogsViewProps {
  logs: AuditLogEntry[];
  isDemoMode: boolean;
  isLoading?: boolean;
  error?: string | null;
  onRefreshServerLogs?: () => Promise<void>;
}

type DatePreset = 'all' | '24h' | '7d' | '30d' | 'custom';

const CATEGORIES: Array<{ id: AuditCategory | 'all'; label: string }> = [
  { id: 'all', label: 'All Events' },
  { id: 'auth', label: 'Authentication' },
  { id: 'security', label: 'Security' },
  { id: 'user', label: 'Users' },
  { id: 'payment', label: 'Payments' },
  { id: 'subscription', label: 'Subscriptions' },
  { id: 'coupon', label: 'Coupons' },
  { id: 'provider', label: 'Providers' },
];

const CATEGORY_LABELS: Record<AuditCategory, string> = {
  auth: 'Authentication',
  security: 'Security',
  user: 'Users',
  payment: 'Payments',
  subscription: 'Subscriptions',
  coupon: 'Coupons',
  provider: 'Providers',
};

const OUTCOME_LABELS: Record<AuditLogEntry['outcome'], string> = {
  success: 'Verified',
  denied: 'Denied',
  simulated_demo: 'Demo simulation',
  pending_backend: 'Pending backend',
};

export function getAuditSeverity(entry: AuditLogEntry): AuditSeverity {
  if (entry.severity) return entry.severity;
  if (entry.outcome === 'denied' || entry.category === 'security') {
    return 'critical';
  }
  const actionUpper = entry.action.toUpperCase();
  if (
    actionUpper.includes('SUSPEND') ||
    actionUpper.includes('REJECT') ||
    actionUpper.includes('REVOKE') ||
    entry.outcome === 'pending_backend'
  ) {
    return 'warning';
  }
  return 'info';
}

function getSeverityLabel(severity: AuditSeverity): string {
  switch (severity) {
    case 'critical':
      return 'Critical';
    case 'warning':
      return 'Warning';
    default:
      return 'Info';
  }
}

export function AuditLogsView({
  logs,
  isDemoMode,
  isLoading = false,
  error = null,
  onRefreshServerLogs,
}: AuditLogsViewProps) {
  const [category, setCategory] = useState<AuditCategory | 'all'>('all');
  const [severityFilter, setSeverityFilter] = useState<AuditSeverity | 'all'>('all');
  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [search, setSearch] = useState('');
  const [selectedEntry, setSelectedEntry] = useState<AuditLogEntry | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedEntry) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSelectedEntry(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedEntry]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: logs.length };
    for (const item of CATEGORIES) {
      if (item.id !== 'all') counts[item.id] = 0;
    }
    for (const entry of logs) {
      counts[entry.category] = (counts[entry.category] ?? 0) + 1;
    }
    return counts;
  }, [logs]);

  const dateValidationError = useMemo(() => {
    if (datePreset !== 'custom' || !customFrom || !customTo) return null;
    if (customFrom > customTo) {
      return 'Start date must be on or before end date.';
    }
    return null;
  }, [datePreset, customFrom, customTo]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const nowMs = Date.now();

    let minTimestampMs: number | null = null;
    let maxTimestampMs: number | null = null;

    if (datePreset === '24h') {
      minTimestampMs = nowMs - 24 * 60 * 60 * 1000;
    } else if (datePreset === '7d') {
      minTimestampMs = nowMs - 7 * 24 * 60 * 60 * 1000;
    } else if (datePreset === '30d') {
      minTimestampMs = nowMs - 30 * 24 * 60 * 60 * 1000;
    } else if (datePreset === 'custom' && !dateValidationError) {
      if (customFrom) {
        const start = new Date(`${customFrom}T00:00:00`);
        if (!Number.isNaN(start.getTime())) minTimestampMs = start.getTime();
      }
      if (customTo) {
        const end = new Date(`${customTo}T23:59:59.999`);
        if (!Number.isNaN(end.getTime())) maxTimestampMs = end.getTime();
      }
    }

    return logs.filter((entry) => {
      if (category !== 'all' && entry.category !== category) return false;

      const severity = getAuditSeverity(entry);
      if (severityFilter !== 'all' && severity !== severityFilter) return false;

      if (minTimestampMs !== null || maxTimestampMs !== null) {
        const entryMs = new Date(entry.timestamp).getTime();
        if (Number.isNaN(entryMs)) return false;
        if (minTimestampMs !== null && entryMs < minTimestampMs) return false;
        if (maxTimestampMs !== null && entryMs > maxTimestampMs) return false;
      }

      if (!q) return true;
      return (
        entry.id.toLowerCase().includes(q) ||
        entry.actorEmail.toLowerCase().includes(q) ||
        entry.actorUid.toLowerCase().includes(q) ||
        formatRoleLabel(entry.actorRole).toLowerCase().includes(q) ||
        entry.action.toLowerCase().includes(q) ||
        entry.targetType.toLowerCase().includes(q) ||
        entry.targetId.toLowerCase().includes(q) ||
        entry.summary.toLowerCase().includes(q) ||
        OUTCOME_LABELS[entry.outcome].toLowerCase().includes(q)
      );
    });
  }, [
    logs,
    category,
    severityFilter,
    datePreset,
    customFrom,
    customTo,
    dateValidationError,
    search,
  ]);

  const demoCount = useMemo(
    () => filtered.filter((entry) => entry.isDemoData).length,
    [filtered]
  );
  const serverCount = filtered.length - demoCount;

  const hasActiveFilters =
    category !== 'all' ||
    severityFilter !== 'all' ||
    datePreset !== 'all' ||
    search.trim().length > 0;

  const resetAllFilters = () => {
    setCategory('all');
    setSeverityFilter('all');
    setDatePreset('all');
    setCustomFrom('');
    setCustomTo('');
    setSearch('');
  };

  const handleRefresh = async () => {
    if (!onRefreshServerLogs) return;
    setRefreshing(true);
    setLocalError(null);
    try {
      await onRefreshServerLogs();
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Failed to refresh server audit logs.'
      );
    } finally {
      setRefreshing(false);
    }
  };

  const effectiveError = error || localError;
  const showLoading = isLoading || refreshing;

  return (
    <div className="space-y-6">
      {/* Header & Read-Only / Data Source Notice */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="font-display text-xl font-semibold text-white">
              Audit Logs
            </h2>
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
              <Lock className="h-3.5 w-3.5 text-slate-500" />
              <span>Read-only ledger</span>
            </span>
          </div>
          <p className="text-sm text-slate-400">
            Chronological administrative trail covering authentication events, security blocks, user status changes, payment reviews, subscriptions, and coupons.
          </p>
        </div>

        {!isDemoMode && onRefreshServerLogs && (
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-white/10 bg-[#0D1322] px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-blue-500 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Refreshing...' : 'Refresh server logs'}</span>
          </button>
        )}
      </div>

      {/* Explicit Data Origin Banner */}
      <div
        className={`rounded-xl border px-4 py-3 text-xs leading-relaxed ${
          isDemoMode
            ? 'border-amber-500/25 bg-amber-500/[0.06] text-amber-200/90'
            : 'border-white/[0.08] bg-[#0D1322] text-slate-300'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>
            {isDemoMode
              ? 'Demo dataset active: records below are sample and local-preview entries only. Persistent backend audit logging is not connected.'
              : 'Showing server-generated audit entries from the active backend session buffer alongside any labelled demo records.'}
          </span>
          <span className="font-mono text-[11px] tabular-nums text-slate-400">
            {serverCount} server-generated · {demoCount} demo
          </span>
        </div>
      </div>

      {/* Error State Banner */}
      {effectiveError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            <div>
              <p className="font-medium text-red-100">Unable to load live audit logs</p>
              <p className="mt-0.5 text-red-200/80">{effectiveError}</p>
            </div>
          </div>
          {onRefreshServerLogs && !isDemoMode && (
            <button
              type="button"
              onClick={handleRefresh}
              className="rounded-lg border border-red-400/30 px-3 py-1.5 text-xs font-medium text-red-100 transition-colors hover:bg-red-500/20"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {/* Filter Bar: Category Tabs, Search, Severity & Date Range */}
      <section
        aria-label="Audit log filters"
        className="space-y-3 rounded-xl border border-white/[0.08] bg-[#0D1322] p-4"
      >
        {/* Category Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto rounded-lg border border-white/[0.08] bg-[#070B14] p-1">
          {CATEGORIES.map((item) => {
            const count = categoryCounts[item.id] ?? 0;
            const active = category === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setCategory(item.id)}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-blue-500 ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <span>{item.label}</span>
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    active ? 'text-blue-100' : 'text-slate-500'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Search + Severity + Date Range Controls */}
        <div className="grid gap-3 md:grid-cols-12">
          <div className="relative md:col-span-5">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search actor, role, action, target ID, summary..."
              aria-label="Search audit logs"
              className="min-h-[40px] w-full rounded-lg border border-white/10 bg-[#070B14] py-2 pl-9 pr-3 text-sm text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="md:col-span-3">
            <select
              value={severityFilter}
              onChange={(e) =>
                setSeverityFilter(e.target.value as AuditSeverity | 'all')
              }
              aria-label="Filter by severity"
              className="min-h-[40px] w-full rounded-lg border border-white/10 bg-[#070B14] px-3 py-2 text-sm text-slate-200 focus:border-blue-500 focus:outline-none"
            >
              <option value="all">All Severities</option>
              <option value="critical">Critical</option>
              <option value="warning">Warning</option>
              <option value="info">Info</option>
            </select>
          </div>

          <div className="md:col-span-4">
            <div className="relative flex items-center">
              <Calendar className="pointer-events-none absolute left-3 h-4 w-4 text-slate-500" />
              <select
                value={datePreset}
                onChange={(e) => setDatePreset(e.target.value as DatePreset)}
                aria-label="Filter by date range"
                className="min-h-[40px] w-full rounded-lg border border-white/10 bg-[#070B14] py-2 pl-9 pr-3 text-sm text-slate-200 focus:border-blue-500 focus:outline-none"
              >
                <option value="all">All Dates</option>
                <option value="24h">Last 24 Hours</option>
                <option value="7d">Last 7 Days</option>
                <option value="30d">Last 30 Days</option>
                <option value="custom">Custom Date Range</option>
              </select>
            </div>
          </div>
        </div>

        {/* Custom Date Range Pickers */}
        {datePreset === 'custom' && (
          <div className="grid gap-3 border-t border-white/[0.06] pt-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label
                htmlFor="audit-date-from"
                className="mb-1 block text-[11px] font-medium text-slate-400"
              >
                From date
              </label>
              <input
                id="audit-date-from"
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="min-h-[40px] w-full rounded-lg border border-white/10 bg-[#070B14] px-3 py-1.5 font-mono text-xs text-white focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="audit-date-to"
                className="mb-1 block text-[11px] font-medium text-slate-400"
              >
                To date
              </label>
              <input
                id="audit-date-to"
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="min-h-[40px] w-full rounded-lg border border-white/10 bg-[#070B14] px-3 py-1.5 font-mono text-xs text-white focus:border-blue-500 focus:outline-none"
              />
            </div>
            {dateValidationError && (
              <p className="self-end text-xs text-red-400 sm:col-span-2">
                {dateValidationError}
              </p>
            )}
          </div>
        )}

        {/* Active Filter Summary */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3 text-xs text-slate-400">
          <span className="font-mono tabular-nums">
            Showing {filtered.length} of {logs.length} events
          </span>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="font-medium text-blue-400 transition-colors hover:text-blue-300"
            >
              Reset all filters
            </button>
          )}
        </div>
      </section>

      {/* Main Content Container: Loading, Empty, Mobile Stacked Cards, Desktop Table */}
      <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0D1322]">
        {showLoading ? (
          <AuditLoadingSkeleton />
        ) : filtered.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-medium text-slate-200">
              {logs.length === 0
                ? 'No audit records recorded yet'
                : 'No audit events match your filters'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {logs.length === 0
                ? 'Administrative sign-ins, security denials, and verified mutations will appear here.'
                : 'Adjust the category tab, severity, date range, or search query to view records.'}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="mt-4 inline-flex min-h-[40px] items-center rounded-lg border border-white/10 px-4 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-white/5"
              >
                Reset all filters
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Mobile Stacked Log Cards (< md) */}
            <div className="divide-y divide-white/[0.06] md:hidden">
              {filtered.map((entry) => {
                const severity = getAuditSeverity(entry);
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => setSelectedEntry(entry)}
                    className="block w-full p-4 text-left transition-colors hover:bg-white/[0.03] focus-visible:bg-white/[0.04] focus-visible:outline-none"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                          <SeverityText severity={severity} />
                          <span aria-hidden="true">·</span>
                          <span>{CATEGORY_LABELS[entry.category]}</span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              entry.isDemoData ? 'text-amber-300/90' : 'text-blue-300'
                            }
                          >
                            {entry.isDemoData ? 'Demo record' : 'Server-generated'}
                          </span>
                        </div>
                        <p className="truncate font-mono text-xs font-medium text-white">
                          {entry.action}
                        </p>
                      </div>
                      <OutcomeText outcome={entry.outcome} />
                    </div>

                    <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-slate-300">
                      {entry.summary}
                    </p>

                    <div className="mt-3 grid grid-cols-1 gap-1.5 border-t border-white/[0.05] pt-2.5 text-[11px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500">Actor</span>
                        <span className="truncate text-slate-200">
                          {entry.actorEmail} · {formatRoleLabel(entry.actorRole)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500">Target</span>
                        <span className="truncate font-mono text-slate-300">
                          {entry.targetType}: {entry.targetId}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono tabular-nums text-slate-400">
                          {formatDateTime(entry.timestamp)}
                        </span>
                        <span className="inline-flex items-center gap-1 font-medium text-blue-400">
                          Inspect event
                          <ChevronRight className="h-3.5 w-3.5" />
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Desktop Data Table (md+) */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-white/[0.07] text-xs font-medium text-slate-400">
                    <th className="px-6 py-3">Timestamp & Source</th>
                    <th className="px-4 py-3">Event Type & Severity</th>
                    <th className="px-4 py-3">Actor & Role</th>
                    <th className="px-4 py-3">Action & Target</th>
                    <th className="px-4 py-3">Summary</th>
                    <th className="px-6 py-3 text-right">Outcome</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {filtered.map((entry) => {
                    const severity = getAuditSeverity(entry);
                    return (
                      <tr
                        key={entry.id}
                        tabIndex={0}
                        onClick={() => setSelectedEntry(entry)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedEntry(entry);
                          }
                        }}
                        className="cursor-pointer transition-colors hover:bg-white/[0.03] focus-visible:bg-white/[0.04] focus-visible:outline-none"
                      >
                        <td className="px-6 py-3.5 whitespace-nowrap">
                          <div className="font-mono text-xs tabular-nums text-slate-300">
                            {formatDateTime(entry.timestamp)}
                          </div>
                          <div
                            className={`mt-0.5 text-[11px] ${
                              entry.isDemoData ? 'text-amber-300/85' : 'text-blue-300'
                            }`}
                          >
                            {entry.isDemoData ? 'Demo record' : 'Server-generated'}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <div className="text-xs font-medium text-slate-200">
                            {CATEGORY_LABELS[entry.category]}
                          </div>
                          <div className="mt-0.5">
                            <SeverityText severity={severity} />
                          </div>
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <div className="text-xs font-medium text-white">
                            {entry.actorEmail}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500">
                            {formatRoleLabel(entry.actorRole)}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <div className="font-mono text-xs text-slate-200">
                            {entry.action}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                            {entry.targetType}: {entry.targetId}
                          </div>
                        </td>
                        <td className="max-w-xs truncate px-4 py-3.5 text-xs text-slate-400">
                          {entry.summary}
                        </td>
                        <td className="px-6 py-3.5 text-right text-xs font-medium whitespace-nowrap">
                          <OutcomeText outcome={entry.outcome} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Read-Only Event Detail Inspector Drawer */}
      {selectedEntry && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="audit-detail-title"
          onClick={() => setSelectedEntry(null)}
        >
          <div
            className="flex h-full w-full max-w-lg flex-col justify-between border-l border-white/10 bg-[#0D1322] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="overflow-y-auto p-6 space-y-5">
              <div className="flex items-start justify-between gap-4 border-b border-white/[0.07] pb-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <span className="font-mono">{selectedEntry.id}</span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        selectedEntry.isDemoData ? 'text-amber-300' : 'text-blue-300'
                      }
                    >
                      {selectedEntry.isDemoData
                        ? 'Demo record (unconnected)'
                        : 'Server-generated record'}
                    </span>
                  </div>
                  <h3
                    id="audit-detail-title"
                    className="mt-1.5 break-all font-display text-base font-semibold text-white"
                  >
                    {selectedEntry.action}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedEntry(null)}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-white/5 hover:text-white focus-visible:outline-2 focus-visible:outline-blue-500"
                  aria-label="Close audit detail"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 text-xs sm:grid-cols-2">
                <DetailRow
                  label="Event Type"
                  value={CATEGORY_LABELS[selectedEntry.category]}
                />
                <div className="space-y-1 border-b border-white/[0.05] pb-2.5">
                  <span className="text-[11px] text-slate-500">Severity</span>
                  <div>
                    <SeverityText severity={getAuditSeverity(selectedEntry)} />
                  </div>
                </div>
                <DetailRow
                  label="Timestamp"
                  value={formatDateTime(selectedEntry.timestamp)}
                  mono
                />
                <div className="space-y-1 border-b border-white/[0.05] pb-2.5">
                  <span className="text-[11px] text-slate-500">Outcome</span>
                  <div>
                    <OutcomeText outcome={selectedEntry.outcome} />
                  </div>
                </div>
                <DetailRow label="Actor" value={selectedEntry.actorEmail} />
                <DetailRow
                  label="Role"
                  value={formatRoleLabel(selectedEntry.actorRole)}
                />
                <DetailRow label="Actor UID" value={selectedEntry.actorUid} mono />
                <DetailRow
                  label="Target"
                  value={`${selectedEntry.targetType} / ${selectedEntry.targetId}`}
                  mono
                />
              </div>

              <div className="space-y-1.5">
                <span className="text-xs font-medium text-slate-400">Summary</span>
                <p className="text-sm leading-relaxed text-slate-200">
                  {selectedEntry.summary}
                </p>
              </div>

              <div className="space-y-2 border-t border-white/[0.07] pt-4">
                <p className="text-xs font-medium text-slate-300">Event Metadata</p>
                <pre className="overflow-x-auto rounded-lg border border-white/[0.08] bg-[#070B14] p-4 font-mono text-xs text-slate-300">
                  {JSON.stringify(
                    {
                      ...selectedEntry.metadata,
                      recordOrigin: selectedEntry.isDemoData
                        ? 'demo_dataset'
                        : 'server_session_buffer',
                      isoTimestamp: selectedEntry.timestamp,
                    },
                    null,
                    2
                  )}
                </pre>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-white/[0.07] px-6 py-4 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5" />
                <span>Immutable read-only audit record</span>
              </span>
              <button
                type="button"
                onClick={() => setSelectedEntry(null)}
                className="rounded-lg border border-white/10 px-3.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/5"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SeverityText({ severity }: { severity: AuditSeverity }) {
  if (severity === 'critical') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-red-400">
        <ShieldAlert className="h-3 w-3 shrink-0" />
        <span>{getSeverityLabel(severity)}</span>
      </span>
    );
  }
  if (severity === 'warning') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-300">
        <AlertTriangle className="h-3 w-3 shrink-0" />
        <span>{getSeverityLabel(severity)}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400">
      <Info className="h-3 w-3 shrink-0" />
      <span>{getSeverityLabel(severity)}</span>
    </span>
  );
}

function OutcomeText({ outcome }: { outcome: AuditLogEntry['outcome'] }) {
  const color =
    outcome === 'denied'
      ? 'text-red-400'
      : outcome === 'simulated_demo'
      ? 'text-amber-300'
      : outcome === 'pending_backend'
      ? 'text-blue-400'
      : 'text-emerald-400';

  return (
    <span className={`text-xs font-medium whitespace-nowrap ${color}`}>
      {OUTCOME_LABELS[outcome]}
    </span>
  );
}

function DetailRow({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="space-y-1 border-b border-white/[0.05] pb-2.5">
      <span className="text-[11px] text-slate-500">{label}</span>
      <p
        className={`break-words text-slate-200 ${
          mono ? 'font-mono tabular-nums' : ''
        }`}
      >
        {value}
      </p>
    </div>
  );
}

function AuditLoadingSkeleton() {
  const placeholders = [1, 2, 3, 4, 5];
  return (
    <div>
      {/* Mobile skeleton cards */}
      <div className="divide-y divide-white/[0.06] md:hidden">
        {placeholders.map((key) => (
          <div key={key} className="space-y-2.5 p-4 animate-pulse">
            <div className="flex justify-between gap-4">
              <div className="h-3.5 w-32 rounded bg-white/[0.06]" />
              <div className="h-3.5 w-16 rounded bg-white/[0.06]" />
            </div>
            <div className="h-3 w-full rounded bg-white/[0.04]" />
            <div className="h-3 w-2/3 rounded bg-white/[0.04]" />
          </div>
        ))}
      </div>

      {/* Desktop skeleton rows */}
      <div className="hidden divide-y divide-white/[0.05] md:block">
        {placeholders.map((key) => (
          <div
            key={key}
            className="grid grid-cols-6 gap-4 px-6 py-4 animate-pulse"
          >
            <div className="h-4 rounded bg-white/[0.06]" />
            <div className="h-4 rounded bg-white/[0.05]" />
            <div className="h-4 rounded bg-white/[0.06]" />
            <div className="h-4 rounded bg-white/[0.05]" />
            <div className="h-4 rounded bg-white/[0.04]" />
            <div className="h-4 justify-self-end w-16 rounded bg-white/[0.06]" />
          </div>
        ))}
      </div>
    </div>
  );
}
