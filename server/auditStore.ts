import crypto from 'node:crypto';
import type {
  AdminRole,
  AuditCategory,
  AuditLogEntry,
  AuditSeverity,
} from '../src/types/admin.ts';

const MAX_IN_MEMORY_LOGS = 500;
const serverAuditBuffer: AuditLogEntry[] = [];

export function hashRequestOrigin(rawIp: string | undefined): string {
  if (!rawIp) return 'unknown';
  return crypto.createHash('sha256').update(rawIp).digest('hex').slice(0, 12);
}

export function appendServerAuditLog(params: {
  actorUid: string;
  actorEmail: string;
  actorRole: AdminRole | 'unauthenticated' | 'system';
  category: AuditCategory;
  severity?: AuditSeverity;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  outcome: AuditLogEntry['outcome'];
  metadata?: Record<string, string | number | boolean | null>;
}): AuditLogEntry {
  const entry: AuditLogEntry = {
    id: `srv_aud_${crypto.randomUUID().slice(0, 8)}`,
    timestamp: new Date().toISOString(),
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    actorRole: params.actorRole,
    category: params.category,
    severity: params.severity,
    action: params.action,
    targetType: params.targetType,
    targetId: params.targetId,
    summary: params.summary,
    outcome: params.outcome,
    metadata: params.metadata ?? {},
    isDemoData: false,
  };

  serverAuditBuffer.unshift(entry);
  if (serverAuditBuffer.length > MAX_IN_MEMORY_LOGS) {
    serverAuditBuffer.length = MAX_IN_MEMORY_LOGS;
  }
  return entry;
}

export function listServerAuditLogs(): AuditLogEntry[] {
  return [...serverAuditBuffer];
}
