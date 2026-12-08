import { useMemo, useState } from 'react';
import { Check, Search } from 'lucide-react';
import { formatDateOnly, formatInr, formatNumber } from '../../lib/formatters';
import type { SubscriptionPlan, SubscriptionRecord } from '../../types/admin';
import { ConfirmActionModal } from '../ui/ConfirmActionModal';

interface SubscriptionsViewProps {
  plans: SubscriptionPlan[];
  subscriptions: SubscriptionRecord[];
  initialSearch?: string;
  isDemoMode: boolean;
  canManageSubscriptions: boolean;
  onAdjustSubscription: (
    subscriptionId: string,
    action: string,
    reason: string
  ) => Promise<void>;
}

export function SubscriptionsView({
  plans,
  subscriptions,
  initialSearch = '',
  isDemoMode,
  canManageSubscriptions,
  onAdjustSubscription,
}: SubscriptionsViewProps) {
  const [search, setSearch] = useState(initialSearch);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'expired' | 'cancelled'>('all');
  const [pendingAdjustment, setPendingAdjustment] = useState<{
    sub: SubscriptionRecord;
    action: 'extend_30_days' | 'upgrade_yearly' | 'revoke';
  } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return subscriptions.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (!q) return true;
      return (
        s.userEmail.toLowerCase().includes(q) ||
        s.userName.toLowerCase().includes(q) ||
        s.planName.toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q)
      );
    });
  }, [subscriptions, search, statusFilter]);

  const handleConfirm = async (reason: string) => {
    if (!pendingAdjustment) return;
    setIsSubmitting(true);
    try {
      await onAdjustSubscription(
        pendingAdjustment.sub.id,
        pendingAdjustment.action,
        reason
      );
      setPendingAdjustment(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-display text-xl font-semibold text-white">
          Subscription Management
        </h2>
        <p className="mt-1 text-sm text-slate-400">
          Monitor monthly and yearly study plans, track expirations, and issue server-authorized plan adjustments.
        </p>
      </div>

      {/* Monthly & Yearly Plans */}
      <section className="grid gap-6 md:grid-cols-2">
        {plans.map((plan) => (
          <div
            key={plan.id}
            className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#0D1322] p-6"
          >
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs text-blue-400 capitalize">{plan.interval} plan</p>
                  <h3 className="mt-1 font-display text-lg font-semibold text-white">
                    {plan.name}
                  </h3>
                  <p className="mt-1 text-xs text-slate-400">{plan.targetAudience}</p>
                </div>
                <div className="text-right">
                  <p className="font-display text-2xl font-semibold tabular-nums text-white">
                    {formatInr(plan.priceInr)}
                  </p>
                  <p className="text-xs text-slate-500">
                    per {plan.interval === 'monthly' ? 'month' : 'year'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 border-y border-white/[0.06] py-3 text-xs">
                <div>
                  <span className="text-slate-500">Active subscribers</span>
                  <p className="mt-0.5 font-mono text-sm font-medium tabular-nums text-white">
                    {formatNumber(plan.activeSubscribers)}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Daily AI tutor quota</span>
                  <p className="mt-0.5 font-mono text-sm font-medium tabular-nums text-white">
                    {plan.aiDailyQuota} queries/day
                  </p>
                </div>
              </div>

              <ul className="space-y-2 text-xs text-slate-300">
                {plan.features.map((feat) => (
                  <li key={feat} className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 shrink-0 text-blue-400" />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ))}
      </section>

      {/* Subscription History & Adjustments */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/[0.08] bg-[#0D1322] p-4">
          <div className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-[#070B14] p-1">
            {(['all', 'active', 'expired', 'cancelled'] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                  statusFilter === status
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {status}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search student email or plan..."
              className="w-full rounded-lg border border-white/10 bg-[#070B14] py-2 pl-9 pr-3 text-sm text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0D1322]">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/[0.07] text-xs font-medium text-slate-400">
                  <th className="px-6 py-3">Subscriber</th>
                  <th className="px-4 py-3">Plan</th>
                  <th className="px-4 py-3">Source</th>
                  <th className="px-4 py-3">Start / Expiry</th>
                  <th className="px-4 py-3 text-right">Paid</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-6 py-3 text-right">Adjustments</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {filtered.map((sub) => (
                  <tr key={sub.id} className="transition-colors hover:bg-white/[0.02]">
                    <td className="px-6 py-3.5">
                      <div className="font-medium text-white">{sub.userName}</div>
                      <div className="text-xs text-slate-400">{sub.userEmail}</div>
                    </td>
                    <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                      <div className="text-slate-200">{sub.planName}</div>
                      <div className="text-slate-500 capitalize">{sub.interval}</div>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-400 whitespace-nowrap">
                      {sub.source.replace('_', ' ')}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs tabular-nums text-slate-400 whitespace-nowrap">
                      {formatDateOnly(sub.startedAt)} → {formatDateOnly(sub.expiresAt)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-slate-200 whitespace-nowrap">
                      {formatInr(sub.amountPaidInr)}
                    </td>
                    <td className="px-4 py-3.5 text-xs font-medium capitalize whitespace-nowrap">
                      <span
                        className={
                          sub.status === 'active'
                            ? 'text-emerald-400'
                            : sub.status === 'expired'
                            ? 'text-amber-300'
                            : 'text-red-400'
                        }
                      >
                        {sub.status}
                      </span>
                    </td>
                    <td className="px-6 py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          disabled={!canManageSubscriptions}
                          onClick={() =>
                            setPendingAdjustment({ sub, action: 'extend_30_days' })
                          }
                          className="rounded-md border border-white/10 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-white/5 disabled:opacity-40"
                        >
                          +30d
                        </button>
                        {sub.interval === 'monthly' && (
                          <button
                            type="button"
                            disabled={!canManageSubscriptions}
                            onClick={() =>
                              setPendingAdjustment({ sub, action: 'upgrade_yearly' })
                            }
                            className="rounded-md border border-blue-500/30 px-2.5 py-1 text-xs font-medium text-blue-300 hover:bg-blue-500/10 disabled:opacity-40"
                          >
                            Upgrade
                          </button>
                        )}
                        {sub.status === 'active' && (
                          <button
                            type="button"
                            disabled={!canManageSubscriptions}
                            onClick={() =>
                              setPendingAdjustment({ sub, action: 'revoke' })
                            }
                            className="rounded-md border border-red-500/30 px-2.5 py-1 text-xs font-medium text-red-300 hover:bg-red-500/10 disabled:opacity-40"
                          >
                            Revoke
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <ConfirmActionModal
        open={Boolean(pendingAdjustment)}
        title="Confirm Subscription Adjustment"
        description={
          pendingAdjustment?.action === 'extend_30_days'
            ? 'Extends the selected student subscription expiration by 30 days via a server-authorized mutation.'
            : pendingAdjustment?.action === 'upgrade_yearly'
            ? 'Upgrades this student from a monthly cycle to Oryqen Pro Yearly.'
            : 'Immediately revokes active subscription entitlement for this student.'
        }
        targetLabel={
          pendingAdjustment
            ? `${pendingAdjustment.sub.userEmail} · ${pendingAdjustment.sub.planName}`
            : ''
        }
        confirmLabel="Authorize Adjustment"
        intent={pendingAdjustment?.action === 'revoke' ? 'danger' : 'primary'}
        isDemoMode={isDemoMode}
        isSubmitting={isSubmitting}
        onCancel={() => setPendingAdjustment(null)}
        onConfirm={handleConfirm}
      />
    </div>
  );
}
