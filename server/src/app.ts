import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import fstatic from '@fastify/static';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ZodError } from 'zod';
import { SsrfError } from './security.js';
import type { AppCtx } from './context.js';
import { humanOnly, spendRule } from './http/agentPolicy.js';
import { registerAgentTokenRoutes } from './http/agentTokens.js';
import { registerMcp } from './mcp/server.js';
import { registerOAuth } from './mcp/oauth.js';
import { HttpError } from './http/errors.js';
import { loadAuth, registerAuthRoutes } from './http/auth.js';
import { ProviderError } from './providers/types.js';
import { CampaignError } from './core/campaign.js';
import { safeEqual } from './security.js';
import { findRoot } from './config.js';
import { orgPlan } from './services/billing.js';
import { registerProjectRoutes } from './routes/projects.js';
import { registerDiscoverRoutes } from './routes/discover.js';
import { registerSourceRoutes } from './routes/source.js';
import { registerBuildRoutes } from './routes/build.js';
import { registerCreateRoutes } from './routes/create.js';
import { registerLaunchRoutes } from './routes/launch.js';
import { registerAssetRoutes } from './routes/assets.js';
import { registerIntegrationRoutes } from './routes/integrations.js';
import { registerBillingRoutes } from './routes/billing.js';
import { registerCreditRoutes } from './routes/credits.js';
import { registerMiscRoutes } from './routes/misc.js';

/** Routes reachable without a session. Everything else under /api needs one. */
const PUBLIC = [/^\/api\/auth\/(me|signin|signup)$/, /^\/api\/health$/, /^\/api\/sample-media\//, /^\/api\/public\//, /^\/api\/billing\/webhook$/, /^\/api\/referrals$/];
/** Mutating routes exempt from the CSRF header: first sign-in has no token yet; the webhook is signed. */
const NO_CSRF = [/^\/api\/auth\/(signin|signup)$/, /^\/api\/billing\/webhook$/];

const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob: https:",
  "media-src 'self' blob:", "font-src 'self' data:", "connect-src 'self'", "frame-ancestors 'none'", "base-uri 'none'", "form-action 'self'", "object-src 'none'",
].join('; ');

