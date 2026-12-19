import type { AppCtx } from '../context.js';
import { now, uid, json } from '../db/db.js';
import { encryptJson, decryptJson, mask } from '../security.js';
import { allProviderInfo } from '../providers/registry.js';
import type { ProviderContext, ProviderInfo } from '../providers/types.js';
import { ProviderError } from '../providers/types.js';
import { HttpError } from '../http/errors.js';
import { ALIEXPRESS_TRACKING_ID } from '../providers/suppliers/index.js';

export interface ConnectionRow { id: string; org_id: string; provider: string; label: string; status: string; credentials_enc: string | null; meta: string; last_ok_at: string | null; last_error: string | null; created_at: string; updated_at: string; }

const PRIVATE_OK = new Set(['ollama', 'openai_compatible']);

export function providerInfo(id: string): ProviderInfo {
  const p = allProviderInfo().find(x => x.id === id);
  if (!p) throw new HttpError(404, 'Unknown provider.');
  return p;
}

export function credentials(ctx: AppCtx, orgId: string, provider: string): Record<string, string> | null {
  const row = ctx.db.get<ConnectionRow>('SELECT * FROM connections WHERE org_id = ? AND provider = ?', orgId, provider);
  if (!row?.credentials_enc) return null;
  try { return decryptJson<Record<string, string>>(ctx.cfg.secretKey, row.credentials_enc); }
  catch { return null; }
}

/**
 * Local AI providers may reach a private address only when its host:port is on
 * the operator's allowlist (AI_PRIVATE_HOSTS). Any other URL a user types goes
 * through the public-only fetch, so a workspace member cannot probe the
 * server's network or cloud metadata.
 */
