import type {
  AccountStatus,
  AdminSession,
  AuditLogEntry,
  CouponCode,
  PaymentDecisionStatus,
  SecurityStatusResponse,
} from '../types/admin';

export interface BackendActionResult {
  ok: boolean;
  mode: 'verified_backend' | 'demo_simulation';
  message: string;
  code?: string;
}

async function parseJsonSafe<T>(response: Response): Promise<T | null> {
  try {
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

export async function fetchSecurityStatus(): Promise<SecurityStatusResponse> {
  const res = await fetch('/api/auth/status', {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`Unable to inspect server security configuration (HTTP ${res.status}).`);
  }
  return (await res.json()) as SecurityStatusResponse;
}

export async function verifyAdminTokenOnServer(idToken: string): Promise<AdminSession> {
  const res = await fetch('/api/auth/verify', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
  });

  const payload = await parseJsonSafe<{
    verified?: boolean;
    uid?: string;
    email?: string;
    displayName?: string;
    role?: AdminSession['role'];
    permissions?: AdminSession['permissions'];
    expiresAt?: string | null;
    error?: string;
  }>(res);

  if (!res.ok || !payload?.verified || !payload.uid || !payload.email || !payload.role) {
    throw new Error(
      payload?.error || `Server rejected admin verification (HTTP ${res.status}).`
    );
  }

  return {
    mode: 'verified',
    uid: payload.uid,
    email: payload.email,
    displayName: payload.displayName || payload.email,
    role: payload.role,
    permissions: payload.permissions || [],
    verifiedByBackend: true,
    expiresAt: payload.expiresAt ?? null,
    idToken,
  };
}

export async function logoutFromServer(idToken?: string): Promise<void> {
  if (!idToken) return;
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    });
  } catch {
    // Best-effort server logout revocation
  }
}

export async function fetchServerAuditLogs(idToken: string): Promise<AuditLogEntry[]> {
  const res = await fetch('/api/admin/audit-logs', {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!res.ok) {
    const err = await parseJsonSafe<{ error?: string }>(res);
    throw new Error(err?.error || `Failed to load audit logs (HTTP ${res.status}).`);
  }
  const data = (await res.json()) as { entries: AuditLogEntry[] };
  return data.entries;
}

export async function submitUserStatusChange(
  session: AdminSession,
  uid: string,
  accountStatus: AccountStatus,
  reason: string
): Promise<BackendActionResult> {
  if (session.mode === 'demo_preview') {
    return {
      ok: true,
      mode: 'demo_simulation',
      message: `Demo preview updated only. No live student account (${uid}) was modified.`,
    };
  }

  const res = await fetch(`/api/admin/users/${encodeURIComponent(uid)}/status`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ accountStatus, reason }),
  });

  const body = await parseJsonSafe<{ error?: string; code?: string }>(res);
  if (!res.ok) {
    throw new Error(body?.error || `Action rejected by server (HTTP ${res.status}).`);
  }
  return {
    ok: true,
    mode: 'verified_backend',
    message: 'User status updated via server authorization.',
  };
}

export async function submitPaymentDecision(
  session: AdminSession,
  paymentId: string,
  decision: Exclude<PaymentDecisionStatus, 'pending'>,
  note: string
): Promise<BackendActionResult> {
  if (session.mode === 'demo_preview') {
    return {
      ok: true,
      mode: 'demo_simulation',
      message: `Demo simulation recorded (${decision}). Backend confirmation is required before treating payment ${paymentId} as verified.`,
    };
  }

  const res = await fetch(`/api/admin/payments/${encodeURIComponent(paymentId)}/decision`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ decision, note }),
  });

  const body = await parseJsonSafe<{ error?: string }>(res);
  if (!res.ok) {
    throw new Error(body?.error || `Payment decision rejected (HTTP ${res.status}).`);
  }
  return {
    ok: true,
    mode: 'verified_backend',
    message: `Payment ${paymentId} ${decision} and recorded on backend.`,
  };
}

export async function submitSubscriptionAdjustment(
  session: AdminSession,
  subscriptionId: string,
  action: string,
  reason: string
): Promise<BackendActionResult> {
  if (session.mode === 'demo_preview') {
    return {
      ok: true,
      mode: 'demo_simulation',
      message: `Demo subscription adjustment applied locally only. Live student database unchanged.`,
    };
  }

  const res = await fetch(
    `/api/admin/subscriptions/${encodeURIComponent(subscriptionId)}/adjust`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ action, reason }),
    }
  );

  const body = await parseJsonSafe<{ error?: string }>(res);
  if (!res.ok) {
    throw new Error(body?.error || `Subscription adjustment failed (HTTP ${res.status}).`);
  }
  return {
    ok: true,
    mode: 'verified_backend',
    message: 'Subscription adjustment authorized and saved.',
  };
}

export async function submitCouponMutation(
  session: AdminSession,
  coupon: Omit<CouponCode, 'id' | 'createdAt' | 'updatedBy' | 'usedCount' | 'isDemoData'>
): Promise<BackendActionResult> {
  if (session.mode === 'demo_preview') {
    return {
      ok: true,
      mode: 'demo_simulation',
      message: `Demo coupon ${coupon.code} saved in local preview state only.`,
    };
  }

  const res = await fetch('/api/admin/coupons', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(coupon),
  });

  const body = await parseJsonSafe<{ error?: string }>(res);
  if (!res.ok) {
    throw new Error(body?.error || `Coupon save failed (HTTP ${res.status}).`);
  }
  return {
    ok: true,
    mode: 'verified_backend',
    message: `Coupon ${coupon.code} persisted via server.`,
  };
}
