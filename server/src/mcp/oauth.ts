/**
 * OAuth 2.1 for the MCP endpoint, as the MCP authorization spec describes it, so apps such as
 * ChatGPT and Claude can add CommerceForge as a connector: the person clicks Connect there,
 * approves here, and the app receives an agent token.
 *
 * - Discovery: /.well-known/oauth-protected-resource (RFC 9728) and
 *   /.well-known/oauth-authorization-server (RFC 8414).
 * - Dynamic client registration (RFC 7591), public clients only, PKCE S256 required.
 * - The approval screen needs the person's browser session; tokens are ordinary agent tokens
 *   (no spend permission), listed and revocable in Settings → Agents (MCP).
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createHash } from 'node:crypto';
import type { AppCtx } from '../context.js';
import { now, uid, json } from '../db/db.js';
import { token, sha256, safeEqual } from '../security.js';
import { loadAuth, AGENT_TOKEN_PREFIX } from '../http/auth.js';
import { audit } from '../services/audit.js';

const SCOPE = 'commerceforge';
const CODE_TTL_MS = 5 * 60_000;

interface ClientRow { id: string; name: string; redirect_uris: string; created_at: string }

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** https anywhere, or http on the loopback interface only (desktop and CLI clients). */
export function redirectAllowed(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.hash || u.username || u.password) return false;
    if (u.protocol === 'https:') return true;
    return u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  } catch { return false; }
}