export async function buildApp(ctx: AppCtx, opts: { logger?: boolean } = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: opts.logger ? { level: 'info', redact: ['req.headers.cookie', 'req.headers.authorization', 'req.headers["x-csrf-token"]', 'req.headers["stripe-signature"]'] } : false,
    bodyLimit: 2 * 1024 * 1024,
    trustProxy: process.env.TRUST_PROXY === 'true',
  });
  ctx.jobs.concurrencyFor = (orgId) => orgPlan(ctx, orgId).plan.jobConcurrency;

  await app.register(cookie);

  // JSON parser that keeps the raw text, needed to verify Stripe webhook signatures.
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    (req as unknown as { rawBody: string }).rawBody = body as string;
    if (!body) return done(null, {});
    try { done(null, JSON.parse(body as string)); }
    catch { done(new HttpError(400, 'Invalid JSON body.'), undefined); }
  });

  app.addHook('onRequest', async (req, reply) => {
    reply.header('x-content-type-options', 'nosniff').header('referrer-policy', 'strict-origin-when-cross-origin')
      .header('x-frame-options', 'DENY').header('permissions-policy', 'camera=(), microphone=(), geolocation=()');
    const path = req.url.split('?')[0];
    if (!path.startsWith('/api/')) return;
    reply.header('cache-control', 'no-store');
    req.auth = loadAuth(ctx, req);
    if (!req.auth && req.headers.authorization && !PUBLIC.some(r => r.test(path))) throw new HttpError(401, 'This agent token is not valid or was revoked.', 'unauthenticated');
    if (!req.auth && !PUBLIC.some(r => r.test(path))) throw new HttpError(401, 'Sign in to continue.', 'unauthenticated');
    if (req.auth?.agent) {
      // Agent tokens carry no cookie, so cross-site request checks do not apply; these rules do.
      const h = humanOnly(req.method, path);
      if (h) throw new HttpError(403, h.reason, 'human_only');
      const sp = spendRule(req.method, path);
      if (sp && !req.auth.agent.canSpend) throw new HttpError(403, `This agent token cannot ${sp.what}. A person can do it in the app, or create a token with the spend permission in Settings → Agents.`, 'spend_not_allowed');
      return;
    }
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !NO_CSRF.some(r => r.test(path))) {
      const origin = req.headers.origin;
      if (origin) {
        const host = (process.env.TRUST_PROXY === 'true' ? req.headers['x-forwarded-host'] : undefined) ?? req.headers.host;
        let ok = false;
        try { ok = new URL(origin).host === host || origin === ctx.cfg.publicUrl; } catch { ok = false; }
        if (!ok) throw new HttpError(403, 'Cross-site request refused.', 'csrf');
      }
      if (req.auth) {
        const sent = req.headers['x-csrf-token'];
        if (typeof sent !== 'string' || !safeEqual(sent, req.auth.csrf)) throw new HttpError(403, 'Your session token is missing or out of date. Reload the page.', 'csrf');
      }
    }
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ZodError) {
      return reply.status(400).send({ error: err.issues.map(i => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '), code: 'invalid', issues: err.issues.map(i => ({ path: i.path.join('.'), message: i.message })) });
    }
    if (err instanceof HttpError) return reply.status(err.status).send({ error: err.message, code: err.code, details: err.details });
    if (err instanceof CampaignError) return reply.status(409).send({ error: err.message, code: err.code });
    if (err instanceof ProviderError) return reply.status(502).send({ error: err.message, code: err.kind });
    if (err instanceof SsrfError) return reply.status(400).send({ error: `This address can't be reached from the server: ${err.message}. A local AI server on your network must be listed in AI_PRIVATE_HOSTS (host:port) by the operator.`, code: 'blocked_address' });
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status < 500) return reply.status(status).send({ error: (err as Error).message, code: 'bad_request' });
    req.log?.error({ err: { message: (err as Error).message, stack: (err as Error).stack } }, 'unhandled');
    if (!opts.logger) console.error(err);
    return reply.status(500).send({ error: 'Something went wrong on the server. The error was logged.', code: 'internal' });
  });

  // Every route is recorded so the MCP endpoint can offer it as a tool.
  const routes: { method: string; url: string }[] = [];
  app.addHook('onRoute', r => { for (const m of ([] as string[]).concat(r.method)) routes.push({ method: m, url: r.url }); });

  registerAuthRoutes(app, ctx);
  registerAgentTokenRoutes(app, ctx);
  registerMiscRoutes(app, ctx);
  registerProjectRoutes(app, ctx);
  registerDiscoverRoutes(app, ctx);
  registerSourceRoutes(app, ctx);
  registerBuildRoutes(app, ctx);
  registerCreateRoutes(app, ctx);
  registerLaunchRoutes(app, ctx);
  registerAssetRoutes(app, ctx);
  registerIntegrationRoutes(app, ctx);
  registerBillingRoutes(app, ctx);
  registerCreditRoutes(app, ctx);
  const oauth = registerOAuth(app, ctx);
  registerMcp(app, ctx, routes, oauth.resourceMetadataUrl);
  app.decorate('cfRoutes', routes);

  const dist = resolve(findRoot(), 'web', 'dist');
  if (existsSync(resolve(dist, 'index.html'))) {
    // Re-read after a rebuild in development; cached in production.
    let cachedIndex: string | null = null;
    const indexHtml = () => (process.env.NODE_ENV === 'production' && cachedIndex) || (cachedIndex = readFileSync(resolve(dist, 'index.html'), 'utf8'));
    // Hashed bundles: matched on every request so a rebuild needs no restart, cached forever by browsers.
    await app.register(fstatic, { root: resolve(dist, 'assets'), prefix: '/assets/', wildcard: true, index: false, decorateReply: false, setHeaders: (res) => { (res as unknown as { header(k: string, v: string): void }).header('cache-control', 'public, max-age=31536000, immutable'); } });
    // Top-level files from web/public; every other path falls through to the app shell below.
    for (const f of ['favicon.svg']) if (existsSync(resolve(dist, f))) {
      const body = readFileSync(resolve(dist, f));
      app.get(`/${f}`, (_req, reply) => reply.type('image/svg+xml').header('cache-control', 'public, max-age=86400').send(body));
    }
    app.setNotFoundHandler((req, reply) => {
      if ((req.method !== 'GET' && req.method !== 'HEAD') || req.url.startsWith('/api/') || req.url.startsWith('/assets/')) return reply.status(404).send({ error: 'Not found', code: 'not_found' });
      return reply.header('content-security-policy', CSP).type('text/html').header('cache-control', 'no-cache').send(indexHtml());
    });
    app.addHook('onSend', async (req, reply, payload) => {
      // Pages that set their own policy (the OAuth approval screen) keep it.
      if (!req.url.startsWith('/api/') && !reply.getHeader('content-security-policy') && String(reply.getHeader('content-type') ?? '').includes('text/html')) reply.header('content-security-policy', CSP);
      return payload;
    });
  } else {
    app.setNotFoundHandler((req, reply) => reply.status(404).send({ error: 'Not found', code: 'not_found' }));
  }
  return app;
}
