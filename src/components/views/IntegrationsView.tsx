import { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Server,
  ShieldAlert,
} from 'lucide-react';
import { formatDateTime, formatRoleLabel } from '../../lib/formatters';
import {
  ROLE_PERMISSIONS,
  type AdminRole,
  type EnvironmentVerificationSnapshot,
  type SecurityStatusResponse,
} from '../../types/admin';

interface IntegrationsViewProps {
  securityStatus: SecurityStatusResponse | null;
  verification: EnvironmentVerificationSnapshot | null;
  statusError: string | null;
  onRefreshStatus: () => Promise<void>;
}

const ENV_VAR_DESCRIPTIONS: Record<string, string> = {
  FIREBASE_PROJECT_ID: 'Existing ORYQEN STUDY AI Firebase project identifier for server ID-token checks.',
  FIREBASE_CLIENT_EMAIL: 'Firebase Admin service-account email for verifying admin Google Sign-In tokens.',
  FIREBASE_PRIVATE_KEY: 'Server-only Firebase Admin private key (never exposed to browser code).',
  ORYQEN_ADMIN_ALLOWLIST: 'Comma-separated list of authorized admin emails (deny-by-default gate).',
  ORYQEN_BACKEND_BASE_URL: 'Base URL of the existing ORYQEN STUDY AI backend bridge for live student/payment data.',
  ORYQEN_BACKEND_SERVICE_TOKEN: 'Server-to-server authorization token for upstream ORYQEN STUDY AI bridge requests.',
  VITE_FIREBASE_API_KEY: 'Public Firebase Web SDK key required for Google Sign-In in the browser.',
  VITE_FIREBASE_AUTH_DOMAIN: 'Firebase Auth domain for the ORYQEN STUDY AI project.',
  VITE_FIREBASE_PROJECT_ID: 'Public Firebase project ID used by the browser Web SDK.',
};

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
  verification,
  statusError,
  onRefreshStatus,
}: IntegrationsViewProps) {
  const [verifying, setVerifying] = useState(false);
  const roles = Object.keys(ROLE_PERMISSIONS) as AdminRole[];

  const handleReverify = async () => {
    setVerifying(true);
    try {
      await onRefreshStatus();
    } finally {
      setVerifying(false);
    }
  };

  const missingServer = securityStatus?.missingServerRequirements ?? [];
  const missingClient = securityStatus?.missingClientRequirements ?? [];
  const totalMissing = missingServer.length + missingClient.length;
  const lastChecked = verification?.checkedAt || securityStatus?.checkedAt || null;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-white">
            Integration & Security Configuration
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Live verification readiness, missing server/client environment items, and RBAC matrix for ORYQEN STUDY AI.
          </p>
        </div>

        <button
          type="button"
          onClick={handleReverify}
          disabled={verifying}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-white/10 bg-[#0D1322] px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-blue-500 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${verifying ? 'animate-spin' : ''}`} />
          <span>{verifying ? 'Re-verifying server...' : 'Re-verify server environment'}</span>
        </button>
      </div>

      {/* Live Endpoint Verification Error */}
      {statusError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            <div>
              <p className="font-medium text-red-100">
                Server environment check failed
              </p>
              <p className="mt-0.5 text-red-200/80">{statusError}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleReverify}
            disabled={verifying}
            className="rounded-lg border border-red-400/30 px-3 py-1.5 text-xs font-medium text-red-100 transition-colors hover:bg-red-500/20 disabled:opacity-50"
          >
            Retry check
          </button>
        </div>
      )}

      {/* Live Server Health & Endpoint Telemetry Summary */}
      <section className="rounded-xl border border-white/[0.08] bg-[#0D1322] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-3.5">
          <div className="flex items-center gap-2 text-xs font-medium text-white">
            <Server className="h-4 w-4 text-blue-400" />
            <span>Live Server Health & Configuration Probe</span>
          </div>
          <span className="font-mono text-[11px] text-slate-400">
            {lastChecked ? `Checked ${formatDateTime(lastChecked)}` : 'Not checked yet'}
          </span>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <ProbeStat
            label="Configuration Endpoint"
            value={verification?.configEndpoint ?? '/api/auth/status'}
            sub={
              verification
                ? `HTTP ${verification.configStatusHttp} · live response`
                : 'Server config check'
            }
            mono
          />
          <ProbeStat
            label="Server Health (/api/health)"
            value={
              verification
                ? verification.healthOk
                  ? `Healthy (HTTP ${verification.healthStatusHttp})`
                  : `Degraded (HTTP ${verification.healthStatusHttp})`
                : securityStatus
                ? 'Online'
                : 'Pending'
            }
            sub={
              verification?.uptimeSeconds !== null && verification?.uptimeSeconds !== undefined
                ? `Uptime ${verification.uptimeSeconds}s`
                : 'Process status'
            }
            tone={verification ? (verification.healthOk ? 'good' : 'warn') : 'neutral'}
          />
          <ProbeStat
            label="Round-Trip Latency"
            value={verification ? `${verification.latencyMs} ms` : '—'}
            sub="Uncached server round-trip"
            mono
          />
          <ProbeStat
            label="Missing Config Items"
            value={securityStatus ? `${totalMissing} missing` : 'Checking...'}
            sub={
              securityStatus
                ? `${missingServer.length} server · ${missingClient.length} client`
                : 'Awaiting response'
            }
            tone={
              securityStatus ? (totalMissing === 0 ? 'good' : 'warn') : 'neutral'
            }
          />
        </div>
      </section>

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
              ? securityStatus.allowlistEntryCount > 0
                ? `${securityStatus.allowlistEntryCount} authorized admin email(s) active in server allowlist.`
                : 'Server allowlist configured (exact count visible after verified admin sign-in).'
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

      {/* Actual Missing Configuration Items Reported by Server */}
      <section className="rounded-xl border border-white/[0.08] bg-[#0D1322] p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold text-white">
              Server-Reported Missing Configuration
            </h3>
            <p className="mt-1 text-xs text-slate-400">
              Reported directly from server environment inspection (key names only — secret values are never exposed).
            </p>
          </div>
          {securityStatus && (
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                totalMissing === 0 ? 'text-emerald-400' : 'text-amber-300'
              }`}
            >
              {totalMissing === 0 ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  All required variables configured
                </>
              ) : (
                <>
                  <ShieldAlert className="h-3.5 w-3.5" />
                  {totalMissing} item{totalMissing === 1 ? '' : 's'} missing
                </>
              )}
            </span>
          )}
        </div>

        {!securityStatus ? (
          <div className="rounded-lg border border-white/[0.06] bg-[#070B14] px-4 py-6 text-center text-xs text-slate-400">
            Inspecting server configuration...
          </div>
        ) : totalMissing === 0 ? (
          <div className="flex items-center gap-2.5 rounded-lg border border-emerald-500/25 bg-emerald-500/[0.06] px-4 py-3 text-xs text-emerald-300">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>
              All required server-side Firebase Admin, allowlist, backend bridge, and client Firebase SDK variables are configured.
            </span>
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            <MissingGroup
              title="Missing Server-Side Variables"
              subtitle="Set these in server environment secrets (never expose to browser)."
              keys={missingServer}
              emptyText="All server-side secrets are configured."
            />
            <MissingGroup
              title="Missing Public Client Variables"
              subtitle="Set these VITE_FIREBASE_* keys for Google Sign-In UI."
              keys={missingClient}
              emptyText="All Firebase web client variables are configured."
            />
          </div>
        )}

        {securityStatus && securityStatus.sessionSecretConfigured === false && (
          <div className="rounded-lg border border-white/[0.07] bg-[#070B14] px-4 py-3 text-xs text-slate-400">
            <span className="font-mono text-slate-200">ORYQEN_SESSION_SECRET</span> is not set — server uses an ephemeral random signing key in memory (sessions clear on restart; configure a 32+ character secret before production deployment).
          </div>
        )}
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

function ProbeStat({
  label,
  value,
  sub,
  mono = false,
  tone = 'neutral',
}: {
  label: string;
  value: string;
  sub: string;
  mono?: boolean;
  tone?: 'good' | 'warn' | 'neutral';
}) {
  const toneClass =
    tone === 'good'
      ? 'text-emerald-400'
      : tone === 'warn'
      ? 'text-amber-300'
      : 'text-white';

  return (
    <div className="rounded-lg border border-white/[0.06] bg-[#070B14] px-3.5 py-3">
      <p className="text-[11px] text-slate-500">{label}</p>
      <p
        className={`mt-1 truncate text-sm font-medium ${toneClass} ${
          mono ? 'font-mono tabular-nums' : ''
        }`}
      >
        {value}
      </p>
      <p className="mt-0.5 text-[11px] text-slate-500">{sub}</p>
    </div>
  );
}

function MissingGroup({
  title,
  subtitle,
  keys,
  emptyText,
}: {
  title: string;
  subtitle: string;
  keys: string[];
  emptyText: string;
}) {
  return (
    <div className="rounded-lg border border-white/[0.07] bg-[#070B14] p-4 space-y-3">
      <div>
        <h4 className="text-xs font-semibold text-white">{title}</h4>
        <p className="mt-0.5 text-[11px] text-slate-400">{subtitle}</p>
      </div>

      {keys.length === 0 ? (
        <div className="flex items-center gap-2 text-xs text-emerald-400">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>{emptyText}</span>
        </div>
      ) : (
        <ul className="space-y-2.5">
          {keys.map((envKey) => (
            <li
              key={envKey}
              className="border-t border-white/[0.05] pt-2.5 first:border-t-0 first:pt-0"
            >
              <div className="flex items-center justify-between gap-2">
                <code className="font-mono text-xs text-amber-300">{envKey}</code>
                <span className="text-[11px] font-medium text-amber-400">Missing</span>
              </div>
              {ENV_VAR_DESCRIPTIONS[envKey] && (
                <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                  {ENV_VAR_DESCRIPTIONS[envKey]}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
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
