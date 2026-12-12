export type AdminRole =
  | 'super_admin'
  | 'operations_admin'
  | 'finance_admin'
  | 'support_viewer';

export type AdminPermission =
  | 'view_dashboard'
  | 'view_users'
  | 'manage_users'
  | 'view_payments'
  | 'manage_payments'
  | 'view_subscriptions'
  | 'manage_subscriptions'
  | 'view_coupons'
  | 'manage_coupons'
  | 'view_providers'
  | 'view_api_health'
  | 'view_audit_logs'
  | 'manage_integrations';

export const ROLE_PERMISSIONS: Record<AdminRole, AdminPermission[]> = {
  super_admin: [
    'view_dashboard',
    'view_users',
    'manage_users',
    'view_payments',
    'manage_payments',
    'view_subscriptions',
    'manage_subscriptions',
    'view_coupons',
    'manage_coupons',
    'view_providers',
    'view_api_health',
    'view_audit_logs',
    'manage_integrations',
  ],
  operations_admin: [
    'view_dashboard',
    'view_users',
    'manage_users',
    'view_payments',
    'view_subscriptions',
    'manage_subscriptions',
    'view_coupons',
    'manage_coupons',
    'view_providers',
    'view_api_health',
    'view_audit_logs',
  ],
  finance_admin: [
    'view_dashboard',
    'view_users',
    'view_payments',
    'manage_payments',
    'view_subscriptions',
    'manage_subscriptions',
    'view_coupons',
    'view_api_health',
    'view_audit_logs',
  ],
  support_viewer: [
    'view_dashboard',
    'view_users',
    'view_payments',
    'view_subscriptions',
    'view_coupons',
    'view_providers',
    'view_api_health',
  ],
};

export interface SecurityStatusResponse {
  secureModeReady: boolean;
  firebaseAdminConfigured: boolean;
  allowlistConfigured: boolean;
  allowlistEntryCount: number;
  firebaseClientConfigured: boolean;
  backendBridgeConfigured: boolean;
  sessionSecretConfigured?: boolean;
  checkedAt?: string;
  missingServerRequirements: string[];
  missingClientRequirements: string[];
  studentAppUrl: string;
  targetRepository: string;
}

export interface EnvironmentVerificationSnapshot {
  configEndpoint: '/api/admin/config-status' | '/api/auth/status';
  healthEndpoint: '/api/health';
  healthOk: boolean;
  configStatusHttp: number;
  healthStatusHttp: number;
  latencyMs: number;
  uptimeSeconds: number | null;
  checkedAt: string;
}

export interface AdminSession {
  mode: 'verified' | 'demo_preview';
  uid: string;
  email: string;
  displayName: string;
  role: AdminRole;
  permissions: AdminPermission[];
  verifiedByBackend: boolean;
  expiresAt: string | null;
  idToken?: string;
  sessionToken?: string;
}

export type AccountStatus = 'active' | 'suspended' | 'pending_review';
export type SubscriptionStatus = 'active' | 'expired' | 'trial' | 'none' | 'cancelled';
export type PlanInterval = 'monthly' | 'yearly';

export interface StudentUser {
  uid: string;
  fullName: string;
  email: string;
  phone?: string;
  studentClass: string;
  board: 'CBSE' | 'ICSE' | 'State Board' | 'ISC' | 'NIOS';
  targetExam: string;
  subscriptionStatus: SubscriptionStatus;
  activePlanName: string | null;
  planInterval: PlanInterval | null;
  subscriptionExpiresAt: string | null;
  createdAt: string;
  lastActiveAt: string;
  accountStatus: AccountStatus;
  totalPaymentsInr: number;
  aiRequestsThisMonth: number;
  isDemoData: boolean;
}

export type PaymentDecisionStatus = 'pending' | 'approved' | 'rejected';

export interface PaymentRequest {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  planId: string;
  planName: string;
  interval: PlanInterval;
  amountInr: number;
  discountAppliedInr: number;
  couponCode: string | null;
  paymentMethod: 'UPI Manual' | 'UPI Intent' | 'Bank Transfer' | 'Gateway Order';
  referenceId: string;
  submittedAt: string;
  status: PaymentDecisionStatus;
  backendVerificationState: 'unverified_demo' | 'awaiting_backend_confirmation' | 'backend_confirmed';
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  isDemoData: boolean;
}

