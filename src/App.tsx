import { useCallback, useEffect, useState } from 'react';
import { MotionConfig, motion } from 'motion/react';
import { AuthGate } from './components/auth/AuthGate';
import { AdminShell } from './components/layout/AdminShell';
import { ToastBanner, type ToastMessage } from './components/ui/ToastBanner';
import { AIProvidersView } from './components/views/AIProvidersView';
import { ApiHealthView } from './components/views/ApiHealthView';
import { AuditLogsView } from './components/views/AuditLogsView';
import { CouponsView } from './components/views/CouponsView';
import { IntegrationsView } from './components/views/IntegrationsView';
import { OverviewView } from './components/views/OverviewView';
import { PaymentsView } from './components/views/PaymentsView';
import { SubscriptionsView } from './components/views/SubscriptionsView';
import { UsersView } from './components/views/UsersView';
import {
  DEMO_AI_PROVIDERS,
  DEMO_AUDIT_LOGS,
  DEMO_COUPONS,
  DEMO_PAYMENTS,
  DEMO_PLANS,
  DEMO_SUBSCRIPTIONS,
  DEMO_USERS,
} from './data/demoData';
import {
  signInWithGoogleFirebase,
  signOutFirebase,
  subscribeToFirebaseTokenChanges,
} from './lib/firebaseClient';
import {
  fetchServerAuditLogs,
  getSessionBearerToken,
  logoutFromServer,
  submitCouponMutation,
  submitPaymentDecision,
  submitSubscriptionAdjustment,
  submitUserStatusChange,
  verifyAdminTokenOnServer,
  verifyServerEnvironment,
} from './services/adminApi';
import {
  ROLE_PERMISSIONS,
  type AccountStatus,
  type AdminSession,
  type AuditCategory,
  type AuditLogEntry,
  type CouponCode,
  type EnvironmentVerificationSnapshot,
  type NavSection,
  type PaymentDecisionStatus,
  type PaymentRequest,
  type SecurityStatusResponse,
  type StudentUser,
  type SubscriptionRecord,
} from './types/admin';

