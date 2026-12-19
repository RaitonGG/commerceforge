import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, Client } from './helpers.js';
import { buildTools } from '../src/mcp/server.js';
import { DESCRIPTIONS, NOT_TOOLS } from '../src/mcp/catalog.js';
import { HUMAN_ONLY } from '../src/http/agentPolicy.js';

type T = Awaited<ReturnType<typeof makeApp>>;
let t: T; let owner: Client; let routes: { method: string; url: string }[];

async function mcp(token: string | null, method: string, params?: unknown, id: number | null = 1) {
  const res = await t.app.inject({ method: 'POST', url: '/mcp', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    payload: JSON.stringify({ jsonrpc: '2.0', ...(id === null ? {} : { id }), method, params }) });
  return { status: res.statusCode, body: res.body ? res.json() : null };
}
async function call(token: string, name: string, args: Record<string, unknown> = {}) {
  const r = await mcp(token, 'tools/call', { name, arguments: args });
  expect(r.status).toBe(200);
  const res = r.body.result;
  const text = res.content[0]?.text ?? '';
  const data = (() => { try { return JSON.parse(text.replace(/^HTTP \d+: /, '')); } catch { return text; } })();
  return { isError: !!res.isError, text, data, content: res.content };
}
const newToken = async (name: string, canSpend = false) => (await owner.post('/api/agent-tokens', { name, canSpend })).data.token as string;

beforeAll(async () => { t = await makeApp(); owner = new Client(t.app); await owner.signup(); routes = (t.app as unknown as { cfRoutes: typeof routes }).cfRoutes; });
afterAll(async () => { await t.close(); });

describe('every action is an MCP tool', () => {
  it('each /api route is a tool, a human-only action or listed plumbing', () => {
    const tools = buildTools(routes);
    const toolKeys = new Set(tools.map(x => `${x.method} ${x.path}`));
    const plumbing = new Set(NOT_TOOLS.map(n => n.route));
    const missing = routes.filter(r => r.url.startsWith('/api/') && r.method !== 'HEAD')
      .map(r => `${r.method} ${r.url}`)
      .filter(k => !toolKeys.has(k) && !plumbing.has(k) && !HUMAN_ONLY.some(h => (h.method === '*' || k.startsWith(h.method + ' ')) && h.path.test(k.split(' ')[1].replace(/:([A-Za-z]+)/g, 'x'))));
    expect(missing, 'Add the route to mcp/catalog.ts DESCRIPTIONS (or NOT_TOOLS with a reason)').toEqual([]);
    expect(tools.length).toBeGreaterThan(100);
  });

  it('every tool has a written description, a unique valid name, and no stale catalog entries', () => {
    const tools = buildTools(routes);
    expect(tools.filter(x => !DESCRIPTIONS[`${x.method} ${x.path}`]).map(x => `${x.method} ${x.path}`)).toEqual([]);
    const names = tools.map(x => x.name);
    expect(new Set(names).size).toBe(names.length);
    for (const n of names) expect(n).toMatch(/^[a-z0-9_]{1,64}$/);
    const real = new Set(routes.map(r => `${r.method} ${r.url}`));
    expect(Object.keys(DESCRIPTIONS).filter(k => !real.has(k))).toEqual([]);
    expect(NOT_TOOLS.map(n => n.route).filter(k => !real.has(k))).toEqual([]);
  });

  it('tool names mentioned in descriptions and instructions exist', async () => {
    const { readFileSync } = await import('node:fs');
    const text = readFileSync(new URL('../src/mcp/catalog.ts', import.meta.url), 'utf8') + readFileSync(new URL('../src/mcp/server.ts', import.meta.url), 'utf8');
    const names = new Set([...buildTools(routes).map(x => x.name), 'wait_for_job']);
    const mentioned = [...new Set(text.match(/\b(?:get|post|put|patch|delete|wait)_[a-z0-9_]+\b/g) ?? [])];
    expect(mentioned.filter(n => !names.has(n))).toEqual([]);
  });

  it('the server render route is a tool, so an agent can make a video without a browser', () => {
    expect(buildTools(routes).some(x => x.name === 'post_projects_by_id_create_by_cid_render')).toBe(true);
  });
});

