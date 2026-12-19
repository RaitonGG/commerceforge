import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AppCtx } from '../context.js';
import { now, uid, json } from '../db/db.js';
import { hashPassword, verifyPassword, token, sha256 } from '../security.js';
import { audit } from '../services/audit.js';
import { HttpError } from './errors.js';
import { rmSync } from 'node:fs';
import { resolve } from 'node:path';

export type Role = 'owner' | 'admin' | 'member';
export interface AuthInfo { userId: string; orgId: string; role: Role; email: string; name: string; isInstanceAdmin: boolean; csrf: string;
  /** Set when the request was signed with an agent token (MCP or API) instead of a browser session. */
  agent?: { tokenId: string; canSpend: boolean };
}

declare module 'fastify' {
  interface FastifyRequest { auth?: AuthInfo; }
}

const SESSION_DAYS = 30;
export const COOKIE = 'cf_session';

/** Simple fixed-window limiter for auth endpoints (per IP + key). */
const hits = new Map<string, { n: number; reset: number }>();
export function rateLimit(key: string, max: number, windowMs: number) {
  const t = Date.now();
  if (hits.size > 10_000) for (const [k, v] of hits) if (v.reset < t) hits.delete(k); // drop expired buckets
  const h = hits.get(key);
  if (!h || h.reset < t) { hits.set(key, { n: 1, reset: t + windowMs }); return; }
  h.n++;
  if (h.n > max) throw new HttpError(429, 'Too many attempts. Wait a few minutes and try again.');
}

export function createSession(ctx: AppCtx, reply: FastifyReply, userId: string, orgId: string) {
  const id = token(32);
  const csrf = token(24);
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  ctx.db.run('INSERT INTO sessions (id_hash, user_id, org_id, csrf, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)', sha256(id), userId, orgId, csrf, expires.toISOString(), now());
  reply.setCookie(COOKIE, id, { httpOnly: true, sameSite: 'lax', secure: ctx.cfg.publicUrl.startsWith('https://'), path: '/', expires });
  return csrf;
}

export const AGENT_TOKEN_PREFIX = 'cfa_';

/** Agent tokens: `Authorization: Bearer cfa_…`. Bound to one user in one workspace, with that member's role. */
export function loadAgentAuth(ctx: AppCtx, header: string | undefined): AuthInfo | undefined {
  const m = header?.match(/^Bearer\s+(cfa_[A-Za-z0-9_-]{20,200})$/);
  if (!m) return undefined;
  const row = ctx.db.get<{ id: string; user_id: string; org_id: string; can_spend: number; role: Role; email: string; name: string; is_instance_admin: number }>(
    `SELECT t.id, t.user_id, t.org_id, t.can_spend, m.role, u.email, u.name, u.is_instance_admin
     FROM api_tokens t JOIN users u ON u.id = t.user_id JOIN memberships m ON m.user_id = t.user_id AND m.org_id = t.org_id
     WHERE t.token_hash = ? AND t.revoked_at IS NULL`, sha256(m[1]));
  if (!row) return undefined;
  ctx.db.run('UPDATE api_tokens SET last_used_at = ? WHERE id = ?', now(), row.id);
  return { userId: row.user_id, orgId: row.org_id, role: row.role, email: row.email, name: row.name, isInstanceAdmin: !!row.is_instance_admin, csrf: '', agent: { tokenId: row.id, canSpend: !!row.can_spend } };
}

export function loadAuth(ctx: AppCtx, req: FastifyRequest): AuthInfo | undefined {
  if (req.headers.authorization) return loadAgentAuth(ctx, req.headers.authorization);
  const raw = req.cookies?.[COOKIE];
  if (!raw) return undefined;
  const row = ctx.db.get<{ user_id: string; org_id: string; csrf: string; expires_at: string; role: Role; email: string; name: string; is_instance_admin: number }>(
    `SELECT s.user_id, s.org_id, s.csrf, s.expires_at, m.role, u.email, u.name, u.is_instance_admin
     FROM sessions s JOIN users u ON u.id = s.user_id JOIN memberships m ON m.user_id = s.user_id AND m.org_id = s.org_id
     WHERE s.id_hash = ?`, sha256(raw));
  if (!row || row.expires_at < now()) return undefined;
  return { userId: row.user_id, orgId: row.org_id, role: row.role, email: row.email, name: row.name, isInstanceAdmin: !!row.is_instance_admin, csrf: row.csrf };
}

export function requireRole(req: FastifyRequest, roles: Role[]) {
  if (!req.auth) throw new HttpError(401, 'Sign in to continue.');
  if (!roles.includes(req.auth.role)) throw new HttpError(403, 'Your role does not allow this action.');
}

