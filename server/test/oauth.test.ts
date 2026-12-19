import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createHash, randomBytes } from 'node:crypto';
import { makeApp, Client } from './helpers.js';

type T = Awaited<ReturnType<typeof makeApp>>;
let t: T; let owner: Client;
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback';
const form = (o: Record<string, string>) => new URLSearchParams(o).toString();

beforeAll(async () => { t = await makeApp(); owner = new Client(t.app); await owner.signup(); });
afterAll(async () => { await t.close(); });

async function register(redirect_uris: string[] = [REDIRECT], client_name = 'Claude') {
  const r = await t.app.inject({ method: 'POST', url: '/oauth/register', headers: { 'content-type': 'application/json' }, payload: JSON.stringify({ client_name, redirect_uris, token_endpoint_auth_method: 'none' }) });
  return { status: r.statusCode, body: r.json() };
}
function pkce() { const verifier = randomBytes(32).toString('base64url'); return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') }; }

describe('MCP OAuth for connector apps (ChatGPT, Claude)', () => {
  it('advertises itself: 401 from /mcp points to the resource metadata, which points to the authorization server', async () => {
    const r = await t.app.inject({ method: 'POST', url: '/mcp', headers: { 'content-type': 'application/json' }, payload: '{"jsonrpc":"2.0","id":1,"method":"initialize"}' });
    expect(r.statusCode).toBe(401);
    const m = /resource_metadata="([^"]+)"/.exec(String(r.headers['www-authenticate']))!;
    const path = new URL(m[1]).pathname;
    const pr = (await t.app.inject({ method: 'GET', url: path })).json();
    expect(pr.resource).toMatch(/\/mcp$/);
    const as = (await t.app.inject({ method: 'GET', url: '/.well-known/oauth-authorization-server' })).json();
    expect(pr.authorization_servers).toEqual([as.issuer]);
    expect(as.code_challenge_methods_supported).toEqual(['S256']);
    expect(as.registration_endpoint).toMatch(/\/oauth\/register$/);
  });

  it('registration refuses unsafe return addresses and confidential clients', async () => {
    expect((await register(['http://evil.example/cb'])).status).toBe(400);
    expect((await register(['javascript:alert(1)'])).status).toBe(400);
    expect((await register(['https://ok.example/cb#frag'])).status).toBe(400);
    expect((await register(['http://localhost:6274/oauth/callback'])).status).toBe(201);
    const r = await t.app.inject({ method: 'POST', url: '/oauth/register', headers: { 'content-type': 'application/json' }, payload: JSON.stringify({ redirect_uris: [REDIRECT], token_endpoint_auth_method: 'client_secret_basic' }) });
    expect(r.statusCode).toBe(400);
  });

  it('full flow: sign-in redirect, approval screen, code, token, then tools work with the token', async () => {
    const { body: client } = await register();
    const { verifier, challenge } = pkce();
    const q = form({ response_type: 'code', client_id: client.client_id, redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: 'S256', state: 'st-123', scope: 'commerceforge', resource: `${t.ctx.cfg.publicUrl}/mcp` });

    // Not signed in: sent to sign-in with a way back.
    const anon = await t.app.inject({ method: 'GET', url: `/oauth/authorize?${q}` });
    expect(anon.statusCode).toBe(302);
    expect(anon.headers.location).toBe(`/?next=${encodeURIComponent(`/oauth/authorize?${q}`)}`);

    // Signed in: the approval screen names the app, the account and what it cannot do.
    const screen = await t.app.inject({ method: 'GET', url: `/oauth/authorize?${q}`, headers: { cookie: owner.cookie } });
    expect(screen.statusCode).toBe(200);
    expect(screen.body).toContain('Connect Claude?');
    expect(screen.body).toContain('Authorize ad spend');
    expect(String(screen.headers['content-security-policy'])).toContain('form-action \'self\' https://claude.ai');
    const csrf = /name="csrf" value="([^"]+)"/.exec(screen.body)![1];

    // Without the session's CSRF value, nothing is issued.
    const forged = await t.app.inject({ method: 'POST', url: '/oauth/authorize', headers: { cookie: owner.cookie, 'content-type': 'application/x-www-form-urlencoded' }, payload: `${q}&decision=allow&csrf=wrong` });
    expect(forged.statusCode).toBe(403);

    const ok = await t.app.inject({ method: 'POST', url: '/oauth/authorize', headers: { cookie: owner.cookie, 'content-type': 'application/x-www-form-urlencoded' }, payload: `${q}&decision=allow&csrf=${encodeURIComponent(csrf)}` });
    expect(ok.statusCode).toBe(302);
    const back = new URL(String(ok.headers.location));
    expect(back.origin + back.pathname).toBe(REDIRECT);
    expect(back.searchParams.get('state')).toBe('st-123');
    const code = back.searchParams.get('code')!;

    // Wrong verifier: refused, and the code is burnt.
    const tokenReq = (extra: Record<string, string>) => t.app.inject({ method: 'POST', url: '/oauth/token', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: form({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: client.client_id, code_verifier: verifier, ...extra }) });
    expect((await tokenReq({ code_verifier: 'x'.repeat(43) })).statusCode).toBe(400);
    expect((await tokenReq({})).statusCode).toBe(400);
  });

  it('issues a working token that cannot spend, shows as a connected app, and can be disconnected', async () => {
    const { body: client } = await register();
    const { verifier, challenge } = pkce();
    const q = form({ response_type: 'code', client_id: client.client_id, redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: 'S256', state: 's' });
    const csrf = /name="csrf" value="([^"]+)"/.exec((await t.app.inject({ method: 'GET', url: `/oauth/authorize?${q}`, headers: { cookie: owner.cookie } })).body)![1];
    const ok = await t.app.inject({ method: 'POST', url: '/oauth/authorize', headers: { cookie: owner.cookie, 'content-type': 'application/x-www-form-urlencoded' }, payload: `${q}&decision=allow&csrf=${encodeURIComponent(csrf)}` });
    const code = new URL(String(ok.headers.location)).searchParams.get('code')!;
    const tok = await t.app.inject({ method: 'POST', url: '/oauth/token', headers: { 'content-type': 'application/json' }, payload: JSON.stringify({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: client.client_id, code_verifier: verifier }) });
    expect(tok.statusCode, tok.body).toBe(200);
    const access = tok.json().access_token as string;
    expect(tok.json().token_type).toBe('Bearer');
    // Code is single-use.
    expect((await t.app.inject({ method: 'POST', url: '/oauth/token', headers: { 'content-type': 'application/json' }, payload: JSON.stringify({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: client.client_id, code_verifier: verifier }) })).statusCode).toBe(400);

    const mcp = (method: string, params?: unknown) => t.app.inject({ method: 'POST', url: '/mcp', headers: { 'content-type': 'application/json', authorization: `Bearer ${access}` }, payload: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
    expect((await mcp('tools/list')).json().result.tools.length).toBeGreaterThan(100);
    const spend = (await mcp('tools/call', { name: 'post_campaigns_by_cid_authorize', arguments: { cid: 'x', body: { maxSpendCents: 1, acknowledge: true } } })).json().result;
    expect(spend.isError).toBe(true);
    expect(spend.content[0].text).toContain('spend_not_allowed');

    const list = (await owner.get('/api/agent-tokens')).data.tokens;
    const row = list.find((x: any) => x.connectedApp && x.name === 'Claude');
    expect(row).toBeTruthy();
    await owner.del(`/api/agent-tokens/${row.id}`);
    expect((await mcp('ping')).statusCode).toBe(401);
  });

  it('cancel returns access_denied; unknown clients and mismatched return addresses get an error page, never a redirect', async () => {
    const { body: client } = await register();
    const { challenge } = pkce();
    const q = form({ response_type: 'code', client_id: client.client_id, redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: 'S256', state: 's2' });
    const csrf = /name="csrf" value="([^"]+)"/.exec((await t.app.inject({ method: 'GET', url: `/oauth/authorize?${q}`, headers: { cookie: owner.cookie } })).body)![1];
    const deny = await t.app.inject({ method: 'POST', url: '/oauth/authorize', headers: { cookie: owner.cookie, 'content-type': 'application/x-www-form-urlencoded' }, payload: `${q}&decision=deny&csrf=${encodeURIComponent(csrf)}` });
    expect(new URL(String(deny.headers.location)).searchParams.get('error')).toBe('access_denied');

    const bad = await t.app.inject({ method: 'GET', url: `/oauth/authorize?${form({ response_type: 'code', client_id: client.client_id, redirect_uri: 'https://attacker.example/cb', code_challenge: challenge, code_challenge_method: 'S256' })}`, headers: { cookie: owner.cookie } });
    expect(bad.statusCode).toBe(400);
    expect(bad.headers.location).toBeUndefined();
    const plain = await t.app.inject({ method: 'GET', url: `/oauth/authorize?${form({ response_type: 'code', client_id: client.client_id, redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: 'plain' })}`, headers: { cookie: owner.cookie } });
    expect(plain.statusCode).toBe(400);
    expect((await t.app.inject({ method: 'GET', url: `/oauth/authorize?${form({ response_type: 'code', client_id: 'cfc_nope', redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: 'S256' })}` })).statusCode).toBe(400);
  });
});
