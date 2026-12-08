import { useMemo, useState } from 'react';
import { Ban, CheckCircle2, Search, ShieldCheck, UserCheck, X } from 'lucide-react';
import { formatDateOnly, formatDateTime, formatInr, formatNumber } from '../../lib/formatters';
import type { AccountStatus, StudentUser, SubscriptionStatus } from '../../types/admin';
import { ConfirmActionModal } from '../ui/ConfirmActionModal';

interface UsersViewProps {
  users: StudentUser[];
  isDemoMode: boolean;
  canManageUsers: boolean;
  onChangeAccountStatus: (
    uid: string,
    nextStatus: AccountStatus,
    reason: string
  ) => Promise<void>;
  onJumpToSubscriptions: (email: string) => void;
}

export function UsersView({
  users,
  isDemoMode,
  canManageUsers,
  onChangeAccountStatus,
  onJumpToSubscriptions,
}: UsersViewProps) {
  const [search, setSearch] = useState('');
  const [boardFilter, setBoardFilter] = useState<string>('all');
  const [subFilter, setSubFilter] = useState<SubscriptionStatus | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<AccountStatus | 'all'>('all');
  const [selectedUser, setSelectedUser] = useState<StudentUser | null>(null);
  const [pendingAction, setPendingAction] = useState<{
    user: StudentUser;
    nextStatus: AccountStatus;
  } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((user) => {
      if (boardFilter !== 'all' && user.board !== boardFilter) return false;
      if (subFilter !== 'all' && user.subscriptionStatus !== subFilter) return false;
      if (statusFilter !== 'all' && user.accountStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        user.fullName.toLowerCase().includes(q) ||
        user.email.toLowerCase().includes(q) ||
        user.uid.toLowerCase().includes(q) ||
        user.studentClass.toLowerCase().includes(q) ||
        user.targetExam.toLowerCase().includes(q)
      );
    });
  }, [users, search, boardFilter, subFilter, statusFilter]);

  const activeDetailUser = selectedUser
    ? users.find((u) => u.uid === selectedUser.uid) ?? selectedUser
    : null;

  const handleConfirmStatusChange = async (reason: string) => {
    if (!pendingAction) return;
    setIsSubmitting(true);
    try {
      await onChangeAccountStatus(
        pendingAction.user.uid,
        pendingAction.nextStatus,
        reason
      );
      setPendingAction(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-white">
            User Management
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Search student accounts, inspect academic board profiles, and authorize account status updates.
          </p>
        </div>
        <span className="font-mono text-xs tabular-nums text-slate-400">
          Showing {filteredUsers.length} of {users.length} accounts
        </span>
      </div>

      {/* Filters Toolbar */}
      <div className="grid gap-3 rounded-xl border border-white/[0.08] bg-[#0D1322] p-4 md:grid-cols-12">
        <div className="relative md:col-span-5">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, email, UID, or exam..."
            className="w-full rounded-lg border border-white/10 bg-[#070B14] py-2 pl-9 pr-3 text-sm text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
          />
        </div>

        <select
          value={boardFilter}
          onChange={(e) => setBoardFilter(e.target.value)}
          aria-label="Filter by education board"
          className="rounded-lg border border-white/10 bg-[#070B14] px-3 py-2 text-sm text-slate-200 focus:border-blue-500 focus:outline-none md:col-span-2"
        >
          <option value="all">All Boards</option>
          <option value="CBSE">CBSE</option>
          <option value="ICSE">ICSE</option>
          <option value="ISC">ISC</option>
          <option value="State Board">State Board</option>
        </select>

        <select
          value={subFilter}
          onChange={(e) => setSubFilter(e.target.value as SubscriptionStatus | 'all')}
          aria-label="Filter by subscription status"
          className="rounded-lg border border-white/10 bg-[#070B14] px-3 py-2 text-sm text-slate-200 focus:border-blue-500 focus:outline-none md:col-span-3"
        >
          <option value="all">All Subscriptions</option>
          <option value="active">Active Subscription</option>
          <option value="trial">Trial</option>
          <option value="expired">Expired</option>
          <option value="cancelled">Cancelled</option>
          <option value="none">Free / None</option>
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as AccountStatus | 'all')}
          aria-label="Filter by account status"
          className="rounded-lg border border-white/10 bg-[#070B14] px-3 py-2 text-sm text-slate-200 focus:border-blue-500 focus:outline-none md:col-span-2"
        >
          <option value="all">All Statuses</option>
          <option value="active">Active</option>
          <option value="pending_review">Pending Review</option>
          <option value="suspended">Suspended</option>
        </select>
      </div>

      {/* Users Table */}
      <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0D1322]">
        {filteredUsers.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-medium text-slate-200">No matching student accounts</p>
            <p className="mt-1 text-xs text-slate-500">
              Adjust your search query or reset board and subscription filters.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setBoardFilter('all');
                setSubFilter('all');
                setStatusFilter('all');
              }}
              className="mt-4 rounded-lg border border-white/10 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-white/5"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/[0.07] text-xs font-medium text-slate-400">
                  <th className="px-6 py-3">Student</th>
                  <th className="px-4 py-3">Class & Board</th>
                  <th className="px-4 py-3">Subscription</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-4 py-3">Account Status</th>
                  <th className="px-6 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {filteredUsers.map((user) => (
                  <tr
                    key={user.uid}
                    onClick={() => setSelectedUser(user)}
                    className="cursor-pointer transition-colors hover:bg-white/[0.03]"
                  >
                    <td className="px-6 py-3">
                      <div className="font-medium text-white">{user.fullName}</div>
                      <div className="text-xs text-slate-400">{user.email}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-300 whitespace-nowrap">
                      <span>{user.studentClass}</span>
                      <span className="mx-1.5 text-slate-600" aria-hidden="true">·</span>
                      <span>{user.board}</span>
                    </td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap">
                      <div className="font-medium text-slate-200">
                        {user.activePlanName ?? 'Free Tier'}
                      </div>
                      <div className="text-slate-500 capitalize">
                        {user.subscriptionStatus}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-400 whitespace-nowrap">
                      {formatDateOnly(user.createdAt)}
                    </td>
                    <td className="px-4 py-3 text-xs font-medium whitespace-nowrap">
                      <AccountStatusLabel status={user.accountStatus} />
                    </td>
                    <td className="px-6 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedUser(user);
                        }}
                        className="text-xs font-medium text-blue-400 hover:text-blue-300"
                      >
                        Inspect profile
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* User Profile Slide-Over Drawer */}
      {activeDetailUser && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/60 backdrop-blur-xs">
          <div className="flex h-full w-full max-w-lg flex-col justify-between border-l border-white/10 bg-[#0D1322] shadow-2xl">
            <div className="overflow-y-auto p-6 space-y-6">
              <div className="flex items-start justify-between gap-4 border-b border-white/[0.07] pb-4">
                <div>
                  <p className="font-mono text-xs text-slate-500">{activeDetailUser.uid}</p>
                  <h3 className="mt-1 font-display text-lg font-semibold text-white">
                    {activeDetailUser.fullName}
                  </h3>
                  <p className="text-sm text-slate-400">{activeDetailUser.email}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedUser(null)}
                  className="rounded-md p-1.5 text-slate-400 hover:bg-white/5 hover:text-white"
                  aria-label="Close profile drawer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-4 text-xs">
                <DetailField label="Class & Board" value={`${activeDetailUser.studentClass} · ${activeDetailUser.board}`} />
                <DetailField label="Target Exam" value={activeDetailUser.targetExam} />
                <DetailField label="Account Status" value={activeDetailUser.accountStatus.replace('_', ' ')} />
                <DetailField label="Subscription" value={`${activeDetailUser.activePlanName ?? 'None'} (${activeDetailUser.subscriptionStatus})`} />
                <DetailField label="Account Created" value={formatDateTime(activeDetailUser.createdAt)} mono />
                <DetailField label="Last Active" value={formatDateTime(activeDetailUser.lastActiveAt)} mono />
                <DetailField label="Plan Expiry" value={formatDateOnly(activeDetailUser.subscriptionExpiresAt)} mono />
                <DetailField label="Lifetime Spend" value={formatInr(activeDetailUser.totalPaymentsInr)} mono />
                <DetailField label="AI Queries (30d)" value={formatNumber(activeDetailUser.aiRequestsThisMonth)} mono />
                <DetailField label="Data Source" value={activeDetailUser.isDemoData ? 'Demo Record' : 'Live Firebase'} />
              </div>

              <div className="space-y-3 border-t border-white/[0.07] pt-5">
                <p className="text-xs font-medium text-slate-300">
                  Authorized Administrative Actions
                </p>

                <div className="flex flex-wrap gap-3">
                  {activeDetailUser.accountStatus !== 'suspended' ? (
                    <button
                      type="button"
                      disabled={!canManageUsers}
                      onClick={() =>
                        setPendingAction({
                          user: activeDetailUser,
                          nextStatus: 'suspended',
                        })
                      }
                      className="inline-flex items-center gap-2 rounded-lg bg-red-600/90 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Ban className="h-3.5 w-3.5" />
                      <span>Suspend Account</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!canManageUsers}
                      onClick={() =>
                        setPendingAction({
                          user: activeDetailUser,
                          nextStatus: 'active',
                        })
                      }
                      className="inline-flex items-center gap-2 rounded-lg bg-emerald-600/90 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      <span>Reinstate Account</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onJumpToSubscriptions(activeDetailUser.email)}
                    className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-4 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-white/5"
                  >
                    <ShieldCheck className="h-3.5 w-3.5 text-blue-400" />
                    <span>Manage Subscription</span>
                  </button>
                </div>

                {!canManageUsers && (
                  <p className="text-xs text-slate-500">
                    Your current role is read-only for user mutations.
                  </p>
                )}
              </div>
            </div>

            <div className="border-t border-white/[0.07] px-6 py-4 text-xs text-slate-500">
              All account status changes require confirmation and server authorization.
            </div>
          </div>
        </div>
      )}

      <ConfirmActionModal
        open={Boolean(pendingAction)}
        title={
          pendingAction?.nextStatus === 'suspended'
            ? 'Confirm Student Account Suspension'
            : 'Confirm Account Reinstatement'
        }
        description={
          pendingAction?.nextStatus === 'suspended'
            ? 'Suspending this account revokes portal access on ORYQEN STUDY AI. This requires a documented audit reason and server authorization.'
            : 'Reinstating this account restores student sign-in access. Provide an audit reason for the administrative log.'
        }
        targetLabel={
          pendingAction
            ? `${pendingAction.user.fullName} (${pendingAction.user.uid})`
            : ''
        }
        confirmLabel={
          pendingAction?.nextStatus === 'suspended'
            ? 'Authorize Suspension'
            : 'Authorize Reinstatement'
        }
        intent={pendingAction?.nextStatus === 'suspended' ? 'danger' : 'primary'}
        isDemoMode={isDemoMode}
        isSubmitting={isSubmitting}
        onCancel={() => setPendingAction(null)}
        onConfirm={handleConfirmStatusChange}
      />
    </div>
  );
}

function AccountStatusLabel({ status }: { status: AccountStatus }) {
  if (status === 'active') {
    return (
      <span className="inline-flex items-center gap-1.5 text-emerald-400">
        <CheckCircle2 className="h-3.5 w-3.5" />
        Active
      </span>
    );
  }
  if (status === 'suspended') {
    return (
      <span className="inline-flex items-center gap-1.5 text-red-400">
        <Ban className="h-3.5 w-3.5" />
        Suspended
      </span>
    );
  }
  return <span className="text-amber-300">Pending Review</span>;
}

function DetailField({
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
      <p className="text-[11px] text-slate-500">{label}</p>
      <p className={`text-slate-100 ${mono ? 'font-mono tabular-nums' : 'capitalize'}`}>
        {value}
      </p>
    </div>
  );
}