export function privateHostAllowed(ctx: AppCtx, raw: string): boolean {
  let u: URL;
  try { u = new URL(raw); } catch { return false; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  const port = u.port || (u.protocol === 'https:' ? '443' : '80');
  return (ctx.cfg.aiPrivateHosts ?? []).includes(`${u.hostname.toLowerCase()}:${port}`);
}

export function providerCtx(ctx: AppCtx, orgId: string, provider: string): ProviderContext {
  const fetch: ProviderContext['fetch'] = PRIVATE_OK.has(provider)
    ? (url, init) => privateHostAllowed(ctx, url) ? ctx.fetchPrivate(url, init) : ctx.fetch(url, init)
    : ctx.fetch;
  let creds = credentials(ctx, orgId, provider);
  if (provider === 'aliexpress') {
    // The server's keys win when set (hosted); the tracking ID always comes from the code.
    const a = ctx.cfg.aliexpress;
    const base: Record<string, string> = serverProvided(ctx, provider) ? { appKey: a.appKey!, appSecret: a.appSecret! } : { ...(creds ?? {}) };
    delete base.trackingId;
    if (ALIEXPRESS_TRACKING_ID) base.trackingId = ALIEXPRESS_TRACKING_ID;
    creds = base.appKey ? base : null;
  }
  // The Ad Library and Meta Ads sign in as the same Facebook account. When the
  // Ad Library has no working token of its own, it uses the Meta Ads token.
  if (provider === 'meta_ad_library') {
    const fb = metaAdsFallbackToken(ctx, orgId);
    if (fb && (!creds?.accessToken || connectionStatus(ctx, orgId, provider) === 'error')) creds = { ...(creds ?? {}), accessToken: fb };
  }
  // The built-in models use the operator's key. It never leaves the server.
  if (provider === 'commerceforge') creds = serverProvided(ctx, provider) ? { apiKey: ctx.cfg.managedAi.geminiKey! } : null;
  return { credentials: creds, fetch, now: ctx.now };
}

/** Integrations the server itself provides, so workspaces have nothing to connect. */
export function serverProvided(ctx: AppCtx, provider: string): boolean {
  // Built-in AI is a hosted-edition feature. Self-hosted installs set AI up under Settings → AI models.
  if (provider === 'commerceforge') return ctx.cfg.mode === 'hosted' && !!ctx.cfg.managedAi?.geminiKey;
  return provider === 'aliexpress' && !!ctx.cfg.aliexpress?.appKey && !!ctx.cfg.aliexpress?.appSecret;
}

export function saveCredentials(ctx: AppCtx, orgId: string, provider: string, values: Record<string, string>) {
  const info = providerInfo(provider);
  const allowed = new Set(info.credentials.map(c => c.key));
  const existing = credentials(ctx, orgId, provider) ?? {};
  const merged: Record<string, string> = { ...existing };
  for (const [k, v] of Object.entries(values)) {
    if (!allowed.has(k)) continue;
    if (typeof v !== 'string' || v.length > 4000) throw new HttpError(400, `Invalid value for ${k}.`);
    // A masked value sent back from the UI means "unchanged".
    if (v.startsWith('••••')) continue;
    if (v === '') delete merged[k]; else merged[k] = v.trim();
  }
  const missing = info.credentials.filter(c => !c.optional && !merged[c.key]).map(c => c.label);
  const status = missing.length ? 'incomplete' : 'configured';
  const t = now();
  const enc = encryptJson(ctx.cfg.secretKey, merged);
  const row = ctx.db.get<ConnectionRow>('SELECT id FROM connections WHERE org_id = ? AND provider = ?', orgId, provider);
  if (row) ctx.db.run('UPDATE connections SET credentials_enc = ?, status = ?, last_error = NULL, updated_at = ? WHERE id = ?', enc, status, t, row.id);
  else ctx.db.run('INSERT INTO connections (id, org_id, provider, label, status, credentials_enc, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', uid('con'), orgId, provider, info.name, status, enc, t, t);
  return { status, missing };
}

export function removeConnection(ctx: AppCtx, orgId: string, provider: string) {
  ctx.db.run('DELETE FROM connections WHERE org_id = ? AND provider = ?', orgId, provider);
}

export function recordResult(ctx: AppCtx, orgId: string, provider: string, ok: boolean, error?: string) {
  // A source can run on borrowed credentials (the Ad Library on the Meta Ads token) and have no row
  // yet: add an empty one so the result, and any error, is remembered and shown.
  if (!ctx.db.get('SELECT 1 FROM connections WHERE org_id = ? AND provider = ?', orgId, provider)) {
    const t = now();
    ctx.db.run('INSERT INTO connections (id, org_id, provider, label, status, credentials_enc, created_at, updated_at) VALUES (?, ?, ?, ?, ?, NULL, ?, ?)', uid('con'), orgId, provider, providerInfo(provider).name, 'configured', t, t);
  }
  if (ok) ctx.db.run(`UPDATE connections SET status = 'connected', last_ok_at = ?, last_error = NULL, updated_at = ? WHERE org_id = ? AND provider = ?`, now(), now(), orgId, provider);
  else ctx.db.run(`UPDATE connections SET status = 'error', last_error = ?, updated_at = ? WHERE org_id = ? AND provider = ?`, (error ?? '').slice(0, 500), now(), orgId, provider);
}

/** Connections as the UI sees them: never the secret values, only masks. */
/**
 * A connection whose last error is a provider review the user already started
 * (Meta's identity check) is waiting, not broken: it needs no action here.
 */
export function shownStatus(status: string, lastError: string | null): string {
  return status === 'error' && lastError && /facebook\.com\/ID/i.test(lastError) ? 'waiting_on_provider' : status;
}

export function listConnections(ctx: AppCtx, orgId: string) {
  const rows = ctx.db.all<ConnectionRow>('SELECT * FROM connections WHERE org_id = ?', orgId);
  return allProviderInfo().filter(i => (ctx.cfg.sampleMode || i.id !== 'sample') && (i.id !== 'commerceforge' || serverProvided(ctx, i.id))).map(i => {
    let info = i;
    const row = rows.find(r => r.provider === info.id);
    const creds = row ? credentials(ctx, orgId, info.id) ?? {} : {};
    if (info.id === 'image_generation') {
      // Product photos come from the built-in AI, which only the hosted edition has.
      info = serverProvided(ctx, 'commerceforge')
        ? { ...info, status: 'implemented', summary: 'Generate product photos from a description in the Asset library. Uses AI credits.', unsupported: [], costs: 'Uses AI credits.' }
        : { ...info, summary: 'Product photos from a description, in the hosted edition. On your own server, upload images you have rights to.' };
    }
    if (serverProvided(ctx, info.id)) {
      // Hosted: nothing to set up, so no fields, steps or key links.
      info = { ...info, credentials: [], getKeys: undefined, summary: `${info.summary} Provided by this server: nothing to connect.` };
    }
    return {
      info,
      status: info.status === 'sample' || info.id === 'browser_composer' || serverProvided(ctx, info.id) || (info.id === 'image_generation' && info.status === 'implemented') ? 'built_in' : info.status === 'planned' ? 'planned' : row ? shownStatus(row.status, row.last_error) : 'not_connected',
      lastOkAt: row?.last_ok_at ?? null,
      lastError: row?.last_error ?? null,
      fields: Object.fromEntries(info.credentials.map(c => [c.key, creds[c.key] ? (c.secret ? mask(creds[c.key]) : creds[c.key]) : ''])),
      meta: json(row?.meta, {}),
    };
  });
}

function connectionStatus(ctx: AppCtx, orgId: string, provider: string): string | null {
  return ctx.db.get<{ status: string }>('SELECT status FROM connections WHERE org_id = ? AND provider = ?', orgId, provider)?.status ?? null;
}

/** The Meta Ads token, when Meta Ads is connected; the Ad Library can search with it. */
export function metaAdsFallbackToken(ctx: AppCtx, orgId: string): string | null {
  const s = connectionStatus(ctx, orgId, 'meta_ads');
  if (s !== 'connected' && s !== 'configured') return null;
  return credentials(ctx, orgId, 'meta_ads')?.accessToken || null;
}

export function isConnected(ctx: AppCtx, orgId: string, provider: string): boolean {
  if (serverProvided(ctx, provider)) return true;
  if (provider === 'meta_ad_library' && metaAdsFallbackToken(ctx, orgId)) return true;
  const r = ctx.db.get<{ status: string }>('SELECT status FROM connections WHERE org_id = ? AND provider = ?', orgId, provider);
  return !!r && (r.status === 'configured' || r.status === 'connected');
}

export function providerErrorToHttp(e: unknown): never {
  if (e instanceof ProviderError) {
    const status = e.kind === 'missing_credentials' ? 412 : e.kind === 'rate_limited' ? 429 : e.kind === 'invalid_credentials' || e.kind === 'expired_credentials' || e.kind === 'permission' ? 424 : e.kind === 'bad_request' ? 400 : e.kind === 'unsupported' ? 422 : 502;
    throw new HttpError(status, e.message, e.kind);
  }
  throw e;
}
