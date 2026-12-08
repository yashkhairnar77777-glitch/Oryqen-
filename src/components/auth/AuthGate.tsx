import { useState } from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { SecurityStatusResponse } from '../../types/admin';

interface AuthGateProps {
  securityStatus: SecurityStatusResponse | null;
  statusError: string | null;
  isSigningIn: boolean;
  authError: string | null;
  onGoogleSignIn: () => Promise<void>;
  onEnterDemoPreview: () => void;
  onRefreshStatus: () => Promise<void>;
}

export function AuthGate({
  securityStatus,
  statusError,
  isSigningIn,
  authError,
  onGoogleSignIn,
  onEnterDemoPreview,
  onRefreshStatus,
}: AuthGateProps) {
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefreshStatus();
    } finally {
      setRefreshing(false);
    }
  };

  const secureReady = Boolean(securityStatus?.secureModeReady);

  return (
    <div className="flex min-h-screen flex-col justify-between bg-[#070B14] px-4 py-10 sm:px-8">
      <div className="mx-auto flex w-full max-w-5xl items-center justify-between border-b border-white/[0.07] pb-5">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-blue-500/30 bg-blue-500/10 text-blue-400">
            <Lock className="h-4 w-4" />
          </div>
          <span className="font-display text-base font-semibold tracking-tight text-white whitespace-nowrap">
            ORYQEN ADMIN
          </span>
        </div>
        <span className="text-xs text-slate-400">
          Private Operations Portal · ORYQEN STUDY AI
        </span>
      </div>

      <main className="mx-auto my-10 grid w-full max-w-5xl gap-8 lg:grid-cols-12 lg:items-start">
        <section className="space-y-6 rounded-xl border border-white/[0.08] bg-[#0D1322] p-6 sm:p-8 lg:col-span-7">
          <div className="space-y-2">
            <p className="text-xs font-medium text-blue-400">
              Restricted Administrative Access
            </p>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-white sm:text-3xl">
              Sign in to ORYQEN ADMIN
            </h1>
            <p className="text-sm leading-relaxed text-slate-400">
              Authentication uses Google Sign-In backed by Firebase Authentication and server-side ID-token verification against an explicit admin allowlist. Student accounts are denied by default.
            </p>
          </div>

          {!secureReady && (
            <div className="space-y-2.5 rounded-lg border border-amber-500/25 bg-amber-500/5 p-4">
              <div className="flex items-center gap-2 text-sm font-medium text-amber-300">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <span>Setup Required — Live Backend Verification Not Configured</span>
              </div>
              <p className="text-xs leading-relaxed text-slate-300">
                Server-side Firebase ID-token verification or the admin allowlist is not configured in environment secrets yet. Live admin sign-in remains locked until verification is active.
              </p>
            </div>
          )}

          {(authError || statusError) && (
            <div className="flex items-start gap-2.5 rounded-lg border border-red-500/30 bg-red-500/10 p-3.5 text-xs text-red-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <span>{authError || statusError}</span>
            </div>
          )}

          <div className="space-y-3 pt-1">
            <button
              type="button"
              onClick={onGoogleSignIn}
              disabled={!secureReady || isSigningIn}
              className="flex w-full items-center justify-center gap-2.5 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-400"
            >
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>
                {isSigningIn
                  ? 'Verifying Firebase ID Token...'
                  : 'Sign in with Google (Firebase Auth)'}
              </span>
            </button>

            <div className="flex items-center gap-3 py-1">
              <div className="h-px flex-1 bg-white/[0.07]" />
              <span className="text-[11px] text-slate-500">or preview interface</span>
              <div className="h-px flex-1 bg-white/[0.07]" />
            </div>

            <button
              type="button"
              onClick={onEnterDemoPreview}
              className="flex w-full items-center justify-between rounded-lg border border-white/10 bg-[#070B14] px-4 py-2.5 text-sm font-medium text-slate-200 transition-colors hover:border-white/20 hover:bg-white/[0.03]"
            >
              <span>Inspect Interface with Clearly Labelled Demo Data</span>
              <ArrowRight className="h-4 w-4 text-slate-400" />
            </button>
            <p className="text-xs leading-relaxed text-slate-500">
              Demo preview runs strictly in local browser memory with sample records. It never bypasses server authentication or touches live student data.
            </p>
          </div>
        </section>

        <aside className="space-y-4 rounded-xl border border-white/[0.08] bg-[#0D1322] p-6 lg:col-span-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-white">
              Server Verification Checklist
            </h2>
            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing}
              className="text-xs font-medium text-blue-400 hover:text-blue-300 disabled:opacity-50"
            >
              {refreshing ? 'Checking...' : 'Re-check'}
            </button>
          </div>

          <div className="divide-y divide-white/[0.06] text-xs">
            <StatusRow
              label="Firebase Admin SDK (ID-token verification)"
              ready={Boolean(securityStatus?.firebaseAdminConfigured)}
            />
            <StatusRow
              label="Server Admin Email Allowlist (Deny-by-default)"
              ready={Boolean(securityStatus?.allowlistConfigured)}
            />
            <StatusRow
              label="Firebase Web Client Config (Google Sign-In)"
              ready={Boolean(securityStatus?.firebaseClientConfigured)}
            />
            <StatusRow
              label="ORYQEN STUDY AI Backend Bridge"
              ready={Boolean(securityStatus?.backendBridgeConfigured)}
            />
          </div>

          {securityStatus &&
            (securityStatus.missingServerRequirements.length > 0 ||
              securityStatus.missingClientRequirements.length > 0) && (
              <div className="space-y-2 border-t border-white/[0.07] pt-4">
                <p className="text-xs font-medium text-slate-300">
                  Missing environment variables:
                </p>
                <div className="flex flex-wrap gap-1.5 font-mono text-[11px] text-slate-400">
                  {[
                    ...securityStatus.missingServerRequirements,
                    ...securityStatus.missingClientRequirements,
                  ].map((envName) => (
                    <span
                      key={envName}
                      className="rounded border border-white/10 bg-[#070B14] px-2 py-0.5"
                    >
                      {envName}
                    </span>
                  ))}
                </div>
              </div>
            )}
        </aside>
      </main>

      <footer className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-4 border-t border-white/[0.07] pt-5 text-xs text-slate-500">
        <span>Student Portal: {securityStatus?.studentAppUrl ?? 'https://oryqenprep.dpdns.org'}</span>
        <span>Repository: {securityStatus?.targetRepository ?? 'yashkhairnar77777-glitch/oryqen-admin'}</span>
      </footer>
    </div>
  );
}

function StatusRow({ label, ready }: { label: string; ready: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 py-3">
      <span className="text-slate-300">{label}</span>
      <span
        className={`inline-flex items-center gap-1.5 font-medium whitespace-nowrap shrink-0 ${
          ready ? 'text-emerald-400' : 'text-amber-400'
        }`}
      >
        {ready ? (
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
  );
}
