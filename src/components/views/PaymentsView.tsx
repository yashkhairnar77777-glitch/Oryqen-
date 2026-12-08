import { useMemo, useState } from 'react';
import { CheckCircle2, Clock, Search, XCircle } from 'lucide-react';
import { formatDateTime, formatInr } from '../../lib/formatters';
import type { PaymentDecisionStatus, PaymentRequest } from '../../types/admin';
import { ConfirmActionModal } from '../ui/ConfirmActionModal';

interface PaymentsViewProps {
  payments: PaymentRequest[];
  isDemoMode: boolean;
  canManagePayments: boolean;
  onDecidePayment: (
    paymentId: string,
    decision: Exclude<PaymentDecisionStatus, 'pending'>,
    note: string
  ) => Promise<void>;
}

export function PaymentsView({
  payments,
  isDemoMode,
  canManagePayments,
  onDecidePayment,
}: PaymentsViewProps) {
  const [tab, setTab] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending');
  const [search, setSearch] = useState('');
  const [pendingDecision, setPendingDecision] = useState<{
    payment: PaymentRequest;
    decision: Exclude<PaymentDecisionStatus, 'pending'>;
  } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const counts = useMemo(() => {
    return {
      pending: payments.filter((p) => p.status === 'pending').length,
      approved: payments.filter((p) => p.status === 'approved').length,
      rejected: payments.filter((p) => p.status === 'rejected').length,
      all: payments.length,
    };
  }, [payments]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payments.filter((p) => {
      if (tab !== 'all' && p.status !== tab) return false;
      if (!q) return true;
      return (
        p.referenceId.toLowerCase().includes(q) ||
        p.userEmail.toLowerCase().includes(q) ||
        p.userName.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q)
      );
    });
  }, [payments, tab, search]);

  const handleConfirmDecision = async (note: string) => {
    if (!pendingDecision) return;
    setIsSubmitting(true);
    try {
      await onDecidePayment(
        pendingDecision.payment.id,
        pendingDecision.decision,
        note
      );
      setPendingDecision(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-white">
            Payment Management
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Verify UPI/bank transaction references, review pending requests, and maintain payment history.
          </p>
        </div>
        <span className="text-xs text-amber-300/90">
          Payments are only marked backend-verified after confirmation from the ORYQEN server.
        </span>
      </div>

      {/* Tabs + Search */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/[0.08] bg-[#0D1322] p-4">
        <div
          className="flex flex-wrap items-center gap-1 rounded-lg border border-white/[0.08] bg-[#070B14] p-1"
          role="tablist"
          aria-label="Payment queues"
        >
          {(
            [
              { id: 'pending', label: `Pending (${counts.pending})` },
              { id: 'approved', label: `Approved (${counts.approved})` },
              { id: 'rejected', label: `Rejected (${counts.rejected})` },
              { id: 'all', label: `Full History (${counts.all})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                tab === item.id
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search UTR, reference, email..."
            className="w-full rounded-lg border border-white/10 bg-[#070B14] py-2 pl-9 pr-3 text-sm text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
          />
        </div>
      </div>

      {/* Payments Table */}
      <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0D1322]">
        {filtered.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-medium text-slate-200">
              No payment requests in this view
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Try switching tabs or clearing your UTR reference search.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/[0.07] text-xs font-medium text-slate-400">
                  <th className="px-6 py-3">Reference & Method</th>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3">Plan & Coupon</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Submitted</th>
                  <th className="px-4 py-3">Verification State</th>
                  <th className="px-6 py-3 text-right">Workflow</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {filtered.map((payment) => (
                  <tr key={payment.id} className="transition-colors hover:bg-white/[0.02]">
                    <td className="px-6 py-3.5 whitespace-nowrap">
                      <div className="font-mono text-xs font-medium text-white">
                        {payment.referenceId}
                      </div>
                      <div className="text-xs text-slate-500">
                        {payment.paymentMethod} · {payment.id}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-medium text-slate-100">{payment.userName}</div>
                      <div className="text-xs text-slate-400">{payment.userEmail}</div>
                    </td>
                    <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                      <div className="text-slate-200">{payment.planName}</div>
                      <div className="text-slate-500">
                        {payment.couponCode
                          ? `Coupon ${payment.couponCode} (-${formatInr(payment.discountAppliedInr)})`
                          : 'No coupon'}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-sm font-medium tabular-nums text-white whitespace-nowrap">
                      {formatInr(payment.amountInr)}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs tabular-nums text-slate-400 whitespace-nowrap">
                      {formatDateTime(payment.submittedAt)}
                    </td>
                    <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                      <PaymentStatusCell payment={payment} />
                    </td>
                    <td className="px-6 py-3.5 text-right whitespace-nowrap">
                      {payment.status === 'pending' ? (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={!canManagePayments}
                            onClick={() =>
                              setPendingDecision({ payment, decision: 'approved' })
                            }
                            className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            disabled={!canManagePayments}
                            onClick={() =>
                              setPendingDecision({ payment, decision: 'rejected' })
                            }
                            className="rounded-md border border-red-500/30 px-3 py-1.5 text-xs font-medium text-red-300 transition-colors hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            Reject
                          </button>
                        </div>
                      ) : (
                        <div className="text-xs text-slate-400">
                          <div>{payment.reviewedBy ?? '—'}</div>
                          {payment.reviewNote && (
                            <div className="max-w-[200px] truncate text-[11px] text-slate-500">
                              {payment.reviewNote}
                            </div>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmActionModal
        open={Boolean(pendingDecision)}
        title={
          pendingDecision?.decision === 'approved'
            ? 'Confirm Manual Payment Approval'
            : 'Confirm Payment Rejection'
        }
        description={
          pendingDecision?.decision === 'approved'
            ? 'Approving this request sends a server-authorized settlement confirmation to activate the student subscription. Never approve before matching the UTR/reference against bank records.'
            : 'Rejecting this payment request leaves the student subscription inactive and logs the rejection note.'
        }
        targetLabel={
          pendingDecision
            ? `${pendingDecision.payment.referenceId} · ${formatInr(
                pendingDecision.payment.amountInr
              )} · ${pendingDecision.payment.userEmail}`
            : ''
        }
        confirmLabel={
          pendingDecision?.decision === 'approved'
            ? 'Confirm Approval'
            : 'Confirm Rejection'
        }
        intent={pendingDecision?.decision === 'rejected' ? 'danger' : 'primary'}
        reasonLabel="Settlement verification note (required)"
        reasonPlaceholder="e.g. Verified UTR against HDFC settlement statement..."
        isDemoMode={isDemoMode}
        isSubmitting={isSubmitting}
        onCancel={() => setPendingDecision(null)}
        onConfirm={handleConfirmDecision}
      />
    </div>
  );
}

function PaymentStatusCell({ payment }: { payment: PaymentRequest }) {
  if (payment.status === 'pending') {
    return (
      <div>
        <span className="inline-flex items-center gap-1.5 font-medium text-amber-300">
          <Clock className="h-3.5 w-3.5" />
          Pending Review
        </span>
        <div className="text-[11px] text-slate-500">Unverified</div>
      </div>
    );
  }
  if (payment.status === 'approved') {
    return (
      <div>
        <span className="inline-flex items-center gap-1.5 font-medium text-emerald-400">
          <CheckCircle2 className="h-3.5 w-3.5" />
          Approved
        </span>
        <div className="text-[11px] text-slate-500">
          {payment.backendVerificationState === 'backend_confirmed'
            ? 'Backend confirmed'
            : payment.backendVerificationState === 'awaiting_backend_confirmation'
            ? 'Awaiting backend confirmation'
            : 'Demo sample · unverified'}
        </div>
      </div>
    );
  }
  return (
    <div>
      <span className="inline-flex items-center gap-1.5 font-medium text-red-400">
        <XCircle className="h-3.5 w-3.5" />
        Rejected
      </span>
      <div className="text-[11px] text-slate-500">Recorded</div>
    </div>
  );
}
