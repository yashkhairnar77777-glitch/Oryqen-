# Security Summary

**Reviewed Files**: 9
**Issues Resolved**: 6

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Admin Bootstrap & Session Trust | `server/auth.ts`, `server/sessionStore.ts` | 442, 47 | Admin sign-in verified Firebase ID tokens once per request without a dedicated bootstrap endpoint issuing server-bound expiring sessions or blocking session reuse on `/api/auth/bootstrap`. | High | Fixed | Added `POST /api/auth/bootstrap` (`requireFirebaseBootstrap`) requiring a fresh verified Firebase ID token, verified email, and server allowlist entry before issuing an HMAC-SHA256 signed `osess.*` server session bounded to <= 1 hour and tracked for revocation. |
| Untrusted Identity Headers & Password Bypasses | `server/auth.ts` | 212 | Client-supplied identity headers (`x-admin-email`, `x-student-email`, `x-admin-role`), password headers (`x-admin-password`, `x-password`), or body fields (`adminEmail`, `password`, `role`) needed explicit server-side rejection across all auth and admin routes. | High | Fixed | Added `createLegacyBypassGuard` to deny legacy password headers (`401 PASSWORD_AUTH_DISABLED`), spoofed identity headers (`403 SPOOFED_IDENTITY_HEADER_REJECTED`), and untrusted auth body fields (`403 UNTRUSTED_AUTH_PAYLOAD_REJECTED`) before any token check runs. |
| Tokens in URL Query Parameters | `server/auth.ts` | 177 | Credentials supplied in URL query strings (`?token=`, `?idToken=`, `?password=`, etc.) could leak into HTTP access logs, proxies, and browser history. | Medium | Fixed | Added `rejectQueryTokens` across all `/api/auth/*` and `/api/admin/*` routes, rejecting credential query parameters with `400 QUERY_TOKEN_FORBIDDEN`. |
| Missing Rate Limiting on Admin Auth | `server/rateLimit.ts`, `server/app.ts` | 18, 39 | Admin authentication endpoints (`bootstrap`, `verify`, `logout`, `status`) and `/api/admin/*` lacked per-IP sliding-window rate limits, leaving them exposed to brute-force or token-flooding attempts. | Medium | Fixed | Added memory-bounded `createRateLimiter` enforcing `RateLimit-*` / `Retry-After` headers and returning `429 RATE_LIMIT_EXCEEDED` with audit logging when thresholds are exceeded. |
| Incomplete `/api/admin/*` Route Coverage | `server/app.ts` | 236, 297 | Admin resource routes (`/api/admin/overview`, `analytics`, `users`, `payments`, `subscriptions`, `coupons`) lacked a unified server gate and explicit permission checks on each route. | High | Fixed | Mounted a mandatory `app.use('/api/admin', adminApiLimiter, rejectQueryTokens, rejectAdminHeadersOnly, guards.requireAdmin)` security gate plus per-route `requirePermission(...)` checks across every `/api/admin/*` endpoint, failing honestly with `501 BACKEND_BRIDGE_NOT_CONFIGURED` until the upstream bridge schema is configured. |
| Unauthenticated Disclosure of Allowlist Count | `server/config.ts`, `server/app.ts` | 72, 120 | Public `GET /api/auth/status` returned `allowlistEntryCount` to unauthenticated callers. | Low | Fixed | Redacted `allowlistEntryCount` to `0` on unauthenticated `GET /api/auth/status` while exposing the internal count only on authenticated `GET /api/admin/config-status`. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Fail-Closed Configuration | `server/auth.ts` | `isSecurityConfigComplete` rejects all `/api/auth/bootstrap`, `/api/auth/verify`, and `/api/admin/*` requests with `503 AUTH_BACKEND_NOT_CONFIGURED` whenever Firebase Admin credentials or `ORYQEN_ADMIN_ALLOWLIST` are missing. |
| Server-Side RBAC & Allowlist Re-Check | `server/auth.ts` | Every `/api/admin/*` request re-checks `cfg.adminAllowlist` and enforces route-level `requirePermission(...)` mappings even for active `osess.*` sessions. |
| Cryptographic Token Verification | `server/auth.ts` | Calls Firebase Admin `auth.verifyIdToken(idToken, true)` with revocation checking enabled, requires `email_verified === true`, and logs all denied access attempts to the audit store. |
| Browser Client Separation | `src/services/adminApi.ts` | Keeps Firebase credentials in Vite client public env only, bootstraps via `POST /api/auth/bootstrap`, and sends only the server-issued `Authorization: Bearer` header on admin API requests. |

