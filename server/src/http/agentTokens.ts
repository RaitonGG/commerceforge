import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppCtx } from '../context.js';
import { now, uid } from '../db/db.js';
import { token, sha256 } from '../security.js';
import { audit } from '../services/audit.js';
import { HttpError } from './errors.js';
import { AGENT_TOKEN_PREFIX, requireRole } from './auth.js';

/** Agent tokens are managed by a person in the browser only (agentPolicy blocks these routes for tokens). */
export function registerAgentTokenRoutes(app: FastifyInstance, ctx: AppCtx) {
  app.get('/api/agent-tokens', async (req) => {
    const a = req.auth!;
    return {
      tokens: ctx.db.all<{ id: string; name: string; prefix: string; can_spend: number; created_at: string; last_used_at: string | null; client_id: string | null }>(
        'SELECT id, name, prefix, can_spend, created_at, last_used_at, client_id FROM api_tokens WHERE user_id = ? AND org_id = ? AND revoked_at IS NULL ORDER BY created_at DESC', a.userId, a.orgId)
        .map(t => ({ id: t.id, name: t.name, prefix: t.prefix, canSpend: !!t.can_spend, createdAt: t.created_at, lastUsedAt: t.last_used_at, connectedApp: !!t.client_id })),
      mcpUrl: `${ctx.cfg.publicUrl}/mcp`,
    };
  });

  app.post('/api/agent-tokens', async (req) => {
    const a = req.auth!;
    const b = z.object({ name: z.string().trim().min(1).max(80), canSpend: z.boolean().default(false) }).parse(req.body ?? {});
    if (b.canSpend) requireRole(req, ['owner', 'admin']);
    const count = ctx.db.get<{ n: number }>('SELECT COUNT(*) n FROM api_tokens WHERE user_id = ? AND org_id = ? AND revoked_at IS NULL', a.userId, a.orgId)!.n;
    if (count >= 20) throw new HttpError(409, 'You have 20 active agent tokens. Revoke one first.');
    const secret = AGENT_TOKEN_PREFIX + token(32);
    const id = uid('tok');
    ctx.db.run('INSERT INTO api_tokens (id, user_id, org_id, name, token_hash, prefix, can_spend, created_at) VALUES (?,?,?,?,?,?,?,?)',
      id, a.userId, a.orgId, b.name, sha256(secret), secret.slice(0, 10), b.canSpend ? 1 : 0, now());
    audit(ctx, { orgId: a.orgId, userId: a.userId, action: "agent_token.created", target: id, meta: { name: b.name, canSpend: b.canSpend } });
    // The secret is returned once and never stored in readable form.
    return { id, token: secret, name: b.name, canSpend: b.canSpend, mcpUrl: `${ctx.cfg.publicUrl}/mcp` };
  });

  app.delete('/api/agent-tokens/:id', async (req) => {
    const a = req.auth!;
    const { id } = req.params as { id: string };
    const r = ctx.db.run('UPDATE api_tokens SET revoked_at = ? WHERE id = ? AND user_id = ? AND org_id = ? AND revoked_at IS NULL', now(), id, a.userId, a.orgId);
    if (!r.changes) throw new HttpError(404, 'Token not found.');
    audit(ctx, { orgId: a.orgId, userId: a.userId, action: "agent_token.revoked", target: id });
    return { ok: true };
  });
}