export default function App() {
  const [securityStatus, setSecurityStatus] = useState<SecurityStatusResponse | null>(null);
  const [envVerification, setEnvVerification] =
    useState<EnvironmentVerificationSnapshot | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [session, setSession] = useState<AdminSession | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [subscriptionSearchSeed, setSubscriptionSearchSeed] = useState('');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Operational state (populated with clearly labelled demo data until backend bridge connects)
  const [users, setUsers] = useState<StudentUser[]>(DEMO_USERS);
  const [payments, setPayments] = useState<PaymentRequest[]>(DEMO_PAYMENTS);
  const [subscriptions, setSubscriptions] = useState<SubscriptionRecord[]>(DEMO_SUBSCRIPTIONS);
  const [coupons, setCoupons] = useState<CouponCode[]>(DEMO_COUPONS);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(DEMO_AUDIT_LOGS);
  const [auditLogsLoading, setAuditLogsLoading] = useState(false);
  const [auditLogsError, setAuditLogsError] = useState<string | null>(null);

  const pushToast = useCallback(
    (tone: ToastMessage['tone'], title: string, detail?: string) => {
      const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev, { id, tone, title, detail }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 5000);
    },
    []
  );

  const runServerVerification = useCallback(
    async (activeSession?: AdminSession | null, notifyUser = false) => {
      try {
        setStatusError(null);
        const { status, verification } = await verifyServerEnvironment(activeSession);
        setSecurityStatus(status);
        setEnvVerification(verification);

        if (notifyUser) {
          const totalMissing =
            status.missingServerRequirements.length +
            status.missingClientRequirements.length;
          if (totalMissing === 0) {
            pushToast(
              'success',
              'Server environment verified',
              `All required server & client keys are configured (${verification.latencyMs} ms).`
            );
          } else {
            pushToast(
              'info',
              'Server reachable — setup incomplete',
              `Detected ${totalMissing} missing configuration item${totalMissing === 1 ? '' : 's'} via ${verification.configEndpoint}.`
            );
          }
        }
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Unable to reach admin security endpoint.';
        setStatusError(message);
        if (notifyUser) {
          pushToast('error', 'Server verification failed', message);
        }
      }
    },
    [pushToast]
  );

  const loadStatus = useCallback(async () => {
    await runServerVerification(null, false);
  }, [runServerVerification]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  // Keep verified Firebase ID token fresh & handle expiration automatically
  useEffect(() => {
    if (!session || session.mode !== 'verified') return;
    const unsubscribe = subscribeToFirebaseTokenChanges(async (freshToken) => {
      if (!freshToken) {
        setSession(null);
        setAuthError('Your Firebase session expired or was signed out. Please sign in again.');
        return;
      }
      if (freshToken !== session.idToken) {
        try {
          const refreshed = await verifyAdminTokenOnServer(freshToken);
          setSession(refreshed);
        } catch (err) {
          setSession(null);
          setAuthError(
            err instanceof Error ? err.message : 'Session verification expired.'
          );
        }
      }
    });
    return unsubscribe;
  }, [session]);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setIsSigningIn(true);
    try {
      const { idToken } = await signInWithGoogleFirebase();
      const verifiedSession = await verifyAdminTokenOnServer(idToken);
      setSession(verifiedSession);
      setActiveSection('overview');
      pushToast('success', 'Signed in to ORYQEN ADMIN', `Verified as ${verifiedSession.email}`);
      const bearer = getSessionBearerToken(verifiedSession);
      if (verifiedSession.permissions.includes('manage_integrations') && bearer) {
        void runServerVerification(verifiedSession, false);
      }
      try {
        const serverLogs = await fetchServerAuditLogs(bearer);
        if (serverLogs.length > 0) {
          setAuditLogs(serverLogs);
        }
      } catch {
        // Keep current audit logs if bridge is not populated
      }
    } catch (err) {
      await signOutFirebase().catch(() => {});
      setAuthError(
        err instanceof Error ? err.message : 'Google Sign-In verification failed.'
      );
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleEnterDemoPreview = () => {
    setAuthError(null);
    setSession({
      mode: 'demo_preview',
      uid: 'demo_preview_unverified',
      email: 'preview@oryqen-admin.local',
      displayName: 'Demo Preview Operator',
      role: 'super_admin',
      permissions: ROLE_PERMISSIONS.super_admin,
      verifiedByBackend: false,
      expiresAt: null,
    });
    setActiveSection('overview');
    pushToast(
      'info',
      'Entered Demo Preview Mode',
      'Showing clearly labelled sample data. Live backend verification is not connected.'
    );
  };

  const handleLogout = async () => {
    if (session?.mode === 'verified') {
      await logoutFromServer(getSessionBearerToken(session));
      await signOutFirebase().catch(() => {});
    }
    setSession(null);
    setAuthError(null);
    void loadStatus();
  };

  const appendDemoAuditEntry = useCallback(
    (
      category: AuditCategory,
      action: string,
      targetType: string,
      targetId: string,
      summary: string,
      metadata: Record<string, string | number | boolean | null> = {}
    ) => {
      if (!session) return;
      const entry: AuditLogEntry = {
        id: `aud_sim_${Date.now().toString(36)}`,
        timestamp: new Date().toISOString(),
        actorUid: session.uid,
        actorEmail: session.email,
        actorRole: session.role,
        category,
        action,
        targetType,
        targetId,
        summary,
        outcome: session.mode === 'demo_preview' ? 'simulated_demo' : 'success',
        metadata,
        isDemoData: session.mode === 'demo_preview',
      };
      setAuditLogs((prev) => [entry, ...prev]);
    },
    [session]
  );

  const handleChangeAccountStatus = async (
    uid: string,
    nextStatus: AccountStatus,
    reason: string
  ) => {
    if (!session) return;
    try {
      const result = await submitUserStatusChange(session, uid, nextStatus, reason);
      setUsers((prev) =>
        prev.map((u) => (u.uid === uid ? { ...u, accountStatus: nextStatus } : u))
      );
      appendDemoAuditEntry(
        'user',
        nextStatus === 'suspended' ? 'USER_ACCOUNT_SUSPENDED' : 'USER_ACCOUNT_REINSTATED',
        'student_user',
        uid,
        `${nextStatus === 'suspended' ? 'Suspended' : 'Reinstated'} student ${uid}. Reason: ${reason}`,
        { nextStatus }
      );
      pushToast('success', 'Account status updated', result.message);
    } catch (err) {
      pushToast(
        'error',
        'Action blocked by server',
        err instanceof Error ? err.message : 'Unable to update user status.'
      );
      throw err;
    }
  };

  const handleDecidePayment = async (
    paymentId: string,
    decision: Exclude<PaymentDecisionStatus, 'pending'>,
    note: string
  ) => {
    if (!session) return;
    try {
      const result = await submitPaymentDecision(session, paymentId, decision, note);
      setPayments((prev) =>
        prev.map((p) =>
          p.id === paymentId
            ? {
                ...p,
                status: decision,
                backendVerificationState:
                  result.mode === 'verified_backend'
                    ? 'backend_confirmed'
                    : 'unverified_demo',
                reviewedBy: session.email,
                reviewedAt: new Date().toISOString(),
                reviewNote: note,
              }
            : p
        )
      );
      appendDemoAuditEntry(
        'payment',
        decision === 'approved' ? 'PAYMENT_APPROVED' : 'PAYMENT_REJECTED',
        'payment_request',
        paymentId,
        `Marked payment ${paymentId} as ${decision}. Note: ${note}`,
        { decision }
      );
      pushToast('success', `Payment ${decision}`, result.message);
    } catch (err) {
      pushToast(
        'error',
        'Payment action rejected',
        err instanceof Error ? err.message : 'Unable to record payment decision.'
      );
      throw err;
    }
  };

  const handleAdjustSubscription = async (
    subscriptionId: string,
    action: string,
    reason: string
  ) => {
    if (!session) return;
    try {
      const result = await submitSubscriptionAdjustment(
        session,
        subscriptionId,
        action,
        reason
      );
      setSubscriptions((prev) =>
        prev.map((sub) => {
          if (sub.id !== subscriptionId) return sub;
          if (action === 'revoke') {
            return { ...sub, status: 'cancelled', lastAdjustedBy: session.email };
          }
          if (action === 'upgrade_yearly') {
            const nextExp = new Date();
            nextExp.setFullYear(nextExp.getFullYear() + 1);
            return {
              ...sub,
              planId: 'plan_yearly_pro',
              planName: 'Oryqen Pro Yearly',
              interval: 'yearly',
              status: 'active',
              expiresAt: nextExp.toISOString(),
              lastAdjustedBy: session.email,
            };
          }
          const base = new Date(sub.expiresAt);
          const effective = Number.isNaN(base.getTime()) ? new Date() : base;
          effective.setDate(effective.getDate() + 30);
          return {
            ...sub,
            status: 'active',
            expiresAt: effective.toISOString(),
            lastAdjustedBy: session.email,
          };
        })
      );
      appendDemoAuditEntry(
        'subscription',
        'SUBSCRIPTION_ADJUSTED',
        'subscription',
        subscriptionId,
        `Applied ${action} to ${subscriptionId}. Reason: ${reason}`,
        { action }
      );
      pushToast('success', 'Subscription adjusted', result.message);
    } catch (err) {
      pushToast(
        'error',
        'Subscription update failed',
        err instanceof Error ? err.message : 'Unable to adjust subscription.'
      );
      throw err;
    }
  };

  const handleSaveCoupon = async (
    couponInput: Omit<CouponCode, 'id' | 'createdAt' | 'updatedBy' | 'usedCount' | 'isDemoData'>,
    existingId?: string
  ) => {
    if (!session) return;
    try {
      const result = await submitCouponMutation(session, couponInput);
      if (existingId) {
        setCoupons((prev) =>
          prev.map((c) =>
            c.id === existingId
              ? { ...c, ...couponInput, updatedBy: session.email }
              : c
          )
        );
      } else {
        const created: CouponCode = {
          id: `cpn_demo_${Date.now().toString(36)}`,
          ...couponInput,
          usedCount: 0,
          createdAt: new Date().toISOString(),
          updatedBy: session.email,
          isDemoData: session.mode === 'demo_preview',
        };
        setCoupons((prev) => [created, ...prev]);
      }
      appendDemoAuditEntry(
        'coupon',
        existingId ? 'COUPON_UPDATED' : 'COUPON_CREATED',
        'coupon',
        couponInput.code,
        `${existingId ? 'Updated' : 'Created'} coupon ${couponInput.code} (${couponInput.discountType}: ${couponInput.discountValue}).`,
        { isActive: couponInput.isActive }
      );
      pushToast('success', 'Coupon saved', result.message);
    } catch (err) {
      pushToast(
        'error',
        'Coupon save rejected',
        err instanceof Error ? err.message : 'Unable to save coupon.'
      );
      throw err;
    }
  };

  const handleToggleCouponStatus = async (coupon: CouponCode) => {
    await handleSaveCoupon(
      {
        code: coupon.code,
        description: coupon.description,
        discountType: coupon.discountType,
        discountValue: coupon.discountValue,
        applicableInterval: coupon.applicableInterval,
        usageLimit: coupon.usageLimit,
        expiresAt: coupon.expiresAt,
        isActive: !coupon.isActive,
      },
      coupon.id
    );
  };

  const handleRefreshServerLogs = async () => {
    const token = session ? getSessionBearerToken(session) : '';
    if (!token) return;
    setAuditLogsLoading(true);
    setAuditLogsError(null);
    try {
      const entries = await fetchServerAuditLogs(token);
      setAuditLogs(entries);
      pushToast('info', 'Audit logs refreshed', `Loaded ${entries.length} server entries.`);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Server rejected audit log read.';
      setAuditLogsError(message);
      pushToast('error', 'Unable to load audit logs', message);
    } finally {
      setAuditLogsLoading(false);
    }
  };

  const dismissToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  return (
    <MotionConfig reducedMotion="user">
      {!session ? (
        <AuthGate
          securityStatus={securityStatus}
          statusError={statusError}
          isSigningIn={isSigningIn}
          authError={authError}
          onGoogleSignIn={handleGoogleSignIn}
          onEnterDemoPreview={handleEnterDemoPreview}
          onRefreshStatus={loadStatus}
        />
      ) : (
        <AdminShell
          session={session}
          securityStatus={securityStatus}
          activeSection={activeSection}
          pendingPaymentsCount={payments.filter((p) => p.status === 'pending').length}
          onSelectSection={setActiveSection}
          onLogout={handleLogout}
        >
          <motion.div
            key={activeSection}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          >
            {activeSection === 'overview' && (
              <OverviewView
                users={users}
                payments={payments}
                subscriptions={subscriptions}
                auditLogs={auditLogs}
                isDemoMode={session.mode === 'demo_preview'}
                onNavigate={setActiveSection}
              />
            )}

            {activeSection === 'users' && (
              <UsersView
                users={users}
                isDemoMode={session.mode === 'demo_preview'}
                canManageUsers={session.permissions.includes('manage_users')}
                onChangeAccountStatus={handleChangeAccountStatus}
                onJumpToSubscriptions={(email) => {
                  setSubscriptionSearchSeed(email);
                  setActiveSection('subscriptions');
                }}
              />
            )}

            {activeSection === 'payments' && (
              <PaymentsView
                payments={payments}
                isDemoMode={session.mode === 'demo_preview'}
                canManagePayments={session.permissions.includes('manage_payments')}
                onDecidePayment={handleDecidePayment}
              />
            )}

            {activeSection === 'subscriptions' && (
              <SubscriptionsView
                plans={DEMO_PLANS}
                subscriptions={subscriptions}
                initialSearch={subscriptionSearchSeed}
                isDemoMode={session.mode === 'demo_preview'}
                canManageSubscriptions={session.permissions.includes('manage_subscriptions')}
                onAdjustSubscription={handleAdjustSubscription}
              />
            )}

            {activeSection === 'coupons' && (
              <CouponsView
                coupons={coupons}
                isDemoMode={session.mode === 'demo_preview'}
                canManageCoupons={session.permissions.includes('manage_coupons')}
                onSaveCoupon={handleSaveCoupon}
                onToggleCouponStatus={handleToggleCouponStatus}
              />
            )}

            {activeSection === 'providers' && (
              <AIProvidersView
                providers={DEMO_AI_PROVIDERS}
                isDemoMode={session.mode === 'demo_preview'}
              />
            )}

            {activeSection === 'api-health' && (
              <ApiHealthView session={session} />
            )}

            {activeSection === 'audit' && (
              <AuditLogsView
                logs={auditLogs}
                isDemoMode={session.mode === 'demo_preview'}
                isLoading={auditLogsLoading}
                error={auditLogsError}
                onRefreshServerLogs={
                  session.mode === 'verified' ? handleRefreshServerLogs : undefined
                }
              />
            )}

            {activeSection === 'integrations' && (
              <IntegrationsView
                securityStatus={securityStatus}
                verification={envVerification}
                statusError={statusError}
                onRefreshStatus={() => runServerVerification(session, true)}
              />
            )}
          </motion.div>
        </AdminShell>
      )}

      <ToastBanner toasts={toasts} onDismiss={dismissToast} />
    </MotionConfig>
  );
}