export function registerOAuth(app: FastifyInstance, ctx: AppCtx) {
  const base = () => ctx.cfg.publicUrl.replace(/\/$/, '');
  const resource = () => `${base()}/mcp`;

  // Forms post as application/x-www-form-urlencoded (the approval screen and most token requests).
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string', bodyLimit: 64 * 1024 }, (_req, body, done) => {
    done(null, Object.fromEntries(new URLSearchParams(body as string)));
  });

  const cors = (reply: FastifyReply) => reply.header('access-control-allow-origin', '*').header('access-control-allow-headers', 'authorization, content-type, mcp-protocol-version').header('access-control-allow-methods', 'GET, POST, OPTIONS');
  for (const path of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp', '/.well-known/oauth-authorization-server', '/oauth/token', '/oauth/register']) {
    app.options(path, async (_req, reply) => cors(reply).status(204).send());
  }

  const protectedResource = async (_req: FastifyRequest, reply: FastifyReply) => cors(reply).send({
    resource: resource(), authorization_servers: [base()], bearer_methods_supported: ['header'], scopes_supported: [SCOPE],
    resource_name: 'CommerceForge', resource_documentation: 'https://github.com/RaitonGG/commerceforge/blob/main/docs/MCP.md',
  });
  app.get('/.well-known/oauth-protected-resource', protectedResource);
  app.get('/.well-known/oauth-protected-resource/mcp', protectedResource);

  app.get('/.well-known/oauth-authorization-server', async (_req, reply) => cors(reply).send({
    issuer: base(),
    authorization_endpoint: `${base()}/oauth/authorize`,
    token_endpoint: `${base()}/oauth/token`,
    registration_endpoint: `${base()}/oauth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: [SCOPE],
  }));

  app.post('/oauth/register', async (req, reply) => {
    cors(reply);
    const b = (req.body ?? {}) as { client_name?: unknown; redirect_uris?: unknown; token_endpoint_auth_method?: unknown };
    const uris = Array.isArray(b.redirect_uris) ? b.redirect_uris.filter((u): u is string => typeof u === 'string') : [];
    if (!uris.length || uris.length > 10 || !uris.every(redirectAllowed)) return reply.status(400).send({ error: 'invalid_redirect_uri', error_description: 'Redirect URIs must be https, or http on localhost.' });
    if (b.token_endpoint_auth_method && b.token_endpoint_auth_method !== 'none') return reply.status(400).send({ error: 'invalid_client_metadata', error_description: 'Only public clients (token_endpoint_auth_method "none") with PKCE are supported.' });
    const total = ctx.db.get<{ n: number }>('SELECT COUNT(*) n FROM oauth_clients')!.n;
    if (total >= 5000) return reply.status(429).send({ error: 'temporarily_unavailable', error_description: 'Too many registered clients on this server.' });
    const name = (typeof b.client_name === 'string' && b.client_name.trim() ? b.client_name.trim() : new URL(uris[0]).host).slice(0, 80);
    const id = `cfc_${token(18)}`;
    ctx.db.run('INSERT INTO oauth_clients (id, name, redirect_uris, created_at) VALUES (?,?,?,?)', id, name, JSON.stringify(uris), now());
    return reply.status(201).send({ client_id: id, client_name: name, redirect_uris: uris, token_endpoint_auth_method: 'none', grant_types: ['authorization_code'], response_types: ['code'], client_id_issued_at: Math.floor(Date.now() / 1000) });
  });

  type AuthorizeParams = { response_type?: string; client_id?: string; redirect_uri?: string; code_challenge?: string; code_challenge_method?: string; state?: string; scope?: string; resource?: string };

  function check(p: AuthorizeParams): { client: ClientRow; error?: undefined } | { error: string; client?: ClientRow } {
    const client = p.client_id ? ctx.db.get<ClientRow>('SELECT * FROM oauth_clients WHERE id = ?', p.client_id) : undefined;
    if (!client) return { error: 'This app is not registered with this CommerceForge server. Remove the connector and add it again.' };
    if (!p.redirect_uri || !json<string[]>(client.redirect_uris, []).includes(p.redirect_uri)) return { error: 'The return address does not match what the app registered.', client };
    if (p.response_type !== 'code') return { error: 'Unsupported response type.', client };
    if (!p.code_challenge || p.code_challenge_method !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(p.code_challenge)) return { error: 'The app must use PKCE with S256.', client };
    if (p.resource && p.resource.replace(/\/$/, '') !== resource()) return { error: `This server only issues access to ${resource()}.`, client };
    return { client };
  }

  const page = (reply: FastifyReply, status: number, title: string, body: string, formTarget?: string) => {
    const formAction = ["'self'", formTarget ? new URL(formTarget).origin : ''].filter(Boolean).join(' ');
    return reply.status(status).type('text/html; charset=utf-8')
      .header('content-security-policy', `default-src 'none'; style-src 'unsafe-inline'; form-action ${formAction}; frame-ancestors 'none'; base-uri 'none'`)
      .header('cache-control', 'no-store').header('x-frame-options', 'DENY')
      .send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} · CommerceForge</title><style>
:root{color-scheme:light dark;--bg:#f6f7fb;--card:#fff;--fg:#161a24;--muted:#5a6274;--line:#dfe3ec;--primary:#2e4c8f;--on:#fff}
@media (prefers-color-scheme:dark){:root{--bg:#0f1218;--card:#171b24;--fg:#e6e9f1;--muted:#9aa3b5;--line:#2a3140;--primary:#a9c2ff;--on:#0f1a33}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;padding:24px}
main{width:100%;max-width:460px;background:var(--card);border:1px solid var(--line);border-radius:20px;padding:28px}
h1{font-size:22px;margin:12px 0 4px;letter-spacing:-.01em}.muted{color:var(--muted)}.small{font-size:13px}
.brand{display:flex;align-items:center;gap:10px;font-weight:600}.logo{width:28px;height:28px;border-radius:8px;background:var(--primary)}
ul{padding-left:18px;margin:12px 0}li{margin:6px 0}.box{border:1px solid var(--line);border-radius:12px;padding:12px 14px;margin:16px 0}
.row{display:flex;gap:10px;margin-top:20px}button{flex:1;font:inherit;font-weight:600;border-radius:999px;padding:11px 16px;cursor:pointer;border:1px solid var(--line);background:transparent;color:var(--fg)}
button.primary{background:var(--primary);color:var(--on);border-color:var(--primary)}code{font-size:12px}
</style></head><body><main><div class="brand"><span class="logo" aria-hidden="true"></span>CommerceForge</div>${body}</main></body></html>`);
  };

  app.get('/oauth/authorize', async (req, reply) => {
    const p = req.query as AuthorizeParams;
    const r = check(p);
    if (r.error !== undefined) return page(reply, 400, 'Cannot connect', `<h1>Cannot connect this app</h1><p class="muted">${esc(r.error)}</p>`);
    const auth = loadAuth(ctx, req);
    if (!auth || auth.agent) return reply.redirect(`/?next=${encodeURIComponent(req.url)}`);
    const orgName = ctx.db.get<{ name: string }>('SELECT name FROM orgs WHERE id = ?', auth.orgId)?.name ?? 'your workspace';
    const host = new URL(p.redirect_uri!).host;
    const hidden = (['client_id', 'redirect_uri', 'code_challenge', 'code_challenge_method', 'state', 'scope', 'resource', 'response_type'] as const)
      .map(k => p[k] ? `<input type="hidden" name="${k}" value="${esc(p[k]!)}">` : '').join('');
    return page(reply, 200, 'Connect an app', `
<h1>Connect ${esc(r.client.name)}?</h1>
<p class="muted">It will act as <b>${esc(auth.email)}</b> in <b>${esc(orgName)}</b>, with your role.</p>
<div class="box"><b>It can</b><ul><li>Research ads, choose products and suppliers</li><li>Write and approve stores and ad concepts, render videos</li><li>Prepare and validate campaigns, connect providers and change settings</li></ul>
<b>It cannot</b><ul><li>Authorize ad spend, publish, resume or raise budgets</li><li>Manage tokens, your password or your account</li></ul></div>
<p class="small muted">After you approve, you return to <code>${esc(host)}</code>. You can disconnect it any time in Settings → Agents (MCP).</p>
<form method="post" action="/oauth/authorize">${hidden}<input type="hidden" name="csrf" value="${esc(auth.csrf)}">
<div class="row"><button type="submit" name="decision" value="deny">Cancel</button><button class="primary" type="submit" name="decision" value="allow">Connect</button></div></form>`, p.redirect_uri);
  });

  app.post('/oauth/authorize', async (req, reply) => {
    const p = (req.body ?? {}) as AuthorizeParams & { csrf?: string; decision?: string };
    const r = check(p);
    if (r.error !== undefined) return page(reply, 400, 'Cannot connect', `<h1>Cannot connect this app</h1><p class="muted">${esc(r.error)}</p>`);
    const auth = loadAuth(ctx, req);
    if (!auth || auth.agent || typeof p.csrf !== 'string' || !safeEqual(p.csrf, auth.csrf)) return page(reply, 403, 'Session expired', '<h1>Your session expired</h1><p class="muted">Go back to the app and connect again.</p>');
    const back = new URL(p.redirect_uri!);
    if (p.state) back.searchParams.set('state', p.state);
    if (p.decision !== 'allow') {
      back.searchParams.set('error', 'access_denied');
      return reply.redirect(back.toString(), 302);
    }
    const code = token(32);
    ctx.db.run('INSERT INTO oauth_codes (code_hash, client_id, user_id, org_id, redirect_uri, code_challenge, expires_at, created_at) VALUES (?,?,?,?,?,?,?,?)',
      sha256(code), r.client.id, auth.userId, auth.orgId, p.redirect_uri!, p.code_challenge!, new Date(Date.now() + CODE_TTL_MS).toISOString(), now());
    back.searchParams.set('code', code);
    back.searchParams.set('iss', base());
    return reply.redirect(back.toString(), 302);
  });

  app.post('/oauth/token', async (req, reply) => {
    cors(reply).header('cache-control', 'no-store');
    const b = (req.body ?? {}) as Record<string, string | undefined>;
    const fail = (error: string, description: string) => reply.status(400).send({ error, error_description: description });
    if (b.grant_type !== 'authorization_code') return fail('unsupported_grant_type', 'Only authorization_code is supported.');
    if (!b.code || !b.code_verifier || !b.client_id || !b.redirect_uri) return fail('invalid_request', 'code, code_verifier, client_id and redirect_uri are required.');
    const row = ctx.db.get<{ code_hash: string; client_id: string; user_id: string; org_id: string; redirect_uri: string; code_challenge: string; expires_at: string; used_at: string | null }>(
      'SELECT * FROM oauth_codes WHERE code_hash = ?', sha256(b.code));
    if (!row || row.used_at || row.expires_at < new Date().toISOString()) return fail('invalid_grant', 'The code is invalid, expired or already used.');
    // A code is single-use even when the exchange below fails.
    ctx.db.run('UPDATE oauth_codes SET used_at = ? WHERE code_hash = ?', now(), row.code_hash);
    if (row.client_id !== b.client_id || row.redirect_uri !== b.redirect_uri) return fail('invalid_grant', 'The code was issued to another client or return address.');
    const challenge = createHash('sha256').update(b.code_verifier).digest('base64url');
    if (!safeEqual(challenge, row.code_challenge)) return fail('invalid_grant', 'PKCE verification failed.');
    const member = ctx.db.get('SELECT 1 FROM memberships WHERE user_id = ? AND org_id = ?', row.user_id, row.org_id);
    if (!member) return fail('invalid_grant', 'The person who approved is no longer a member of this workspace.');
    const client = ctx.db.get<ClientRow>('SELECT * FROM oauth_clients WHERE id = ?', row.client_id)!;
    const secret = AGENT_TOKEN_PREFIX + token(32);
    const id = uid('tok');
    ctx.db.run('INSERT INTO api_tokens (id, user_id, org_id, name, token_hash, prefix, can_spend, client_id, created_at) VALUES (?,?,?,?,?,?,0,?,?)',
      id, row.user_id, row.org_id, client.name, sha256(secret), secret.slice(0, 10), client.id, now());
    audit(ctx, { orgId: row.org_id, userId: row.user_id, action: 'agent_token.created', target: id, meta: { via: 'oauth', client: client.name }, ip: req.ip });
    return reply.send({ access_token: secret, token_type: 'Bearer', scope: SCOPE });
  });

  return { resourceMetadataUrl: () => `${base()}/.well-known/oauth-protected-resource/mcp` };
}
