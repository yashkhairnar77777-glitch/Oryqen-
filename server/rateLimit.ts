import type { NextFunction, Request, Response } from 'express';
import { appendServerAuditLog, hashRequestOrigin } from './auditStore.ts';

export interface RateLimiterOptions {
  bucketName: string;
  windowMs: number;
  maxRequests: number;
  auditOnLimit?: boolean;
}

interface BucketEntry {
  count: number;
  resetAtMs: number;
}

const MAX_TRACKED_KEYS = 5000;

export function createRateLimiter(options: RateLimiterOptions) {
  const buckets = new Map<string, BucketEntry>();

  const pruneExpired = (nowMs: number) => {
    if (buckets.size < MAX_TRACKED_KEYS) return;
    for (const [key, entry] of buckets.entries()) {
      if (entry.resetAtMs <= nowMs) {
        buckets.delete(key);
      }
    }
    if (buckets.size >= MAX_TRACKED_KEYS) {
      buckets.clear();
    }
  };

  return (req: Request, res: Response, next: NextFunction): void => {
    const nowMs = Date.now();
    pruneExpired(nowMs);

    const rawIp = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${options.bucketName}:${rawIp}`;
    const existing = buckets.get(key);

    let entry: BucketEntry;
    if (!existing || existing.resetAtMs <= nowMs) {
      entry = { count: 1, resetAtMs: nowMs + options.windowMs };
      buckets.set(key, entry);
    } else {
      existing.count += 1;
      entry = existing;
    }

    const remaining = Math.max(0, options.maxRequests - entry.count);
    const resetSeconds = Math.max(1, Math.ceil((entry.resetAtMs - nowMs) / 1000));

    res.setHeader('RateLimit-Limit', String(options.maxRequests));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(resetSeconds));

    if (entry.count > options.maxRequests) {
      res.setHeader('Retry-After', String(resetSeconds));

      if (options.auditOnLimit !== false) {
        appendServerAuditLog({
          actorUid: 'unauthenticated',
          actorEmail: 'rate_limited',
          actorRole: 'unauthenticated',
          category: 'security',
          severity: 'warning',
          action: 'RATE_LIMIT_EXCEEDED',
          targetType: 'rate_limit_bucket',
          targetId: options.bucketName,
          summary: `Blocked request to ${req.originalUrl} after exceeding ${options.maxRequests} requests per ${Math.round(
            options.windowMs / 1000
          )}s.`,
          outcome: 'denied',
          metadata: {
            ipHash: hashRequestOrigin(rawIp),
            bucket: options.bucketName,
            retryAfterSec: resetSeconds,
          },
        });
      }

      res.status(429).json({
        error: 'Too many authentication or admin requests. Please retry later.',
        code: 'RATE_LIMIT_EXCEEDED',
        retryAfterSeconds: resetSeconds,
      });
      return;
    }

    next();
  };
}