describe('MCP endpoint', () => {
  it('needs a valid agent token; a browser session cookie is not enough', async () => {
    expect((await mcp(null, 'initialize', {})).status).toBe(401);
    expect((await mcp('cfa_not-a-real-token-xxxxxxxxxxxxxxxx', 'initialize', {})).status).toBe(401);
    const res = await t.app.inject({ method: 'POST', url: '/mcp', headers: { 'content-type': 'application/json', cookie: owner.cookie }, payload: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
    expect(res.statusCode).toBe(401);
  });

  it('speaks MCP: initialize, notifications, ping, tools/list', async () => {
    const tok = await newToken('protocol');
    const init = await mcp(tok, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    expect(init.body.result.protocolVersion).toBe('2025-06-18');
    expect(init.body.result.capabilities.tools).toBeTruthy();
    expect(init.body.result.instructions).toMatch(/spend permission/);
    expect((await mcp(tok, 'notifications/initialized', undefined, null)).status).toBe(202);
    expect((await mcp(tok, 'ping')).body.result).toEqual({});
    const list = (await mcp(tok, 'tools/list')).body.result.tools;
    expect(list.find((x: any) => x.name === 'wait_for_job')).toBeTruthy();
    const search = list.find((x: any) => x.name === 'post_discover_search');
    expect(search.inputSchema.properties.body).toBeTruthy();
    expect(list.find((x: any) => x.name === 'get_projects_by_id').inputSchema.required).toEqual(['id']);
    expect(list.some((x: any) => x.name.startsWith('post_agent_tokens') || x.name === 'post_auth_password')).toBe(false);
    expect((await mcp(tok, 'nope/nothing')).body.error.code).toBe(-32601);
  });

  it('runs the whole pipeline on the sample project through tools, and stops at the spend gate', async () => {
    const tok = await newToken('pipeline');
    const sample = (await call(tok, 'post_onboarding_sample')).data;
    expect(sample.id).toBeTruthy();
    const search = await call(tok, 'post_discover_search', { body: { provider: 'sample', q: '', countries: [] } });
    expect(search.isError, search.text).toBe(false);
    const groups = (await call(tok, 'get_discover_groups')).data.groups;
    expect(groups.length).toBeGreaterThan(0);
    expect((await call(tok, 'post_projects_by_id_select_group', { id: sample.id, body: { groupId: groups[0].id } })).isError).toBe(false);

    const offers = await call(tok, 'post_projects_by_id_source_search', { id: sample.id, body: { provider: 'sample' } });
    expect(offers.isError, offers.text).toBe(false);
    const src = (await call(tok, 'get_projects_by_id_source', { id: sample.id })).data;
    const sel = await call(tok, 'put_projects_by_id_source_selection', { id: sample.id, body: { primaryOfferId: src.offers[0].id } });
    expect(sel.isError, sel.text).toBe(false);
    const gen = await call(tok, 'post_projects_by_id_build_generate', { id: sample.id, body: {} });
    expect(gen.isError, gen.text).toBe(false);
    const job = gen.data;
    const done = await call(tok, 'wait_for_job', { jobId: job.jobId });
    expect(done.data.status, done.text).toBe('succeeded');
    const build = (await call(tok, 'get_projects_by_id_build', { id: sample.id })).data;
    expect((await call(tok, 'post_projects_by_id_build_approve', { id: sample.id, body: { version: build.currentVersion } })).isError).toBe(false);

    const cj = (await call(tok, 'post_projects_by_id_create_concepts', { id: sample.id, body: { count: 1 } })).data;
    expect((await call(tok, 'wait_for_job', { jobId: cj.jobId })).data.status).toBe('succeeded');
    const cr = (await call(tok, 'get_projects_by_id_create', { id: sample.id })).data.creatives[0];
    const ap = await call(tok, 'post_projects_by_id_create_by_cid_status', { id: sample.id, cid: cr.id, body: { status: 'approved' } });
    expect(ap.isError, ap.text).toBe(false);

    const draft = (await call(tok, 'post_projects_by_id_campaigns', { id: sample.id, body: { platform: 'meta' } })).data;
    await call(tok, 'put_campaigns_by_cid', { cid: draft.id, body: { destinationUrl: 'https://sample-store.example/products/x', countries: ['DE'] } });
    const v = await call(tok, 'post_campaigns_by_cid_validate', { cid: draft.id });
    expect(v.isError, v.text).toBe(false);

    // A token without the spend permission is stopped by the agent policy before the route runs.
    const noSpend = await call(tok, 'post_campaigns_by_cid_authorize', { cid: draft.id, body: { maxSpendCents: v.data.maxSpendCents, acknowledge: true } });
    expect(noSpend.isError).toBe(true);
    expect(noSpend.data.code).toBe('spend_not_allowed');
    expect((await call(tok, 'post_campaigns_by_cid_publish', { cid: draft.id, body: { key: 'agent-key-0001' } })).data.code).toBe('spend_not_allowed');
    // A token with it reaches the route, where the sample rule still refuses: sample campaigns never spend.
    const spender = await newToken('spender', true);
    const sampleRule = await call(spender, 'post_campaigns_by_cid_authorize', { cid: draft.id, body: { maxSpendCents: v.data.maxSpendCents, acknowledge: true } });
    expect(sampleRule.isError).toBe(true);
    expect(sampleRule.data.code).toBe('sample');
  });

  it('uploads and downloads files as base64', async () => {
    const tok = await newToken('files');
    const p = (await call(tok, 'post_projects', { body: { name: 'Files' } })).data;
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const up = await call(tok, 'post_assets', { query: { projectId: p.id, kind: 'product_image', name: 'dot.png', origin: 'uploaded_owned', license: 'Created by me' }, fileBase64: png.toString('base64'), contentType: 'image/png' });
    expect(up.isError, up.text).toBe(false);
    const down = await call(tok, 'get_assets_by_id_file', { id: up.data.id });
    expect(down.content[0].type).toBe('image');
    expect(Buffer.from(down.content[0].data, 'base64').equals(png)).toBe(true);
  });

  it('keeps account and token management with the person', async () => {
    const tok = await newToken('limits');
    const bearer = { authorization: `Bearer ${tok}` };
    for (const [method, url] of [['POST', '/api/agent-tokens'], ['GET', '/api/agent-tokens'], ['POST', '/api/auth/password'], ['POST', '/api/account/delete']] as const) {
      const r = await t.app.inject({ method, url, headers: { ...bearer, 'content-type': 'application/json' }, payload: method === 'POST' ? '{}' : undefined });
      expect(r.statusCode, url).toBe(403);
      expect(r.json().code).toBe('human_only');
    }
  });

  it('a member cannot mint a spend token; revoked tokens stop working at once', async () => {
    const tok = await newToken('revoke-me');
    expect((await mcp(tok, 'ping')).status).toBe(200);
    const list = (await owner.get('/api/agent-tokens')).data.tokens;
    const row = list.find((x: any) => x.name === 'revoke-me');
    expect(row.prefix).toBe(tok.slice(0, 10));
    expect(JSON.stringify(list)).not.toContain(tok);
    expect((await owner.del(`/api/agent-tokens/${row.id}`)).statusCode).toBe(200);
    expect((await mcp(tok, 'ping')).status).toBe(401);
    const direct = await t.app.inject({ method: 'GET', url: '/api/projects', headers: { authorization: `Bearer ${tok}` } });
    expect(direct.statusCode).toBe(401);

    await owner.post('/api/members', { email: 'member@example.com', name: 'Member', role: 'member', tempPassword: 'member-temp-pass-1' });
    const member = new Client(t.app);
    expect((await member.post('/api/auth/signin', { email: 'member@example.com', password: 'member-temp-pass-1' })).statusCode).toBe(200);
    expect((await member.post('/api/agent-tokens', { name: 'm', canSpend: true })).statusCode).toBe(403);
    expect((await member.post('/api/agent-tokens', { name: 'm', canSpend: false })).statusCode).toBe(200);
  });
});

describe('MCP calls the owner made while connecting real accounts', () => {
  it('deletes a project with its confirmation body (DELETE carries a body)', async () => {
    const tok = await newToken('delete check');
    const p = await call(tok, 'post_projects', { body: { name: 'Throwaway', market: 'US', currency: 'USD' } });
    expect(p.isError, p.text).toBe(false);
    const wrong = await call(tok, 'delete_projects_by_id', { id: p.data.id, body: { confirm: 'nope' } });
    expect(wrong.isError).toBe(true);
    const ok = await call(tok, 'delete_projects_by_id', { id: p.data.id, body: { confirm: 'Throwaway' } });
    expect(ok.isError, ok.text).toBe(false);
  });

  it('sets the AI provider with the body its description gives', async () => {
    const tok = await newToken('ai settings check');
    const r = await call(tok, 'put_settings_ai', { body: { defaultProvider: 'ollama', defaultModel: null, sendProjectData: true, features: {} } });
    expect(r.isError, r.text).toBe(false);
  });
});
