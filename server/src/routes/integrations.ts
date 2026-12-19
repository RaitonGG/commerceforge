import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppCtx } from '../context.js';
import { now, json, uid } from '../db/db.js';
import { listConnections, credentials, saveCredentials, removeConnection, recordResult, providerCtx, providerErrorToHttp, providerInfo } from '../services/connections.js';
import { ADS_PROVIDERS, SUPPLIER_PROVIDERS } from '../providers/registry.js';
import { tiktokAuthorizeUrl, parseTiktokRedirect, exchangeTiktokCode } from '../providers/campaigns/tiktokAuth.js';
import { AI_PROVIDERS, PRICE_PER_MTOK } from '../providers/ai/index.js';
import { CAMPAIGN_ADAPTERS } from '../providers/campaigns/index.js';
import { testShopify } from '../providers/store/shopify.js';
import { aiSettings, type AiSettings } from '../services/ai.js';
import { affiliatePrograms, setInstanceSetting } from '../services/affiliate.js';
import { programValid, type AffiliateProgram } from '../core/affiliate.js';
import { audit } from '../services/audit.js';
import { requireRole, requireInstanceAdmin } from '../http/auth.js';
import { HttpError } from '../http/errors.js';
import { hashPassword } from '../security.js';
import { randomBytes, createHash } from 'node:crypto';
import { orgPlan, usage } from '../services/billing.js';
import { canAddMember } from '../core/entitlements.js';
import { exportProject, getProject } from '../services/projects.js';

async function testProvider(ctx: AppCtx, orgId: string, id: string) {
  const pctx = providerCtx(ctx, orgId, id);
  const ads = ADS_PROVIDERS.find(p => p.info.id === id); if (ads) return ads.test(pctx);
  const sup = SUPPLIER_PROVIDERS.find(p => p.info.id === id); if (sup) return sup.test(pctx);
  const ai = AI_PROVIDERS.find(p => p.info.id === id); if (ai) return ai.test(pctx);
  if (id === 'meta_ads') return CAMPAIGN_ADAPTERS.meta.test(pctx);
  if (id === 'tiktok_ads') return CAMPAIGN_ADAPTERS.tiktok.test(pctx);
  if (id === 'shopify') return testShopify(pctx);
  throw new HttpError(400, 'This provider has no connection test.');
}