## PoC Verification

### Unconfigured or Missing Auth Bypass on Admin Endpoints

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Sign-In / Fail-Closed Verification |
| Impact | High |
| Affected File | `server/auth.ts:511` |
| Test Scenario | `GET /api/admin/payments` sent without an `Authorization` header (and again when Firebase credentials or `ORYQEN_ADMIN_ALLOWLIST` are missing). |

#### How It Was Fixed
Added a mandatory `app.use('/api/admin', ...)` middleware chain in `server/app.ts` backed by `guards.requireAdmin` in `server/auth.ts`, which fails closed (`503`) on missing server config and rejects missing/forged Bearer tokens (`401`).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `GET /api/admin/payments` hits `app.use('/api/admin', ...)` at `server/app.ts:236` | Enters security middleware chain |
| 2 | `guards.requireAdmin` checks `isSecurityConfigComplete(cfg)` at `server/auth.ts:519` and `extractBearerToken(req)` at `server/auth.ts:542` | Returns `503` if unconfigured or `401 MISSING_BEARER_TOKEN` if absent |
| 3 | Request never reaches the route handler | **Handled Safely** |

#### Conclusion
**Fix Verified** - No `/api/admin/*` endpoint can be reached without complete server configuration and a cryptographically verified admin identity or valid server session.

### Spoofed Identity Header & Legacy Password Bypass

#### Summary
| Field | Value |
|---|---|
| Issue Type | Untrusted Client Identity / Legacy Password Header |
| Impact | High |
| Affected File | `server/auth.ts:212` |
| Test Scenario | `POST /api/auth/bootstrap` with body `{"adminEmail":"owner@oryqen.ai","role":"super_admin"}` and `GET /api/admin/payments` with header `x-admin-email: owner@oryqen.ai` or `x-admin-password: secret`. |

#### How It Was Fixed
Implemented `createLegacyBypassGuard` (`server/auth.ts:212`) ahead of auth verification on `/api/auth/bootstrap`, `/api/auth/verify`, `/api/auth/logout`, and `/api/admin/*` to reject legacy password headers, spoofed email/identity headers, and untrusted auth payload fields.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request with `x-admin-email`, `x-student-email`, `x-admin-password`, or `adminEmail` body arrives at `/api/auth/bootstrap` or `/api/admin/*` | Enters `createLegacyBypassGuard` |
| 2 | Guard checks `FORBIDDEN_PASSWORD_HEADERS`, `FORBIDDEN_IDENTITY_HEADERS`, and `FORBIDDEN_AUTH_BODY_FIELDS` at `server/auth.ts:216-289` | Logs critical security audit event and returns `401` or `403` |
| 3 | Client-supplied identity headers and password fields are never evaluated for authorization | **Handled Safely** |

#### Conclusion
**Fix Verified** - Client-supplied identity headers, body fields, and legacy password headers cannot influence or bypass admin authentication.

### Non-Admin Student, Unverified Email, & Session Revocation/Expiry

#### Summary
| Field | Value |
|---|---|
| Issue Type | Insufficient Privilege & Session Lifecycle Checks |
| Impact | High |
| Affected File | `server/auth.ts:349`, `server/sessionStore.ts:155` |
| Test Scenario | Non-admin student Firebase token, allowlisted account with `email_verified: false`, `support_viewer` calling `POST /api/admin/payments/p1/decision`, expired `osess.*` session (>1h), and post-logout session reuse. |

#### How It Was Fixed
`verifyFirebasePrincipal` requires both `decoded.email_verified === true` and `cfg.adminAllowlist.includes(email)`, `requirePermission` enforces role capabilities per route, and `AdminSessionStore.verifySessionToken` checks HMAC signature, revocation state, TTL expiry, and live allowlist membership on every request.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Student or unverified token reaches `verifyFirebasePrincipal` (`server/auth.ts:349-391`) | Denied with `403 EMAIL_NOT_VERIFIED` or `403 NOT_IN_ADMIN_ALLOWLIST` |
| 2 | `support_viewer` reaches `requirePermission('manage_payments')` (`server/auth.ts:677`) | Denied with `403 INSUFFICIENT_ROLE_PERMISSION` |
| 3 | Expired or logged-out `osess.*` token reaches `sessionStore.verifySessionToken` (`server/sessionStore.ts:155-164`) | Denied with `401 SESSION_EXPIRED` or `401 SESSION_REVOKED` |

#### Conclusion
**Fix Verified** - Ordinary students, unverified emails, under-privileged roles, expired sessions, and revoked sessions are deterministically blocked on the server.
