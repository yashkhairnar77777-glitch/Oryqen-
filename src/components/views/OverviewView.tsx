import { useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import {
  DEMO_REVENUE_SERIES_MONTHLY,
  DEMO_REVENUE_SERIES_WEEKLY,
} from '../../data/demoData';
import { formatDateTime, formatInr, formatNumber } from '../../lib/formatters';
import type {
  AuditLogEntry,
  NavSection,
  PaymentRequest,
  StudentUser,
  SubscriptionRecord,
} from '../../types/admin';
import { RegistrationsBarChart, RevenueAreaChart } from '../ui/Charts';

interface OverviewViewProps {
  users: StudentUser[];
  payments: PaymentRequest[];
  subscriptions: SubscriptionRecord[];
  auditLogs: AuditLogEntry[];
  isDemoMode: boolean;
  onNavigate: (section: NavSection) => void;
}

export function OverviewView({
  users,
  payments,
  subscriptions,
  auditLogs,
  isDemoMode,
  onNavigate,
}: OverviewViewProps) {
  const [cadence, setCadence] = useState<'monthly' | 'weekly'>('monthly');

  const activeSubsCount = subscriptions.filter((s) => s.status === 'active').length;
  const pendingPayments = payments.filter((p) => p.status === 'pending');
  const confirmedPayments = payments.filter((p) => p.status === 'approved');
  const confirmedRevenue = confirmedPayments.reduce((acc, p) => acc + p.amountInr, 0);

  // Baseline aggregates for realistic overview alongside interactive demo rows
  const totalUsersDisplay = isDemoMode ? 4820 + users.length : users.length;
  const activeSubsDisplay = isDemoMode ? 1429 + activeSubsCount : activeSubsCount;
  const confirmedCountDisplay = isDemoMode
    ? 370 + confirmedPayments.length
    : confirmedPayments.length;
  const monthlyRevenueDisplay = isDemoMode ? 228600 + confirmedRevenue : confirmedRevenue;
  const newRegistrationsDisplay = isDemoMode ? 864 : users.length;

  const series =
    cadence === 'monthly' ? DEMO_REVENUE_SERIES_MONTHLY : DEMO_REVENUE_SERIES_WEEKLY;

  const kpis = [
    {
      label: 'Total registered users',
      value: formatNumber(totalUsersDisplay),
      detail: isDemoMode ? 'Sample baseline · +16.4% vs prior 30d' : 'Verified accounts',
      actionLabel: 'Manage users',
      target: 'users' as NavSection,
    },
    {
      label: 'Active subscriptions',
      value: formatNumber(activeSubsDisplay),
      detail: 'Monthly & yearly passes combined',
      actionLabel: 'View plans',
      target: 'subscriptions' as NavSection,
    },
    {
      label: 'Pending payment requests',
      value: formatNumber(pendingPayments.length),
      detail: 'Manual UPI & bank transfers awaiting review',
      actionLabel: 'Review queue',
      target: 'payments' as NavSection,
      highlightAmber: pendingPayments.length > 0,
    },
    {
      label: 'Confirmed payments',
      value: formatNumber(confirmedCountDisplay),
      detail: isDemoMode ? 'Demo sample reconciled count' : 'Backend verified settlements',
      actionLabel: 'Payment history',
      target: 'payments' as NavSection,
    },
    {
      label: 'Monthly revenue',
      value: formatInr(monthlyRevenueDisplay),
      detail: isDemoMode ? 'Demo gross collections (INR)' : 'Verified INR revenue',
      actionLabel: 'Inspect billing',
      target: 'payments' as NavSection,
    },
    {
      label: 'New registrations (30d)',
      value: formatNumber(newRegistrationsDisplay),
      detail: 'Class 9–12 & competitive prep signups',
      actionLabel: 'Open user directory',
      target: 'users' as NavSection,
    },
  ];

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-white">
            Executive Overview
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Student growth, subscription revenue, payment verification queue, and recent operator activity.
          </p>
        </div>
        <span className="text-xs text-slate-500">
          {isDemoMode ? 'Source: Demo dataset (oryqenprep.dpdns.org not connected)' : 'Source: Connected backend'}
        </span>
      </div>

      {/* KPI Grid */}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {kpis.map((kpi) => (
          <div
            key={kpi.label}
            className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#0D1322] p-5"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-400">{kpi.label}</span>
                {isDemoMode && (
                  <span className="text-[11px] text-slate-500">Demo</span>
                )}
              </div>
              <p
                className={`font-display text-2xl font-semibold tracking-tight tabular-nums ${
                  kpi.highlightAmber ? 'text-amber-300' : 'text-white'
                }`}
              >
                {kpi.value}
              </p>
              <p className="text-xs text-slate-400">{kpi.detail}</p>
            </div>

            <div className="mt-4 border-t border-white/[0.06] pt-3">
              <button
                type="button"
                onClick={() => onNavigate(kpi.target)}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-400 transition-colors hover:text-blue-300"
              >
                <span>{kpi.actionLabel}</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ))}
      </section>

      {/* Charts Row */}
      <section className="grid gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-white/[0.08] bg-[#0D1322] p-6 lg:col-span-7">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-semibold text-white">
                Revenue Overview
              </h3>
              <p className="text-xs text-slate-400">
                Subscription receipts across monthly and yearly student plans
              </p>
            </div>

            <div
              className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-[#070B14] p-1"
              role="group"
              aria-label="Revenue cadence"
            >
              <button
                type="button"
                onClick={() => setCadence('monthly')}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  cadence === 'monthly'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setCadence('weekly')}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  cadence === 'weekly'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Weekly
              </button>
            </div>
          </div>

          <RevenueAreaChart data={series} />
        </div>

        <div className="rounded-xl border border-white/[0.08] bg-[#0D1322] p-6 lg:col-span-5">
          <div className="mb-5">
            <h3 className="font-display text-base font-semibold text-white">
              New Registrations
            </h3>
            <p className="text-xs text-slate-400">
              Verified student accounts onboarded per period
            </p>
          </div>

          <RegistrationsBarChart data={DEMO_REVENUE_SERIES_MONTHLY} />
        </div>
      </section>

      {/* Recent Administrative Activity */}
      <section className="rounded-xl border border-white/[0.08] bg-[#0D1322]">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.07] px-6 py-4">
          <div>
            <h3 className="font-display text-base font-semibold text-white">
              Recent Administrative Activity
            </h3>
            <p className="text-xs text-slate-400">
              Latest security events, payment reviews, and account changes
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('audit')}
            className="text-xs font-medium text-blue-400 hover:text-blue-300 whitespace-nowrap"
          >
            View full audit log
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-white/[0.07] text-xs font-medium text-slate-400">
                <th className="px-6 py-3">Timestamp</th>
                <th className="px-4 py-3">Actor</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Summary</th>
                <th className="px-6 py-3 text-right">Outcome</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {auditLogs.slice(0, 5).map((entry) => (
                <tr key={entry.id} className="transition-colors hover:bg-white/[0.02]">
                  <td className="px-6 py-3 font-mono text-xs tabular-nums text-slate-400 whitespace-nowrap">
                    {formatDateTime(entry.timestamp)}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-200 whitespace-nowrap">
                    {entry.actorEmail}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-300 whitespace-nowrap">
                    {entry.action}
                  </td>
                  <td className="max-w-md truncate px-4 py-3 text-xs text-slate-400">
                    {entry.summary}
                  </td>
                  <td className="px-6 py-3 text-right text-xs font-medium whitespace-nowrap">
                    <span
                      className={
                        entry.outcome === 'denied'
                          ? 'text-red-400'
                          : entry.outcome === 'simulated_demo'
                          ? 'text-amber-300'
                          : 'text-emerald-400'
                      }
                    >
                      {entry.outcome === 'simulated_demo'
                        ? 'Demo simulation'
                        : entry.outcome === 'denied'
                        ? 'Denied'
                        : 'Verified'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