export interface SubscriptionPlan {
  id: string;
  name: string;
  interval: PlanInterval;
  priceInr: number;
  activeSubscribers: number;
  aiDailyQuota: number;
  targetAudience: string;
  features: string[];
  isActive: boolean;
}

export interface SubscriptionRecord {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  planId: string;
  planName: string;
  interval: PlanInterval;
  status: 'active' | 'expired' | 'cancelled';
  startedAt: string;
  expiresAt: string;
  amountPaidInr: number;
  source: 'payment_approval' | 'admin_grant' | 'gateway_checkout';
  lastAdjustedBy: string | null;
  isDemoData: boolean;
}

export type DiscountType = 'percentage' | 'fixed_inr';

export interface CouponCode {
  id: string;
  code: string;
  description: string;
  discountType: DiscountType;
  discountValue: number;
  applicableInterval: 'all' | 'monthly' | 'yearly';
  usageLimit: number;
  usedCount: number;
  expiresAt: string;
  isActive: boolean;
  createdAt: string;
  updatedBy: string;
  isDemoData: boolean;
}

export type ProviderHealth = 'operational' | 'degraded' | 'unavailable';

export interface AIProviderMetric {
  id: string;
  name: 'Gemini' | 'Groq' | 'OpenRouter' | 'Anthropic / Fallback';
  primaryModels: string[];
  health: ProviderHealth;
  keyConfiguredStatus: 'configured_on_server' | 'not_configured_in_env';
  requests24h: number;
  errorRatePercent: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  tokensUsed24h: number;
  quotaUtilizationPercent: number | null;
  lastErrorSummary: string | null;
  lastCheckedAt: string;
  isDemoData: boolean;
}

export type AuditCategory =
  | 'auth'
  | 'user'
  | 'payment'
  | 'subscription'
  | 'coupon'
  | 'provider'
  | 'security';

export type AuditSeverity = 'info' | 'warning' | 'critical';

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actorUid: string;
  actorEmail: string;
  actorRole: AdminRole | 'unauthenticated' | 'system';
  category: AuditCategory;
  severity?: AuditSeverity;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  outcome: 'success' | 'denied' | 'simulated_demo' | 'pending_backend';
  metadata: Record<string, string | number | boolean | null>;
  isDemoData: boolean;
}

export type ApiHealthStatus = 'healthy' | 'degraded' | 'unreachable' | 'not_configured';

export interface ApiLatencySample {
  timestamp: string;
  endpoint: string;
  statusCode: number;
  latencyMs: number;
  isError: boolean;
}

export interface ApiEndpointMetric {
  endpoint: string;
  method: string;
  requestCount: number;
  errorCount: number;
  errorRatePercent: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  lastStatusCode: number;
  lastSeenAt: string;
}

export interface UpstreamBackendHealth {
  configured: boolean;
  targetHost: string | null;
  status: ApiHealthStatus;
  httpStatus: number | null;
  latencyMs: number | null;
  requestCount: number | null;
  errorRatePercent: number | null;
  checkedAt: string;
  message: string;
}

export interface ApiHealthSnapshot {
  source: 'server_telemetry' | 'client_probe';
  apiBaseUrl: string;
  collectedAt: string;
  uptimeSeconds: number;
  summary: {
    status: ApiHealthStatus;
    totalRequests: number;
    requestsPerMinute: number;
    errorCount: number;
    errorRatePercent: number;
    avgLatencyMs: number;
    p50LatencyMs: number;
    p95LatencyMs: number;
  };
  endpoints: ApiEndpointMetric[];
  recentSamples: ApiLatencySample[];
  upstream: UpstreamBackendHealth;
}

export type NavSection =
  | 'overview'
  | 'users'
  | 'payments'
  | 'subscriptions'
  | 'coupons'
  | 'providers'
  | 'api-health'
  | 'audit'
  | 'integrations';
