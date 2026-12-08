import { AlertTriangle, CheckCircle2, RefreshCw } from 'lucide-react';
import type { AdminRole, SecurityStatusResponse } from '../../types/admin';
import { ROLE_PERMISSIONS } from '../../types/admin';
import { formatRoleLabel } from '../../lib/formatters';

interface IntegrationsViewProps {
  securityStatus: SecurityStatusResponse | null;
  onRefreshStatus: () => Promise<void>;
}

const REQUIRED_CONTRACT_ITEMS = [
  {
    area: 'Existing Firebase Project Config',
    needed:
      'Service account credentials (FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY) on server + public Web SDK config (VITE_FIREBASE_*) for oryqenprep.dpdns.org.',
  },
  {
    area: 'Admin Allowlist & Custom Claims',
    needed:
      'Authorized admin email list (ORYQEN_ADMIN_ALLOWLIST) and role assignments (ORYQEN_ADMIN_ROLES_JSON) so ordinary student accounts are denied by default.',
  },
  {
    area: 'Student Users & Profiles Schema',
    needed:
      'Confirmed Firestore collection / backend API endpoint returning user profile, class, board, subscription status, and authorized account suspension route.',
  },
  {
    area: 'Manual Payments & Subscriptions Endpoints',
    needed:
      'Confirmed endpoints and payload schemas for listing pending UPI/payment requests, submitting verified approval/rejection, and adjusting monthly/yearly plans.',
  },
  {
    area: 'Coupons, AI Provider Telemetry & Audit Persistence',
    needed:
      'Confirmed schemas for coupon CRUD, server-side Gemini/Groq/OpenRouter usage metrics aggregation, and persistent admin_audit_logs storage.',
  },
];

export function IntegrationsView({
  securityStatus,
  onRefreshStatus,
}: IntegrationsViewProps) {
  const roles = Object.keys(ROLE_PERMISSIONS) as AdminRole[];

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-white">
            Integration & Security Configuration
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Live verification readiness, RBAC permissions matrix, and pending backend contracts for ORYQEN STUDY AI.
          </p>
        </div>

        <button
          type="button"
          onClick={onRefreshStatus}
          className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-[#0D1322] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-white/5"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Re-verify server environment</span>
        </button>
      </div>

      {/* Live Security Readiness */}
      <section className="grid gap-4 md:grid-cols-2">
        <ReadinessItem
          title="Firebase Admin ID-Token Verification"
          configured={Boolean(securityStatus?.firebaseAdminConfigured)}
          detail="Verifies Google Sign-In Firebase ID tokens server-side with revocation checks. Private keys stay strictly in server environment variables."
        />
        <ReadinessItem
          title="Server-Side Admin Allowlist (Deny by Default)"
          configured={Boolean(securityStatus?.allowlistConfigured)}
          detail={
            securityStatus?.allowlistConfigured
              ? `${securityStatus.allowlistEntryCount} authorized admin email(s) active in server allowlist.`
              : 'ORYQEN_ADMIN_ALLOWLIST is currently empty. All admin API requests are rejected by default.'
          }
        />
        <ReadinessItem
          title="Firebase Client Web SDK (Google Sign-In)"
          configured={Boolean(securityStatus?.firebaseClientConfigured)}
          detail="Public browser configuration matching the existing ORYQEN STUDY AI Firebase project."
        />
        <ReadinessItem
          title="Existing ORYQEN STUDY AI Backend Bridge"
          configured={Boolean(securityStatus?.backendBridgeConfigured)}
          detail="Server-to-server bridge URL and token for reading and mutating live student, payment, and provider telemetry records."
        />
      </section>

      {/* Pending Integration Checklist */}
      <section className="rounded-xl border border-white/[0.08] bg-[#0D1322] p-6 space-y-4">
        <div>
          <h3 className="font-display text-base font-semibold text-white">
            Pending Existing-System Details (Read-Only Checklist)
          </h3>
          <p className="mt-1 text-xs text-slate-400">
            No endpoints or database fields are guessed. Provide the verified configuration below before enabling live mutations on oryqenprep.dpdns.org.
          </p>
        </div>

        <div className="divide-y divide-white/[0.06]">
          {REQUIRED_CONTRACT_ITEMS.map((item) => (
            <div key={item.area} className="grid gap-2 py-3.5 sm:grid-cols-12">
              <div className="text-xs font-medium text-white sm:col-span-4">
                {item.area}
              </div>
              <div className="text-xs leading-relaxed text-slate-400 sm:col-span-8">
                {item.needed}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* RBAC Matrix */}
      <section className="rounded-xl border border-white/[0.08] bg-[#0D1322] overflow-hidden">
        <div className="border-b border-white/[0.07] px-6 py-4">
          <h3 className="font-display text-base font-semibold text-white">
            Role-Based Access Control (RBAC) Matrix
          </h3>
          <p className="mt-1 text-xs text-slate-400">
            Enforced server-side via Firebase ID-token verification and ORYQEN_ADMIN_ROLES_JSON.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-white/[0.07] text-slate-400">
                <th className="px-6 py-3">Role</th>
                <th className="px-4 py-3">Users</th>
                <th className="px-4 py-3">Payments</th>
                <th className="px-4 py-3">Subscriptions</th>
                <th className="px-4 py-3">Coupons</th>
                <th className="px-4 py-3">AI Providers</th>
                <th className="px-6 py-3">Audit Logs</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {roles.map((role) => {
                const perms = ROLE_PERMISSIONS[role];
                return (
                  <tr key={role}>
                    <td className="px-6 py-3 font-medium text-white whitespace-nowrap">
                      {formatRoleLabel(role)}
                    </td>
                    <td className="px-4 py-3 text-slate-300">
                      {perms.includes('manage_users') ? 'Read & Write' : 'Read'}
                    </td>
                    <td className="px-4 py-3 text-slate-300">
                      {perms.includes('manage_payments') ? 'Approve & Reject' : 'Read'}
                    </td>
                    <td className="px-4 py-3 text-slate-300">
                      {perms.includes('manage_subscriptions') ? 'Adjust' : 'Read'}
                    </td>
                    <td className="px-4 py-3 text-slate-300">
                      {perms.includes('manage_coupons') ? 'Create & Edit' : 'Read'}
                    </td>
                    <td className="px-4 py-3 text-slate-300">
                      {perms.includes('view_providers') ? 'Monitor' : 'No access'}
                    </td>
                    <td className="px-6 py-3 text-slate-300">
                      {perms.includes('view_audit_logs') ? 'Read' : 'No access'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function ReadinessItem({
  title,
  configured,
  detail,
}: {
  title: string;
  configured: boolean;
  detail: string;
}) {
  return (
    <div className="rounded-xl border border-white/[0.08] bg-[#0D1322] p-5 space-y-2">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-medium text-white">{title}</h3>
        <span
          className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
            configured ? 'text-emerald-400' : 'text-amber-400'
          }`}
        >
          {configured ? (
            <>
              <CheckCircle2 className="h-3.5 w-3.5" />
              Configured
            </>
          ) : (
            <>
              <AlertTriangle className="h-3.5 w-3.5" />
              Setup required
            </>
          )}
        </span>
      </div>
      <p className="text-xs leading-relaxed text-slate-400">{detail}</p>
    </div>
  );
}
