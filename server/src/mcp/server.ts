/**
 * MCP endpoint (Streamable HTTP, stateless, JSON responses) at POST /mcp.
 *
 * Every /api route of the app is a tool. A tool call is run through the same route with
 * app.inject and the caller's agent token, so roles, plan limits, validation, the spend
 * authorization and the agent policy (http/agentPolicy.ts) apply exactly as they do in the app.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AppCtx } from '../context.js';
import { loadAgentAuth } from '../http/auth.js';
import { humanOnly, spendRule } from '../http/agentPolicy.js';
import { DESCRIPTIONS, NOT_TOOLS, toolName, type RouteTool } from './catalog.js';

const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const MAX_EMBED = 8 * 1024 * 1024;
const VERSION = '0.1.0';

const INSTRUCTIONS = `CommerceForge runs a dropshipping product through five stages: Discover (ad research), Source (suppliers and unit economics), Build (Shopify store draft), Create (original video ads) and Launch (Meta and TikTok campaigns).
Every action of the app is a tool here, named after its HTTP route. Path parameters are top-level arguments; send JSON bodies in "body" and query strings in "query".
Typical run: get_auth_me → post_onboarding_sample (or post_projects) → post_discover_search → get_discover_groups → post_projects_by_id_select_group → post_projects_by_id_source_search → put_projects_by_id_source_selection → post_projects_by_id_build_generate → post_projects_by_id_build_approve → post_projects_by_id_create_concepts → post_projects_by_id_create_by_cid_status → post_projects_by_id_create_by_cid_render → post_projects_by_id_campaigns → post_campaigns_by_cid_validate.
Long work returns a jobId; call wait_for_job with it.
Numbers carry their source. Never present a missing metric as zero, and never invent sales, revenue, ROAS or spend.
Ad spend: authorizing a maximum, publishing, resuming and raising budgets need a token with the spend permission, and the exact maximum returned by validate. Without that permission, stop at validate and tell the person what to approve in the app.`;

type Json = Record<string, unknown>;
interface RpcReq { jsonrpc: '2.0'; id?: string | number | null; method: string; params?: Json }

const rpcError = (id: RpcReq['id'], code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

export function buildTools(routes: { method: string; url: string }[]): RouteTool[] {
  const skip = new Set(NOT_TOOLS.map(n => n.route));
  const seen = new Set<string>();
  const out: RouteTool[] = [];
  for (const r of routes) {
    if (!r.url.startsWith('/api/') || r.method === 'HEAD' || r.method === 'OPTIONS') continue;
    const key = `${r.method} ${r.url}`;
    if (skip.has(key) || seen.has(key)) continue;
    seen.add(key);
    // Human-only routes are tested with a sample path, since the policy matches concrete paths.
    if (humanOnly(r.method, r.url.replace(/:([A-Za-z]+)/g, 'x'))) continue;
    const spend = spendRule(r.method, r.url.replace(/:([A-Za-z]+)/g, 'x'));
    const base = DESCRIPTIONS[key] ?? `${r.method} ${r.url}`;
    out.push({
      name: toolName(r.method, r.url), method: r.method, path: r.url,
      params: [...r.url.matchAll(/:([A-Za-z]+)/g)].map(m => m[1]),
      description: spend && !base.includes('spend permission') ? `${base} Needs a token with the spend permission.` : base,
      destructive: r.method === 'DELETE', readOnly: r.method === 'GET',
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

function inputSchema(t: RouteTool) {
  const props: Json = {};
  for (const p of t.params) props[p] = { type: 'string', description: `The ${p} in ${t.path}` };
  props.query = { type: 'object', description: 'Query string parameters.', additionalProperties: true };
  // DELETE takes a body too: deleting a project needs {"confirm": "<project name>"}.
  if (t.method !== 'GET') props.body = { type: 'object', description: 'JSON request body; see the tool description.', additionalProperties: true };
  if (t.method === 'POST' && t.path === '/api/assets') {
    props.fileBase64 = { type: 'string', description: 'The file, base64 encoded. Sent as the request body instead of "body".' };
    props.contentType = { type: 'string', description: 'MIME type of the file, for example image/png or video/mp4.' };
  }
  return { type: 'object', properties: props, required: t.params };
}

const WAIT_TOOL = {
  name: 'wait_for_job',
  description: 'Wait until a background job (store generation, concept writing, render, publish, search) finishes, up to timeoutSeconds (default 60, max 300). Returns the job with its result or error.',
  inputSchema: { type: 'object', properties: { jobId: { type: 'string' }, timeoutSeconds: { type: 'number' } }, required: ['jobId'] },
  annotations: { readOnlyHint: true },
};

async function callRoute(app: FastifyInstance, auth: string, t: RouteTool, args: Json) {
  let url = t.path;
  for (const p of t.params) {
    const v = args[p];
    if (typeof v !== 'string' || !v) return { isError: true, content: [{ type: 'text', text: `Missing argument "${p}".` }] };
    url = url.replace(`:${p}`, encodeURIComponent(v));
  }
  const query: Record<string, string> = {};
  for (const [k, v] of Object.entries((args.query as Json) ?? {})) if (v !== undefined && v !== null) query[k] = typeof v === 'string' ? v : JSON.stringify(v);
  const headers: Record<string, string> = { authorization: auth };
  let payload: string | Buffer | undefined;
  if (typeof args.fileBase64 === 'string') {
    payload = Buffer.from(args.fileBase64, 'base64');
    headers['content-type'] = typeof args.contentType === 'string' ? args.contentType : 'application/octet-stream';
  } else if (t.method !== 'GET' && (t.method !== 'DELETE' || args.body !== undefined)) {
    payload = JSON.stringify(args.body ?? {});
    headers['content-type'] = 'application/json';
  }
  const res = await app.inject({ method: t.method as 'GET', url, query, headers, payload });
  const type = String(res.headers['content-type'] ?? '');
  const isError = res.statusCode >= 400;
  if (type.includes('application/json') || !res.rawPayload.length) {
    const text = res.rawPayload.length ? JSON.stringify(JSON.parse(res.body), null, 1) : '{}';
    return { isError, content: [{ type: 'text', text: isError ? `HTTP ${res.statusCode}: ${text}` : text }] };
  }
  if (type.startsWith('text/') || type.includes('csv') || type.includes('svg')) return { isError, content: [{ type: 'text', text: res.body }] };
  const mime = type.split(';')[0] || 'application/octet-stream';
  if (res.rawPayload.length > MAX_EMBED) {
    return { isError, content: [{ type: 'text', text: `${mime}, ${res.rawPayload.length} bytes: too large to return here. Download it from ${url} with the same Authorization header.` }] };
  }
  const data = res.rawPayload.toString('base64');
  if (mime.startsWith('image/')) return { isError, content: [{ type: 'image', data, mimeType: mime }] };
  return { isError, content: [{ type: 'resource', resource: { uri: `commerceforge:${url}`, mimeType: mime, blob: data } }] };
}

async function waitForJob(app: FastifyInstance, auth: string, args: Json) {
  const jobId = String(args.jobId ?? '');
  const end = Date.now() + Math.min(300, Math.max(1, Number(args.timeoutSeconds) || 60)) * 1000;
  for (;;) {
    const res = await app.inject({ method: 'GET', url: `/api/jobs/${encodeURIComponent(jobId)}`, headers: { authorization: auth } });
    if (res.statusCode >= 400) return { isError: true, content: [{ type: 'text', text: `HTTP ${res.statusCode}: ${res.body}` }] };
    const job = res.json() as { status: string };
    if (['succeeded', 'failed', 'cancelled'].includes(job.status) || Date.now() > end) {
      return { isError: job.status === 'failed', content: [{ type: 'text', text: JSON.stringify(job, null, 1) }] };
    }
    await new Promise(r => setTimeout(r, 500));
  }
}

export function registerMcp(app: FastifyInstance, ctx: AppCtx, routes: { method: string; url: string }[], resourceMetadataUrl?: () => string) {
  let tools: RouteTool[] | null = null;
  const toolList = () => (tools ??= buildTools(routes));

  const unauthorized = (reply: FastifyReply, message: string) =>
    reply.status(401).header('www-authenticate', `Bearer realm="CommerceForge"${resourceMetadataUrl ? `, resource_metadata="${resourceMetadataUrl()}"` : ''}`).send(rpcError(null, -32001, message));

  async function handle(req: FastifyRequest, msg: RpcReq, auth: string) {
    const id = msg.id;
    switch (msg.method) {
      case 'initialize': {
        const asked = String(msg.params?.protocolVersion ?? '');
        return { jsonrpc: '2.0', id, result: {
          protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'commerceforge', title: 'CommerceForge', version: VERSION },
          instructions: INSTRUCTIONS,
        } };
      }
      case 'ping': return { jsonrpc: '2.0', id, result: {} };
      case 'tools/list':
        return { jsonrpc: '2.0', id, result: { tools: [WAIT_TOOL, ...toolList().map(t => ({
          name: t.name, title: `${t.method} ${t.path}`, description: t.description, inputSchema: inputSchema(t),
          annotations: { readOnlyHint: t.readOnly, destructiveHint: t.destructive, idempotentHint: t.method === 'GET' || t.method === 'PUT', openWorldHint: true },
        }))] } };
      case 'tools/call': {
        const name = String(msg.params?.name ?? '');
        const args = (msg.params?.arguments as Json) ?? {};
        if (name === WAIT_TOOL.name) return { jsonrpc: '2.0', id, result: await waitForJob(app, auth, args) };
        const t = toolList().find(x => x.name === name);
        if (!t) return rpcError(id, -32602, `Unknown tool ${name}.`);
        req.log?.info({ tool: name }, 'mcp tool call');
        return { jsonrpc: '2.0', id, result: await callRoute(app, auth, t, args) };
      }
      case 'resources/list': return { jsonrpc: '2.0', id, result: { resources: [] } };
      case 'prompts/list': return { jsonrpc: '2.0', id, result: { prompts: [] } };
      default: return rpcError(id, -32601, `Method ${msg.method} is not supported.`);
    }
  }

  app.post('/mcp', async (req, reply) => {
    reply.header('cache-control', 'no-store');
    const auth = req.headers.authorization ?? '';
    if (!auth) return unauthorized(reply, 'Connect with OAuth (ChatGPT, Claude and other connector apps do this for you) or send an agent token: Authorization: Bearer cfa_… from Settings → Agents (MCP).');
    if (!loadAgentAuth(ctx, auth)) return unauthorized(reply, 'This agent token is not valid or was revoked.');
    const body = req.body as RpcReq | RpcReq[] | undefined;
    const batch = Array.isArray(body) ? body : [body];
    const out = [];
    for (const m of batch) {
      if (!m || m.jsonrpc !== '2.0' || typeof m.method !== 'string') { out.push(rpcError(null, -32600, 'Invalid JSON-RPC request.')); continue; }
      if (m.id === undefined) continue; // notifications (notifications/initialized, cancelled) need no answer
      try { out.push(await handle(req, m, auth)); }
      catch (e) { out.push(rpcError(m.id, -32603, (e as Error).message)); }
    }
    if (!out.length) return reply.status(202).send();
    return reply.send(Array.isArray(body) ? out : out[0]);
  });
  // No server-initiated stream: this server only answers requests.
  app.get('/mcp', async (_req, reply) => reply.status(405).header('allow', 'POST').send({ error: 'Use POST for MCP requests.' }));
  app.delete('/mcp', async (_req, reply) => reply.status(405).header('allow', 'POST').send({ error: 'This MCP server keeps no sessions.' }));

  return { tools: toolList };
}
