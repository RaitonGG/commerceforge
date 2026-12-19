import type { AppCtx } from '../context.js';
import { now } from '../db/db.js';
import { redact } from '../security.js';

export function audit(ctx: AppCtx, e: { orgId?: string | null; userId?: string | null; action: string; target?: string | null; meta?: unknown; ip?: string }) {
  ctx.db.run('INSERT INTO audit_events (org_id, user_id, action, target, meta, ip, at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    e.orgId ?? null, e.userId ?? null, e.action, e.target ?? null, JSON.stringify(redact(e.meta ?? {})), e.ip ?? null, now());
}

export function activity(ctx: AppCtx, e: { orgId: string; projectId?: string | null; userId?: string | null; action: string; detail?: Record<string, unknown> }) {
  ctx.db.run('INSERT INTO activity (org_id, project_id, user_id, action, detail, at) VALUES (?, ?, ?, ?, ?, ?)',
    e.orgId, e.projectId ?? null, e.userId ?? null, e.action, JSON.stringify(redact(e.detail ?? {})), now());
}
