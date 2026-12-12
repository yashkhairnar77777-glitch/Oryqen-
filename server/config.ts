import type { AdminRole, SecurityStatusResponse } from '../src/types/admin.ts';

export interface ServerSecurityConfig {
  firebaseProjectId: string;
  firebaseClientEmail: string;
  firebasePrivateKey: string;
  adminAllowlist: string[];
  adminRolesMap: Record<string, AdminRole>;
  backendBaseUrl: string;
  backendServiceToken: string;
  firebaseClientConfigured: boolean;
}

const VALID_ROLES = new Set<AdminRole>([
  'super_admin',
  'operations_admin',
  'finance_admin',
  'support_viewer',
]);

function parseRolesJson(raw: string | undefined): Record<string, AdminRole> {
  if (!raw || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, string>;
    const normalized: Record<string, AdminRole> = {};
    for (const [email, role] of Object.entries(parsed)) {
      if (VALID_ROLES.has(role as AdminRole)) {
        normalized[email.trim().toLowerCase()] = role as AdminRole;
      }
    }
    return normalized;
  } catch {
    return {};
  }
}

export function loadServerSecurityConfig(): ServerSecurityConfig {
  const firebaseProjectId = (process.env.FIREBASE_PROJECT_ID ?? '').trim();
  const firebaseClientEmail = (process.env.FIREBASE_CLIENT_EMAIL ?? '').trim();
  const firebasePrivateKey = (process.env.FIREBASE_PRIVATE_KEY ?? '')
    .replace(/\\n/g, '\n')
    .trim();

  const rawAllowlist = process.env.ORYQEN_ADMIN_ALLOWLIST ?? '';
  const adminAllowlist = rawAllowlist
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0 && entry.includes('@'));

  const adminRolesMap = parseRolesJson(process.env.ORYQEN_ADMIN_ROLES_JSON);
  const backendBaseUrl = (process.env.ORYQEN_BACKEND_BASE_URL ?? '').trim();
  const backendServiceToken = (process.env.ORYQEN_BACKEND_SERVICE_TOKEN ?? '').trim();

  const firebaseClientConfigured = Boolean(
    (process.env.VITE_FIREBASE_API_KEY ?? '').trim() &&
      (process.env.VITE_FIREBASE_AUTH_DOMAIN ?? '').trim() &&
      (process.env.VITE_FIREBASE_PROJECT_ID ?? '').trim()
  );

  return {
    firebaseProjectId,
    firebaseClientEmail,
    firebasePrivateKey,
    adminAllowlist,
    adminRolesMap,
    backendBaseUrl,
    backendServiceToken,
    firebaseClientConfigured,
  };
}

export function getPublicSecurityStatus(
  cfg: ServerSecurityConfig = loadServerSecurityConfig(),
  includeInternalCounts = false
): SecurityStatusResponse {
  const firebaseAdminConfigured = Boolean(
    cfg.firebaseProjectId && cfg.firebaseClientEmail && cfg.firebasePrivateKey
  );
  const allowlistConfigured = cfg.adminAllowlist.length > 0;
  const backendBridgeConfigured = Boolean(cfg.backendBaseUrl && cfg.backendServiceToken);

  const missingServerRequirements: string[] = [];
  if (!cfg.firebaseProjectId) missingServerRequirements.push('FIREBASE_PROJECT_ID');
  if (!cfg.firebaseClientEmail) missingServerRequirements.push('FIREBASE_CLIENT_EMAIL');
  if (!cfg.firebasePrivateKey) missingServerRequirements.push('FIREBASE_PRIVATE_KEY');
  if (!allowlistConfigured) missingServerRequirements.push('ORYQEN_ADMIN_ALLOWLIST');
  if (!cfg.backendBaseUrl) missingServerRequirements.push('ORYQEN_BACKEND_BASE_URL');
  if (!cfg.backendServiceToken) missingServerRequirements.push('ORYQEN_BACKEND_SERVICE_TOKEN');

  const missingClientRequirements: string[] = [];
  if (!(process.env.VITE_FIREBASE_API_KEY ?? '').trim()) {
    missingClientRequirements.push('VITE_FIREBASE_API_KEY');
  }
  if (!(process.env.VITE_FIREBASE_AUTH_DOMAIN ?? '').trim()) {
    missingClientRequirements.push('VITE_FIREBASE_AUTH_DOMAIN');
  }
  if (!(process.env.VITE_FIREBASE_PROJECT_ID ?? '').trim()) {
    missingClientRequirements.push('VITE_FIREBASE_PROJECT_ID');
  }

  const sessionSecretConfigured =
    (process.env.ORYQEN_SESSION_SECRET ?? '').trim().length >= 32;

  return {
    secureModeReady: firebaseAdminConfigured && allowlistConfigured && cfg.firebaseClientConfigured,
    firebaseAdminConfigured,
    allowlistConfigured,
    allowlistEntryCount: includeInternalCounts ? cfg.adminAllowlist.length : 0,
    firebaseClientConfigured: cfg.firebaseClientConfigured,
    backendBridgeConfigured,
    sessionSecretConfigured,
    checkedAt: new Date().toISOString(),
    missingServerRequirements,
    missingClientRequirements,
    studentAppUrl: 'https://oryqenprep.dpdns.org',
    targetRepository: 'yashkhairnar77777-glitch/oryqen-admin',
  };
}