export function requireInstanceAdmin(req: FastifyRequest) {
  if (!req.auth?.isInstanceAdmin) throw new HttpError(403, 'Only the instance administrator can change this.');
}

const SignUp = z.object({
  email: z.string().email().max(200),
  password: z.string().min(10, 'Use at least 10 characters.').max(200),
  name: z.string().trim().min(1).max(100),
  orgName: z.string().trim().max(100).optional(),
});
const SignIn = z.object({ email: z.string().email().max(200), password: z.string().min(1).max(200) });

export function registerAuthRoutes(app: FastifyInstance, ctx: AppCtx) {
  app.get('/api/auth/me', async req => {
    if (!req.auth) return { user: null, setup: ctx.db.get<{ n: number }>('SELECT COUNT(*) n FROM users')!.n === 0, allowSignup: ctx.cfg.allowSignup };
    const org = ctx.db.get<{ id: string; name: string; plan_id: string | null; settings: string }>('SELECT id, name, plan_id, settings FROM orgs WHERE id = ?', req.auth.orgId)!;
    const prefs = json(ctx.db.get<{ prefs: string }>('SELECT prefs FROM users WHERE id = ?', req.auth.userId)?.prefs, {});
    const orgs = ctx.db.all<{ id: string; name: string; role: Role }>('SELECT o.id, o.name, m.role FROM memberships m JOIN orgs o ON o.id = m.org_id WHERE m.user_id = ? ORDER BY o.created_at', req.auth.userId);
    return {
      user: { id: req.auth.userId, email: req.auth.email, name: req.auth.name, role: req.auth.role, isInstanceAdmin: req.auth.isInstanceAdmin, prefs },
      org: { id: org.id, name: org.name, planId: org.plan_id, settings: json(org.settings, {}) },
      orgs, csrf: req.auth.csrf, mode: ctx.cfg.mode, sampleMode: ctx.cfg.sampleMode,
    };
  });

  app.post('/api/auth/signup', async (req, reply) => {
    rateLimit(`signup:${req.ip}`, 10, 15 * 60_000);
    const body = SignUp.parse(req.body);
    const first = ctx.db.get<{ n: number }>('SELECT COUNT(*) n FROM users')!.n === 0;
    if (!first && !ctx.cfg.allowSignup) throw new HttpError(403, 'Sign-up is closed on this instance. Ask the administrator for an account.');
    if (ctx.db.get('SELECT 1 FROM users WHERE email = ?', body.email)) throw new HttpError(409, 'An account with this email already exists.');
    const userId = uid('usr'), orgId = uid('org'), t = now();
    const hash = await hashPassword(body.password);
    ctx.db.tx(() => {
      ctx.db.run('INSERT INTO users (id, email, name, password_hash, is_instance_admin, created_at) VALUES (?, ?, ?, ?, ?, ?)', userId, body.email, body.name, hash, first ? 1 : 0, t);
      ctx.db.run('INSERT INTO orgs (id, name, plan_id, created_at) VALUES (?, ?, ?, ?)', orgId, body.orgName || `${body.name.split(' ')[0]}’s workspace`, null, t);
      ctx.db.run('INSERT INTO memberships (user_id, org_id, role, created_at) VALUES (?, ?, ?, ?)', userId, orgId, 'owner', t);
    });
    audit(ctx, { orgId, userId, action: 'auth.signup', ip: req.ip });
    const csrf = createSession(ctx, reply, userId, orgId);
    return { ok: true, csrf };
  });

  app.post('/api/auth/signin', async (req, reply) => {
    const body = SignIn.parse(req.body);
    rateLimit(`signin:${req.ip}`, 20, 15 * 60_000);
    // Failed attempts per account and client: a stranger elsewhere cannot lock the owner out,
    // and successful sign-ins never count.
    const failKey = `signin-fail:${body.email.toLowerCase()}:${req.ip}`;
    const prior = hits.get(failKey);
    if (prior && prior.reset > Date.now() && prior.n >= 8) throw new HttpError(429, 'Too many failed attempts. Wait a few minutes and try again.');
    const user = ctx.db.get<{ id: string; password_hash: string }>('SELECT id, password_hash FROM users WHERE email = ?', body.email);
    // Verify against a dummy hash when the user is unknown so timing does not reveal accounts.
    const ok = await verifyPassword(body.password, user?.password_hash ?? 'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=');
    if (!user || !ok) {
      audit(ctx, { action: 'auth.signin_failed', target: body.email.toLowerCase(), ip: req.ip });
      try { rateLimit(failKey, 1_000_000, 15 * 60_000); } catch { /* counting only */ }
      throw new HttpError(401, 'Email or password is incorrect.');
    }
    const m = ctx.db.get<{ org_id: string }>('SELECT org_id FROM memberships WHERE user_id = ? ORDER BY created_at LIMIT 1', user.id);
    if (!m) throw new HttpError(403, 'This account has no workspace.');
    const csrf = createSession(ctx, reply, user.id, m.org_id);
    audit(ctx, { orgId: m.org_id, userId: user.id, action: 'auth.signin', ip: req.ip });
    return { ok: true, csrf };
  });

  app.post('/api/auth/signout', async (req, reply) => {
    const raw = req.cookies?.[COOKIE];
    if (raw) ctx.db.run('DELETE FROM sessions WHERE id_hash = ?', sha256(raw));
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });

  app.post('/api/auth/switch-org', async (req) => {
    if (!req.auth) throw new HttpError(401, 'Sign in to continue.');
    const { orgId } = z.object({ orgId: z.string() }).parse(req.body);
    if (!ctx.db.get('SELECT 1 FROM memberships WHERE user_id = ? AND org_id = ?', req.auth.userId, orgId)) throw new HttpError(404, 'Workspace not found.');
    ctx.db.run('UPDATE sessions SET org_id = ? WHERE id_hash = ?', orgId, sha256(req.cookies[COOKIE]!));
    return { ok: true };
  });

  /**
   * Delete my account. Workspaces where I am the only member are deleted with all their
   * projects, files and stored credentials. Refused while any of those workspaces has a
   * campaign that may be running on an ad platform, or when I own a workspace others share.
   */
  app.post('/api/account/delete', async (req, reply) => {
    if (!req.auth) throw new HttpError(401, 'Sign in to continue.');
    const { password, confirm } = z.object({ password: z.string(), confirm: z.literal('DELETE') }).parse(req.body);
    const userId = req.auth.userId;
    const u = ctx.db.get<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', userId)!;
    if (!(await verifyPassword(password, u.password_hash))) throw new HttpError(400, 'Your password is incorrect.');
    const orgs = ctx.db.all<{ org_id: string; role: string; members: number }>(`SELECT m.org_id, m.role, (SELECT COUNT(*) FROM memberships x WHERE x.org_id = m.org_id) members FROM memberships m WHERE m.user_id = ?`, userId);
    const shared = orgs.filter(o => o.members > 1 && o.role === 'owner');
    if (shared.length) throw new HttpError(409, 'You own a workspace other people use. Make someone else the owner in Settings, Members, then delete your account.', 'owner_of_shared');
    const solo = orgs.filter(o => o.members === 1).map(o => o.org_id);
    for (const o of solo) {
      const live = ctx.db.get<{ n: number }>(`SELECT COUNT(*) n FROM campaigns WHERE org_id = ? AND json_extract(state, '$.status') IN ('published','publishing','paused')`, o)!.n;
      if (live) throw new HttpError(409, 'A campaign in your workspace may still exist on an ad platform. Stop and delete it there and in CommerceForge first.', 'live_campaign');
    }
    ctx.db.tx(() => {
      for (const o of solo) ctx.db.run('DELETE FROM orgs WHERE id = ?', o);
      ctx.db.run('DELETE FROM users WHERE id = ?', userId);
    });
    for (const o of solo) { try { rmSync(resolve(ctx.cfg.dataDir, 'assets', o), { recursive: true, force: true }); } catch { /* already gone */ } }
    audit(ctx, { action: 'account.deleted', target: userId, meta: { workspacesDeleted: solo.length }, ip: req.ip });
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true, workspacesDeleted: solo.length };
  });

  app.post('/api/auth/password', async (req) => {
    if (!req.auth) throw new HttpError(401, 'Sign in to continue.');
    const { current, next } = z.object({ current: z.string(), next: z.string().min(10).max(200) }).parse(req.body);
    const u = ctx.db.get<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', req.auth.userId)!;
    if (!(await verifyPassword(current, u.password_hash))) throw new HttpError(400, 'Your current password is incorrect.');
    ctx.db.run('UPDATE users SET password_hash = ? WHERE id = ?', await hashPassword(next), req.auth.userId);
    ctx.db.run('DELETE FROM sessions WHERE user_id = ? AND id_hash != ?', req.auth.userId, sha256(req.cookies[COOKIE]!));
    audit(ctx, { orgId: req.auth.orgId, userId: req.auth.userId, action: 'auth.password_changed', ip: req.ip });
    return { ok: true };
  });
}