export function registerIntegrationRoutes(app: FastifyInstance, ctx: AppCtx) {
  const org = (req: { auth?: { orgId: string } }) => req.auth!.orgId;

  app.get('/api/integrations', async (req) => ({ connections: listConnections(ctx, org(req)), aiPrices: PRICE_PER_MTOK }));

  app.put('/api/integrations/:provider', async (req) => {
    requireRole(req, ['owner', 'admin']);
    const id = (req.params as { provider: string }).provider;
    const info = providerInfo(id);
    if (!info.credentials.length) throw new HttpError(400, 'This provider needs no credentials here.');
    const values = z.record(z.string(), z.string()).parse(req.body);
    const r = saveCredentials(ctx, org(req), id, values);
    audit(ctx, { orgId: org(req), userId: req.auth!.userId, action: 'connection.saved', target: id, ip: req.ip });
    return r;
  });

  // TikTok Ads: the advertiser approves the owner's TikTok developer app, and the token comes back by itself.
  const tiktokPending = new Map<string, { orgId: string; userId: string; expires: number }>();
  const tiktokRedirect = () => `${ctx.cfg.publicUrl}/integrations/tiktok`;
  app.get('/api/integrations/tiktok_ads/oauth/info', async () => ({ redirectUri: tiktokRedirect() }));
  app.post('/api/integrations/tiktok_ads/oauth/start', async (req) => {
    requireRole(req, ['owner', 'admin']);
    const creds = credentials(ctx, org(req), 'tiktok_ads') ?? {};
    if (!creds.appId || !creds.appSecret) throw new HttpError(400, 'Save your TikTok app’s App ID and Secret first, then press Connect.');
    const now_ = Date.now();
    for (const [k, v] of tiktokPending) if (v.expires < now_) tiktokPending.delete(k);
    const state = randomBytes(16).toString('base64url');
    tiktokPending.set(state, { orgId: org(req), userId: req.auth!.userId, expires: now_ + 60 * 60_000 });
    return { url: tiktokAuthorizeUrl(creds.appId, tiktokRedirect(), state), redirectUri: tiktokRedirect() };
  });
  app.post('/api/integrations/tiktok_ads/oauth/exchange', async (req) => {
    requireRole(req, ['owner', 'admin']);
    const b = z.object({ address: z.string().min(1).max(4000) }).parse(req.body);
    const got = parseTiktokRedirect(b.address);
    if (!got) throw new HttpError(400, 'That address has no approval code. Copy the whole address from the browser bar after approving in TikTok.');
    // The state proves this approval was started here, by this person; TikTok always sends it back.
    const pending = got.state ? tiktokPending.get(got.state) : undefined;
    if (!pending || pending.expires < Date.now() || pending.orgId !== org(req) || pending.userId !== req.auth!.userId) throw new HttpError(400, 'This approval expired or was started in another session. Press Connect with TikTok again.');
    tiktokPending.delete(got.state!);
    const creds = credentials(ctx, org(req), 'tiktok_ads') ?? {};
    if (!creds.appId || !creds.appSecret) throw new HttpError(400, 'Save your TikTok app’s App ID and Secret first.');
    let tok;
    try { tok = await exchangeTiktokCode(providerCtx(ctx, org(req), 'tiktok_ads'), creds.appId, creds.appSecret, got.authCode); }
    catch (e) { recordResult(ctx, org(req), 'tiktok_ads', false, e instanceof Error ? e.message : String(e)); providerErrorToHttp(e); }
    const keep = creds.advertiserId && tok!.advertiserIds.includes(creds.advertiserId) ? creds.advertiserId : tok!.advertiserIds[0];
    saveCredentials(ctx, org(req), 'tiktok_ads', { accessToken: tok!.accessToken, ...(keep ? { advertiserId: keep } : {}) });
    let message = `Connected. ${tok!.advertiserIds.length} ad account${tok!.advertiserIds.length === 1 ? '' : 's'} approved.`;
    try {
      const t = await testProvider(ctx, org(req), 'tiktok_ads');
      recordResult(ctx, org(req), 'tiktok_ads', t.ok, t.ok ? undefined : t.message);
      if (t.ok) message = `${t.message}${tok!.advertiserIds.length > 1 ? ` You approved ${tok!.advertiserIds.length} ad accounts; change the Advertiser ID to use another.` : ''}`;
    } catch (e) { recordResult(ctx, org(req), 'tiktok_ads', false, e instanceof Error ? e.message : String(e)); }
    audit(ctx, { orgId: org(req), userId: req.auth!.userId, action: 'connection.saved', target: 'tiktok_ads', meta: { via: 'oauth', accounts: tok!.advertiserIds.length }, ip: req.ip });
    return { ok: true, message, advertiserIds: tok!.advertiserIds };
  });

  // OpenRouter's documented OAuth PKCE flow: the person signs in at OpenRouter, which returns a key on their own account.
  const openRouterPending = new Map<string, { orgId: string; userId: string; verifier: string; expires: number }>();
  app.post('/api/integrations/openrouter/oauth/start', async (req) => {
    requireRole(req, ['owner', 'admin']);
    const now_ = Date.now();
    for (const [k, v] of openRouterPending) if (v.expires < now_) openRouterPending.delete(k);
    const verifier = randomBytes(32).toString('base64url');
    const state = randomBytes(16).toString('base64url');
    openRouterPending.set(state, { orgId: org(req), userId: req.auth!.userId, verifier, expires: now_ + 15 * 60_000 });
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const callback = `${ctx.cfg.publicUrl}/settings/ai?connect=openrouter`;
    const url = `https://openrouter.ai/auth?${new URLSearchParams({ callback_url: callback, code_challenge: challenge, code_challenge_method: 'S256', key_label: 'CommerceForge', state })}`;
    return { url };
  });

  app.post('/api/integrations/openrouter/oauth/exchange', async (req) => {
    requireRole(req, ['owner', 'admin']);
    const b = z.object({ code: z.string().min(1).max(500), state: z.string().min(1).max(100) }).parse(req.body);
    const pending = openRouterPending.get(b.state);
    if (!pending || pending.expires < Date.now() || pending.orgId !== org(req) || pending.userId !== req.auth!.userId) throw new HttpError(400, 'This sign-in link expired or belongs to another session. Start again.');
    openRouterPending.delete(b.state);
    const r = await ctx.fetch('https://openrouter.ai/api/v1/auth/keys', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: b.code, code_verifier: pending.verifier, code_challenge_method: 'S256' }) });
    const key = r.status === 200 ? json<{ key?: string }>(r.text, {}).key : undefined;
    if (!key) throw new HttpError(502, `OpenRouter did not return a key (HTTP ${r.status}). Try again.`);
    saveCredentials(ctx, org(req), 'openrouter', { apiKey: key });
    try {
      const t = await testProvider(ctx, org(req), 'openrouter');
      recordResult(ctx, org(req), 'openrouter', t.ok, t.ok ? undefined : t.message);
    } catch (e) { recordResult(ctx, org(req), 'openrouter', false, e instanceof Error ? e.message : String(e)); }
    const ai = aiSettings(ctx, org(req));
    if (!ai.defaultProvider) patchOrgSettings(org(req), { ai: { ...ai, defaultProvider: 'openrouter' } });
    audit(ctx, { orgId: org(req), userId: req.auth!.userId, action: 'connection.saved', target: 'openrouter', meta: { via: 'oauth' }, ip: req.ip });
    return { ok: true };
  });

  app.post('/api/integrations/:provider/test', async (req) => {
    const id = (req.params as { provider: string }).provider;
    providerInfo(id);
    try {
      const r = await testProvider(ctx, org(req), id);
      recordResult(ctx, org(req), id, r.ok, r.ok ? undefined : r.message);
      return r;
    } catch (e) {
      recordResult(ctx, org(req), id, false, e instanceof Error ? e.message : String(e));
      providerErrorToHttp(e);
    }
  });

  app.delete('/api/integrations/:provider', async (req) => {
    requireRole(req, ['owner', 'admin']);
    const id = (req.params as { provider: string }).provider;
    removeConnection(ctx, org(req), id);
    audit(ctx, { orgId: org(req), userId: req.auth!.userId, action: 'connection.removed', target: id, ip: req.ip });
    return { ok: true };
  });

  // Settings ---------------------------------------------------------------------------
  app.get('/api/settings', async (req) => {
    const o = ctx.db.get<{ id: string; name: string; settings: string }>('SELECT id, name, settings FROM orgs WHERE id = ?', org(req))!;
    const s = json<Record<string, unknown>>(o.settings, {});
    return {
      org: { id: o.id, name: o.name }, ai: aiSettings(ctx, o.id), defaults: s.defaults ?? { market: 'US', currency: 'USD' },
      plan: orgPlan(ctx, o.id), usage: usage(ctx, o.id), mode: ctx.cfg.mode,
      aiProviders: AI_PROVIDERS.map(p => ({ id: p.info.id, name: p.info.name, defaultModel: p.defaultModel })),
    };
  });

  const AiBody = z.object({
    defaultProvider: z.string().nullable(), defaultModel: z.string().max(100).nullable().optional(),
    features: z.partialRecord(z.enum(['store', 'creative', 'analysis', 'matching']), z.object({ provider: z.string().nullable(), model: z.string().max(100).nullable().optional() })).optional(),
    sendProjectData: z.boolean(),
  });

  function patchOrgSettings(orgId: string, patch: Record<string, unknown>) {
    const cur = json<Record<string, unknown>>(ctx.db.get<{ settings: string }>('SELECT settings FROM orgs WHERE id = ?', orgId)!.settings, {});
    ctx.db.run('UPDATE orgs SET settings = ? WHERE id = ?', JSON.stringify({ ...cur, ...patch }), orgId);
  }

  app.put('/api/settings/ai', async (req) => {
    requireRole(req, ['owner', 'admin']);
    const b = AiBody.parse(req.body);
    const known = new Set(AI_PROVIDERS.map(p => p.info.id));
    for (const p of [b.defaultProvider, ...Object.values(b.features ?? {}).map(f => f.provider)]) if (p && !known.has(p)) throw new HttpError(400, `Unknown AI provider ${p}.`);
    const ai: AiSettings = { defaultProvider: b.defaultProvider, defaultModel: b.defaultModel ?? null, features: b.features ?? {}, sendProjectData: b.sendProjectData };
    patchOrgSettings(org(req), { ai });
    audit(ctx, { orgId: org(req), userId: req.auth!.userId, action: b.sendProjectData ? 'ai.consent_granted' : 'ai.consent_withdrawn', meta: { provider: b.defaultProvider }, ip: req.ip });
    return aiSettings(ctx, org(req));
  });

  app.put('/api/settings/org', async (req) => {
    requireRole(req, ['owner', 'admin']);
    const b = z.object({ name: z.string().trim().min(1).max(100), defaults: z.object({ market: z.string().regex(/^[A-Z]{2}$/), currency: z.string().regex(/^[A-Z]{3}$/) }) }).parse(req.body);
    ctx.db.run('UPDATE orgs SET name = ? WHERE id = ?', b.name, org(req));
    patchOrgSettings(org(req), { defaults: b.defaults });
    return { ok: true };
  });

  app.put('/api/settings/prefs', async (req) => {
    const b = z.object({ theme: z.enum(['system', 'light', 'dark']).optional(), onboarded: z.boolean().optional(), density: z.enum(['comfortable', 'compact']).optional() }).parse(req.body);
    const cur = json<Record<string, unknown>>(ctx.db.get<{ prefs: string }>('SELECT prefs FROM users WHERE id = ?', req.auth!.userId)!.prefs, {});
    ctx.db.run('UPDATE users SET prefs = ? WHERE id = ?', JSON.stringify({ ...cur, ...b }), req.auth!.userId);
    return { ...cur, ...b };
  });

  // Members --------------------------------------------------------------------------
  app.get('/api/members', async (req) => ({
    members: ctx.db.all<{ id: string; email: string; name: string; role: string; created_at: string }>('SELECT u.id, u.email, u.name, m.role, m.created_at FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = ? ORDER BY m.created_at', org(req)),
  }));

  /** Adds a teammate with a temporary password the owner shares out of band. No email is sent. */
  app.post('/api/members', async (req) => {
    requireRole(req, ['owner', 'admin']);
    const b = z.object({ email: z.string().email().max(200), name: z.string().trim().min(1).max(100), role: z.enum(['admin', 'member']), tempPassword: z.string().min(10).max(200) }).parse(req.body);
    const op = orgPlan(ctx, org(req));
    const seats = canAddMember(op.plan, ctx.db.get<{ n: number }>('SELECT COUNT(*) n FROM memberships WHERE org_id = ?', org(req))!.n);
    if (!seats.ok) throw new HttpError(402, seats.message, seats.code);
    const existing = ctx.db.get<{ id: string }>('SELECT id FROM users WHERE email = ?', b.email);
    const userId = existing?.id ?? uid('usr');
    if (!existing) ctx.db.run('INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?,?,?,?,?)', userId, b.email, b.name, await hashPassword(b.tempPassword), now());
    if (ctx.db.get('SELECT 1 FROM memberships WHERE user_id = ? AND org_id = ?', userId, org(req))) throw new HttpError(409, 'Already a member.');
    ctx.db.run('INSERT INTO memberships (user_id, org_id, role, created_at) VALUES (?,?,?,?)', userId, org(req), b.role, now());
    audit(ctx, { orgId: org(req), userId: req.auth!.userId, action: 'member.added', target: userId, meta: { role: b.role }, ip: req.ip });
    void existing;
    return { ok: true };
  });

  app.delete('/api/members/:userId', async (req) => {
    requireRole(req, ['owner']);
    const target = (req.params as { userId: string }).userId;
    if (target === req.auth!.userId) throw new HttpError(400, 'You cannot remove yourself.');
    ctx.db.run('DELETE FROM memberships WHERE user_id = ? AND org_id = ?', target, org(req));
    ctx.db.run('DELETE FROM sessions WHERE user_id = ? AND org_id = ?', target, org(req));
    return { ok: true };
  });

  // Data ---------------------------------------------------------------------------
  app.get('/api/settings/export', async (req, reply) => {
    requireRole(req, ['owner', 'admin']);
    const ids = ctx.db.all<{ id: string }>('SELECT id FROM projects WHERE org_id = ?', org(req)).map(r => r.id);
    reply.header('content-disposition', 'attachment; filename="commerceforge-export.json"');
    return { exportedAt: now(), format: 'commerceforge.export.v1', projects: ids.map(id => exportProject(ctx, getProject(ctx, org(req), id))), note: 'Credentials are never exported.' };
  });

  app.get('/api/activity', async (req) => ({
    items: ctx.db.all<{ id: number; project_id: string | null; action: string; detail: string; at: string; pname: string | null; uname: string | null }>(
      'SELECT a.id, a.project_id, a.action, a.detail, a.at, p.name pname, u.name uname FROM activity a LEFT JOIN projects p ON p.id = a.project_id LEFT JOIN users u ON u.id = a.user_id WHERE a.org_id = ? ORDER BY a.id DESC LIMIT 100', org(req),
    ).map(r => ({ ...r, detail: json(r.detail, {}) })),
  }));

  // Affiliate programs (instance administrator) ---------------------------------------------
  app.get('/api/admin/affiliates', async (req) => {
    requireInstanceAdmin(req);
    const clicks = ctx.db.all<{ program: string; context: string; n: number }>('SELECT program, context, COUNT(*) n FROM affiliate_clicks GROUP BY program, context');
    return { programs: affiliatePrograms(ctx), clicks };
  });

  const ProgramSchema = z.object({
    id: z.string().regex(/^[a-z0-9_-]{2,40}$/), name: z.string().min(1).max(80), enabled: z.boolean(),
    referralUrl: z.string().max(500).optional(), hosts: z.array(z.string().max(100)).max(10).optional(), params: z.record(z.string(), z.string()).optional(),
    contexts: z.array(z.enum(['self_hosting', 'deployment', 'shopify_onboarding', 'supplier_results', 'setup'])),
    disclosure: z.string().min(10).max(300), terms: z.string().max(300).optional(),
  });

  app.put('/api/admin/affiliates', async (req) => {
    requireInstanceAdmin(req);
    const programs = z.array(ProgramSchema).max(20).parse(req.body) as AffiliateProgram[];
    const errors = programs.flatMap(p => programValid(p).map(e => `${p.name}: ${e}`));
    if (errors.length) throw new HttpError(400, errors.join(' '));
    setInstanceSetting(ctx, 'affiliate.programs', programs);
    audit(ctx, { userId: req.auth!.userId, action: 'affiliate.updated', meta: { enabled: programs.filter(p => p.enabled).map(p => p.id) }, ip: req.ip });
    return { programs };
  });

  app.get('/api/admin/instance', async (req) => {
    requireInstanceAdmin(req);
    return {
      mode: ctx.cfg.mode, publicUrl: ctx.cfg.publicUrl, allowSignup: ctx.cfg.allowSignup, sampleMode: ctx.cfg.sampleMode,
      stripeConfigured: !!ctx.cfg.stripe.secretKey, shopifyOAuth: !!ctx.cfg.shopify.clientId, plans: ctx.cfg.plans,
      counts: { users: ctx.db.get<{ n: number }>('SELECT COUNT(*) n FROM users')!.n, orgs: ctx.db.get<{ n: number }>('SELECT COUNT(*) n FROM orgs')!.n, projects: ctx.db.get<{ n: number }>('SELECT COUNT(*) n FROM projects')!.n },
      audit: ctx.db.all<{ action: string; target: string | null; at: string }>('SELECT action, target, at FROM audit_events ORDER BY id DESC LIMIT 50'),
    };
  });
}
