import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppCtx } from '../context.js';
import { now, json, uid } from '../db/db.js';
import { getProject, campaignBasis, type ProjectRow } from '../services/projects.js';
import {
  createCampaign, edit, markReady, authorize, revokeAuthorization, beginPublish, publishSucceeded, publishFailed,
  pause, resume, changeLiveBudget, maxSpendCents, scheduledDays, validateConfig, invariantViolations,
  CampaignError, OBJECTIVES, AUTHORIZATION_TTL_MS, MIN_DAILY_CENTS, MAX_DAYS, type CampaignState, type CampaignConfig, type Platform,
} from '../core/campaign.js';
import { CAMPAIGN_ADAPTERS, PublishError } from '../providers/campaigns/index.js';
import { providerCtx, isConnected, providerErrorToHttp } from '../services/connections.js';
import { activity, audit } from '../services/audit.js';
import { HttpError } from '../http/errors.js';
import { requireRole } from '../http/auth.js';
import { PermanentJobError } from '../jobs/queue.js';
import { unavailable } from '../core/metrics.js';
import { publicMediaUrl } from './assets.js';
import type { CreativeContent } from '../generators/schemas.js';

interface CampaignRow { id: string; org_id: string; project_id: string; platform: string; state: string; based_on: string | null; created_at: string; updated_at: string; }

const CONNECTION: Record<Platform, string> = { meta: 'meta_ads', tiktok: 'tiktok_ads' };
const LIVE = ['publishing', 'published', 'paused'];

/** Live publishing is off in development and tests unless the operator turns it on explicitly. */
export function liveAllowed(ctx: AppCtx) {
  return ctx.cfg.devAllowLive || process.env.NODE_ENV === 'production';
}

function campaignError(e: unknown): never {
  if (e instanceof CampaignError) {
    const status = e.code === 'sample' || e.code === 'unauthorized' ? 403 : e.code === 'invalid' || e.code === 'key' ? 400 : 409;
    throw new HttpError(status, e.message, e.code);
  }
  throw e;
}

function load(ctx: AppCtx, orgId: string, id: string) {
  const row = ctx.db.get<CampaignRow>('SELECT * FROM campaigns WHERE id = ? AND org_id = ?', id, orgId);
  if (!row) throw new HttpError(404, 'Campaign not found.');
  return { row, state: json<CampaignState>(row.state, null as unknown as CampaignState) };
}

function save(ctx: AppCtx, id: string, s: CampaignState, basedOn?: string | null) {
  const v = invariantViolations(s);
  if (v.length) throw new Error(`Campaign invariant broken: ${v.join(', ')}`); // never persist a state that breaks the gate
  if (basedOn !== undefined) ctx.db.run('UPDATE campaigns SET state = ?, based_on = ?, updated_at = ? WHERE id = ?', JSON.stringify(s), basedOn, now(), id);
  else ctx.db.run('UPDATE campaigns SET state = ?, updated_at = ? WHERE id = ?', JSON.stringify(s), now(), id);
}

function today() { return new Date().toISOString().slice(0, 10); }
function addDays(iso: string, n: number) { return new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10); }

function approvedCreatives(ctx: AppCtx, p: ProjectRow) {
  const rows = ctx.db.all<{ id: string; title: string; approved_version: number; angle: string }>(`SELECT id, title, approved_version, angle FROM creatives WHERE project_id = ? AND status = 'approved' ORDER BY created_at`, p.id);
  return rows.map(r => {
    const v = ctx.db.get<{ content: string }>('SELECT content FROM creative_versions WHERE creative_id = ? AND version = ?', r.id, r.approved_version)!;
    const c = json<CreativeContent>(v.content, {} as CreativeContent);
    const video = ctx.db.get<{ id: string }>(`SELECT id FROM assets WHERE project_id = ? AND kind = 'creative_video' AND json_extract(meta, '$.creativeId') = ? AND json_extract(meta, '$.version') = ? ORDER BY created_at DESC LIMIT 1`, p.id, r.id, r.approved_version);
    return { id: r.id, title: r.title, angle: r.angle, version: r.approved_version, aspect: c.aspect, copy: c.platformCopy, headline: c.headline, primaryText: c.primaryText, image: c.scenes?.find(s => s.image)?.image ?? null, videoAssetId: video?.id ?? null };
  });
}

function storeUrl(ctx: AppCtx, p: ProjectRow): string {
  const s = ctx.db.get<{ published: string | null }>('SELECT published FROM stores WHERE project_id = ?', p.id);
  const url = json<{ url?: string }>(s?.published, {}).url;
  if (url) return url;
  // The sample never has a real store; a reserved .example address keeps the walkthrough complete without pointing anywhere real.
  if (p.is_sample) {
    const v = ctx.db.get<{ content: string }>('SELECT v.content FROM stores s JOIN store_versions v ON v.project_id = s.project_id AND v.version = COALESCE(s.approved_version, s.current_version) WHERE s.project_id = ?', p.id);
    const handle = json<{ seo?: { handle?: string } }>(v?.content, {}).seo?.handle || 'product';
    return `https://sample-store.example/products/${encodeURIComponent(handle)}`;
  }
  return '';
}

/** A draft prefilled from earlier stages. Nothing here can spend money. */
export function defaultConfig(ctx: AppCtx, p: ProjectRow, platform: Platform): CampaignConfig {
  const creatives = approvedCreatives(ctx, p);
  const first = creatives[0];
  // A fixed small starting budget, not derived from economics that may hold default assumptions.
  // It is only a draft value: nothing is spent until the owner authorizes the exact maximum.
  const daily = Math.max(MIN_DAILY_CENTS[platform], 500);
  const start = addDays(today(), 1);
  const market = p.market && /^[A-Z]{2}$/.test(p.market) ? [p.market] : [];
  return {
    name: `${p.name} · ${platform === 'meta' ? 'Meta' : 'TikTok'} test`,
    platform,
    objective: platform === 'meta' ? 'OUTCOME_SALES' : 'WEB_CONVERSIONS',
    destinationUrl: storeUrl(ctx, p),
    creativeIds: creatives.slice(0, 3).map(c => c.id),
    primaryText: platform === 'meta' ? first?.copy?.meta.primaryText ?? first?.primaryText ?? '' : first?.copy?.tiktok.adText ?? '',
    headline: platform === 'meta' ? first?.copy?.meta.headline ?? first?.headline ?? '' : (first?.headline ?? '').slice(0, 100),
    cta: 'SHOP_NOW',
    countries: market,
    ageMin: 18, ageMax: 65,
    placements: 'automatic',
    dailyBudgetCents: daily,
    currency: p.currency || 'USD',
    startDate: start,
    endDate: addDays(start, 6),
  };
}

function view(ctx: AppCtx, p: ProjectRow, row: CampaignRow) {
  const s = json<CampaignState>(row.state, null as unknown as CampaignState);
  const pubs = ctx.db.all<{ idempotency_key: string; status: string; external_ids: string; error: string | null; created_at: string; updated_at: string }>('SELECT idempotency_key, status, external_ids, error, created_at, updated_at FROM campaign_publications WHERE campaign_id = ? ORDER BY created_at', row.id);
  const m = ctx.db.get<{ fetched_at: string; metrics: string }>('SELECT fetched_at, metrics FROM campaign_metrics WHERE campaign_id = ? ORDER BY id DESC LIMIT 1', row.id);
  const basis = campaignBasis(ctx, p);
  const max = maxSpendCents(s.config);
  const job = ctx.db.get<{ id: string; status: string; progress: string | null; error: string | null }>(`SELECT id, status, progress, error FROM jobs WHERE kind = 'campaign.publish' AND json_extract(payload, '$.campaignId') = ? ORDER BY created_at DESC LIMIT 1`, row.id);
  const connected = isConnected(ctx, p.org_id, CONNECTION[s.config.platform]);
  return {
    id: row.id, status: s.status, config: s.config, configHash: s.configHash, authorization: s.authorization, isSample: s.isSample,
    maxSpendCents: max, days: scheduledDays(s.config), issues: validateConfig(s.config, { today: today() }),
    stale: !!(row.based_on && row.based_on !== basis) && !LIVE.includes(s.status),
    publications: pubs.map(x => ({ key: x.idempotency_key, status: x.status, error: x.error, externalIds: json(x.external_ids, {}), createdAt: x.created_at, updatedAt: x.updated_at })),
    metrics: m ? { fetchedAt: m.fetched_at, values: json(m.metrics, {}) } : null,
    connected, liveAllowed: liveAllowed(ctx), job,
    needsCheck: pubs.find(x => x.status === 'needs_check')?.idempotency_key ?? null,
    authorizationExpiresAt: s.authorization ? new Date(Date.parse(s.authorization.approvedAt) + AUTHORIZATION_TTL_MS).toISOString() : null,
    canPublish: !s.isSample && row.based_on === basis && connected && liveAllowed(ctx) && !pubs.some(x => x.status === 'needs_check') && (s.status === 'authorized' || (s.status === 'failed' && !!s.authorization)),
    createdAt: row.created_at, updatedAt: row.updated_at,
  };
}

/** Metric slots shown before any provider data exists: every one is "unavailable", never zero. */
const EMPTY_METRICS = ['spend', 'impressions', 'clicks', 'ctr', 'cpc', 'conversions', 'cpa', 'roas'];

export function registerLaunchRoutes(app: FastifyInstance, ctx: AppCtx) {
  const org = (req: { auth?: { orgId: string } }) => req.auth!.orgId;

  ctx.jobs.register('campaign.publish', async (job) => {
    const { campaignId, key, userId } = job.payload as { campaignId: string; key: string; userId: string };
    const { row, state } = load(ctx, job.job.org_id, campaignId);
    const p = getProject(ctx, row.org_id, row.project_id);
    const pub = state.publications.find(x => x.key === key);
    if (!pub || pub.status !== 'pending' || state.status !== 'publishing') return { skipped: true }; // already handled: idempotent
    const fail = (message: string, externalIds: Record<string, string> = {}, maybeLive = false) => {
      ctx.db.tx(() => {
        const cur = load(ctx, row.org_id, row.id).state;
        save(ctx, row.id, publishFailed(cur, key, message));
        // Keep every created ID. `needs_check` blocks any new publish until the owner confirms the ad account.
        ctx.db.run('UPDATE campaign_publications SET status = ?, error = ?, external_ids = ?, updated_at = ? WHERE idempotency_key = ?', maybeLive ? 'needs_check' : 'failed', message, JSON.stringify(externalIds), now(), key);
      });
      activity(ctx, { orgId: p.org_id, projectId: p.id, userId, action: 'launch.publish_failed', detail: { campaignId, error: message } });
    };
    if (state.isSample || !liveAllowed(ctx)) { fail(state.isSample ? 'Sample campaigns never publish.' : 'Live publishing is turned off on this server.'); throw new PermanentJobError('Publishing refused.'); }
    const adapter = CAMPAIGN_ADAPTERS[state.config.platform];
    const creatives = approvedCreatives(ctx, p).filter(c => state.config.creativeIds.includes(c.id)).map(c => ({
      id: c.id,
      videoUrl: c.videoAssetId ? publicMediaUrl(ctx, c.videoAssetId) : null,
      imageUrl: c.image?.startsWith('/api/assets/') ? publicMediaUrl(ctx, c.image.split('/')[3]) : c.image?.startsWith('https://') ? c.image : null,
    }));
    if (creatives.length !== state.config.creativeIds.length) { fail('A selected creative is no longer approved.'); throw new PermanentJobError('Creative not approved.'); }
    if (row.based_on !== campaignBasis(ctx, p)) { fail('The creatives, supplier, price or store changed after authorization. Nothing was sent.'); throw new PermanentJobError('Stale.'); }
    job.progress(`Creating paused ${state.config.platform === 'meta' ? 'Meta' : 'TikTok'} campaign, then activating it`);
    try {
      const res = await adapter.publish(providerCtx(ctx, p.org_id, CONNECTION[state.config.platform]), state.config, { maxSpendCents: state.authorization!.maxSpendCents, creatives, idempotencyKey: key });
      ctx.db.tx(() => {
        const cur = load(ctx, row.org_id, row.id).state;
        save(ctx, row.id, publishSucceeded(cur, key));
        ctx.db.run('UPDATE campaign_publications SET status = ?, external_ids = ?, updated_at = ? WHERE idempotency_key = ?', 'published', JSON.stringify(res.externalIds), now(), key);
      });
      activity(ctx, { orgId: p.org_id, projectId: p.id, userId, action: 'launch.published', detail: { campaignId, platform: state.config.platform } });
      return { externalIds: res.externalIds };
    } catch (e) {
      if (e instanceof Error && e.message.startsWith('Campaign invariant')) throw e;
      // Never retried automatically: a retry could duplicate objects at the provider.
      if (e instanceof PublishError) fail(e.message, e.externalIds, e.maybeLive);
      else fail(e instanceof Error ? e.message : String(e));
      throw new PermanentJobError(e instanceof Error ? e.message : String(e));
    }
  }, { manualRetry: false });

  /**
   * A publish whose job ended without reporting back (a restart mid-call, a
   * crash) has an unknown outcome at the provider. It is never re-run: the
   * publication becomes `needs_check` and new publishes wait for the owner.
   */
  function reconcileInterrupted(projectId: string) {
    const stuck = ctx.db.all<{ campaign_id: string; idempotency_key: string; org_id: string }>(
      `SELECT cp.campaign_id, cp.idempotency_key, c.org_id FROM campaign_publications cp JOIN campaigns c ON c.id = cp.campaign_id
       LEFT JOIN jobs j ON j.idempotency_key = 'publish-campaign:' || cp.idempotency_key
       WHERE c.project_id = ? AND cp.status = 'pending' AND (j.id IS NULL OR j.status IN ('failed', 'cancelled'))`, projectId);
    for (const s of stuck) ctx.db.tx(() => {
      const cur = load(ctx, s.org_id, s.campaign_id).state;
      const message = 'Publishing was interrupted before the ad platform answered. Check your ad account for this campaign before trying again.';
      if (cur.status === 'publishing') save(ctx, s.campaign_id, publishFailed(cur, s.idempotency_key, message));
      ctx.db.run(`UPDATE campaign_publications SET status = 'needs_check', error = ?, updated_at = ? WHERE idempotency_key = ?`, message, now(), s.idempotency_key);
    });
  }

  app.get('/api/projects/:id/launch', async (req) => {
    const p = getProject(ctx, org(req), (req.params as { id: string }).id);
    reconcileInterrupted(p.id);
    const rows = ctx.db.all<CampaignRow>('SELECT * FROM campaigns WHERE project_id = ? ORDER BY created_at', p.id);
    return {
      campaigns: rows.map(r => view(ctx, p, r)),
      creatives: approvedCreatives(ctx, p),
      destination: storeUrl(ctx, p),
      connections: { meta: isConnected(ctx, p.org_id, 'meta_ads'), tiktok: isConnected(ctx, p.org_id, 'tiktok_ads') },
      objectives: OBJECTIVES, minDailyCents: MIN_DAILY_CENTS, maxDays: MAX_DAYS, liveAllowed: liveAllowed(ctx), isSample: !!p.is_sample,
      emptyMetrics: Object.fromEntries(EMPTY_METRICS.map(k => [k, unavailable('No provider data yet')])),
    };
  });

  app.post('/api/projects/:id/campaigns', async (req) => {
    const p = getProject(ctx, org(req), (req.params as { id: string }).id);
    const { platform } = z.object({ platform: z.enum(['meta', 'tiktok']) }).parse(req.body);
    const cfg0 = defaultConfig(ctx, p, platform);
    const same = ctx.db.get<{ n: number }>(`SELECT COUNT(*) n FROM campaigns WHERE project_id = ? AND platform = ?`, p.id, platform)!.n;
    if (same > 0) cfg0.name = `${cfg0.name} (${same + 1})`.slice(0, 120);
    const state = createCampaign(cfg0, !!p.is_sample);
    const id = uid('cmp');
    ctx.db.run('INSERT INTO campaigns (id, org_id, project_id, platform, state, based_on, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)', id, p.org_id, p.id, platform, JSON.stringify(state), campaignBasis(ctx, p), now(), now());
    activity(ctx, { orgId: p.org_id, projectId: p.id, userId: req.auth!.userId, action: 'launch.draft_created', detail: { campaignId: id, platform } });
    return view(ctx, p, ctx.db.get<CampaignRow>('SELECT * FROM campaigns WHERE id = ?', id)!);
  });

  const ConfigPatch = z.object({
    name: z.string().max(200), objective: z.string(), destinationUrl: z.string().max(2000), creativeIds: z.array(z.string()).max(10),
    primaryText: z.string().max(2200), headline: z.string().max(100), cta: z.string().max(40), countries: z.array(z.string().length(2)).max(50),
    ageMin: z.number().int(), ageMax: z.number().int(), placements: z.enum(['automatic', 'feeds', 'stories_reels']),
    dailyBudgetCents: z.number().int().max(100_000_000), currency: z.string().length(3), startDate: z.string(), endDate: z.string(), pixelId: z.string().max(40).optional(),
  }).partial();

  app.put('/api/campaigns/:cid', async (req) => {
    const { row, state } = load(ctx, org(req), (req.params as { cid: string }).cid);
    const p = getProject(ctx, row.org_id, row.project_id);
    const patch = ConfigPatch.parse(req.body);
    if (patch.creativeIds) {
      const ok = new Set(approvedCreatives(ctx, p).map(c => c.id));
      if (patch.creativeIds.some(id => !ok.has(id))) throw new HttpError(400, 'Only approved creatives from this project can be used.');
    }
    let next: CampaignState;
    try { next = edit(state, { ...patch, countries: patch.countries?.map(c => c.toUpperCase()) }); } catch (e) { campaignError(e); }
    if (state.authorization && !next.authorization) activity(ctx, { orgId: p.org_id, projectId: p.id, userId: req.auth!.userId, action: 'launch.authorization_dropped', detail: { campaignId: row.id, reason: 'edited' } });
    // A real edit drops the authorization and accepts the current upstream state; a no-op edit changes nothing,
    // so it can never clear a stale flag while an authorization is kept.
    if (next === state) return view(ctx, p, row);
    save(ctx, row.id, next, campaignBasis(ctx, p));
    return view(ctx, p, ctx.db.get<CampaignRow>('SELECT * FROM campaigns WHERE id = ?', row.id)!);
  });

  app.post('/api/campaigns/:cid/validate', async (req) => {
    const { row, state } = load(ctx, org(req), (req.params as { cid: string }).cid);
    const p = getProject(ctx, row.org_id, row.project_id);
    let next: CampaignState;
    try { next = markReady(state, today()); } catch (e) { campaignError(e); }
    save(ctx, row.id, next, campaignBasis(ctx, p)); // reviewing the draft accepts the current upstream state
    return view(ctx, p, ctx.db.get<CampaignRow>('SELECT * FROM campaigns WHERE id = ?', row.id)!);
  });

  /**
   * The spend authorization. The user types the exact maximum they saw on the
   * review screen; it must equal daily budget × days for the current config.
   */
  app.post('/api/campaigns/:cid/authorize', async (req) => {
    requireRole(req, ['owner', 'admin']);
    const { row, state } = load(ctx, org(req), (req.params as { cid: string }).cid);
    const p = getProject(ctx, row.org_id, row.project_id);
    const { maxSpendCents: confirmed, acknowledge } = z.object({ maxSpendCents: z.number().int().positive(), acknowledge: z.literal(true) }).parse(req.body);
    void acknowledge;
    if (row.based_on !== campaignBasis(ctx, p)) throw new HttpError(409, 'The creatives, supplier, price or store changed since this campaign was reviewed. Review it again before authorizing.', 'stale');
    let next: CampaignState;
    try { next = authorize(state, { maxSpendCents: confirmed, approvedBy: req.auth!.userId, approvedAt: now() }); } catch (e) { campaignError(e); }
    save(ctx, row.id, next);
    audit(ctx, { orgId: p.org_id, userId: req.auth!.userId, action: 'campaign.spend_authorized', target: row.id, meta: { maxSpendCents: confirmed, currency: next.config.currency, configHash: next.configHash }, ip: req.ip });
    activity(ctx, { orgId: p.org_id, projectId: p.id, userId: req.auth!.userId, action: 'launch.authorized', detail: { campaignId: row.id, statement: next.authorization!.statement } });
    return view(ctx, p, ctx.db.get<CampaignRow>('SELECT * FROM campaigns WHERE id = ?', row.id)!);
  });

  app.post('/api/campaigns/:cid/revoke', async (req) => {
    const { row, state } = load(ctx, org(req), (req.params as { cid: string }).cid);
    const p = getProject(ctx, row.org_id, row.project_id);
    let next: CampaignState;
    try { next = revokeAuthorization(state); } catch (e) { campaignError(e); }
    save(ctx, row.id, next);
    activity(ctx, { orgId: p.org_id, projectId: p.id, userId: req.auth!.userId, action: 'launch.authorization_revoked', detail: { campaignId: row.id } });
    return view(ctx, p, ctx.db.get<CampaignRow>('SELECT * FROM campaigns WHERE id = ?', row.id)!);
  });

  /** Idempotent: the same key always returns the same publication; one live publication per campaign. */
  app.post('/api/campaigns/:cid/publish', async (req) => {
    requireRole(req, ['owner', 'admin']);
    const { key } = z.object({ key: z.string().min(8).max(100) }).parse(req.body);
    const { row } = load(ctx, org(req), (req.params as { cid: string }).cid);
    const p = getProject(ctx, row.org_id, row.project_id);
    const existing = ctx.db.get<{ campaign_id: string }>('SELECT campaign_id FROM campaign_publications WHERE idempotency_key = ?', key);
    if (existing && existing.campaign_id !== row.id) throw new HttpError(409, 'This request key belongs to another campaign.');
    reconcileInterrupted(p.id);
    if (!existing && row.based_on !== campaignBasis(ctx, p)) throw new HttpError(409, 'The creatives, supplier, price or store changed after you authorized this campaign. Review and authorize it again.', 'stale');
    if (!existing) {
      const open = ctx.db.get<{ n: number }>(`SELECT COUNT(*) n FROM campaign_publications WHERE campaign_id = ? AND status = 'needs_check'`, row.id)!.n;
      if (open) throw new HttpError(409, 'A previous attempt may have left this campaign running in your ad account. Check it there, then confirm on this page before publishing again.', 'needs_check');
      if (p.is_sample) throw new HttpError(403, 'Sample projects never publish campaigns.', 'sample');
      if (!liveAllowed(ctx)) throw new HttpError(403, 'Live publishing is turned off on this server (development or test mode).', 'live_disabled');
      if (!isConnected(ctx, p.org_id, CONNECTION[row.platform as Platform])) throw new HttpError(412, `Connect your ${row.platform === 'meta' ? 'Meta' : 'TikTok'} ad account first.`, 'missing_credentials');
    }
    const created = ctx.db.tx(() => {
      const cur = load(ctx, row.org_id, row.id).state;
      let next: CampaignState;
      try { next = beginPublish(cur, key, { now: new Date() }); } catch (e) { campaignError(e); }
      if (next === cur) return false;
      ctx.db.run('INSERT INTO campaign_publications (id, campaign_id, idempotency_key, config_hash, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?)', uid('pub'), row.id, key, next.configHash, 'pending', now(), now());
      save(ctx, row.id, next);
      return true;
    });
    if (created) {
      audit(ctx, { orgId: p.org_id, userId: req.auth!.userId, action: 'campaign.publish_requested', target: row.id, meta: { key }, ip: req.ip });
      ctx.jobs.enqueue({ orgId: p.org_id, projectId: p.id, kind: 'campaign.publish', payload: { campaignId: row.id, key, userId: req.auth!.userId }, idempotencyKey: `publish-campaign:${key}`, maxAttempts: 1 });
    }
    return { created, campaign: view(ctx, p, ctx.db.get<CampaignRow>('SELECT * FROM campaigns WHERE id = ?', row.id)!) };
  });

  /** The owner confirms they checked the ad account after an attempt with an unknown outcome. */
  app.post('/api/campaigns/:cid/publications/:key/checked', async (req) => {
    requireRole(req, ['owner', 'admin']);
    z.object({ confirm: z.literal(true) }).parse(req.body);
    const { row } = load(ctx, org(req), (req.params as { cid: string }).cid);
    const p = getProject(ctx, row.org_id, row.project_id);
    const key = (req.params as { key: string }).key;
    const r = ctx.db.run(`UPDATE campaign_publications SET status = 'failed', updated_at = ? WHERE campaign_id = ? AND idempotency_key = ? AND status = 'needs_check'`, now(), row.id, key);
    if (!r.changes) throw new HttpError(404, 'No attempt waiting for a check.');
    audit(ctx, { orgId: p.org_id, userId: req.auth!.userId, action: 'campaign.provider_checked', target: row.id, meta: { key }, ip: req.ip });
    return view(ctx, p, ctx.db.get<CampaignRow>('SELECT * FROM campaigns WHERE id = ?', row.id)!);
  });

  /** Anything that can make money move again checks the same things publishing does. */
  function assertCanSpend(p: ProjectRow, platform: Platform) {
    if (p.is_sample) throw new HttpError(403, 'Sample projects never spend.', 'sample');
    if (!liveAllowed(ctx)) throw new HttpError(403, 'Live publishing is turned off on this server.', 'live_disabled');
    if (!isConnected(ctx, p.org_id, CONNECTION[platform])) throw new HttpError(412, 'Connect the ad account first.', 'missing_credentials');
  }

  /** One provider-changing request per campaign at a time, so two budget changes cannot interleave. */
  const busy = new Set<string>();
  async function exclusive<T>(id: string, fn: () => Promise<T>): Promise<T> {
    if (busy.has(id)) throw new HttpError(409, 'Another change to this campaign is in progress. Try again in a moment.', 'busy');
    busy.add(id);
    try { return await fn(); } finally { busy.delete(id); }
  }

  async function providerStep(p: ProjectRow, state: CampaignState, rowId: string, fn: (ids: Record<string, string>) => Promise<void>) {
    const pub = ctx.db.get<{ external_ids: string }>(`SELECT external_ids FROM campaign_publications WHERE campaign_id = ? AND status = 'published' ORDER BY created_at DESC LIMIT 1`, rowId);
    if (!pub) throw new HttpError(409, 'No live publication for this campaign.');
    try { await fn(json(pub.external_ids, {})); } catch (e) { providerErrorToHttp(e); }
    void p; void state;
  }

  app.post('/api/campaigns/:cid/pause', async (req) => {
    const { row, state } = load(ctx, org(req), (req.params as { cid: string }).cid);
    const p = getProject(ctx, row.org_id, row.project_id);
    let next: CampaignState;
    try { next = pause(state); } catch (e) { campaignError(e); }
    await exclusive(row.id, async () => {
      await providerStep(p, state, row.id, ids => CAMPAIGN_ADAPTERS[state.config.platform].setStatus(providerCtx(ctx, p.org_id, CONNECTION[state.config.platform]), ids, 'paused'));
      save(ctx, row.id, next);
    });
    activity(ctx, { orgId: p.org_id, projectId: p.id, userId: req.auth!.userId, action: 'launch.paused', detail: { campaignId: row.id } });
    return view(ctx, p, ctx.db.get<CampaignRow>('SELECT * FROM campaigns WHERE id = ?', row.id)!);
  });

  app.post('/api/campaigns/:cid/resume', async (req) => {
    requireRole(req, ['owner', 'admin']);
    const { row, state } = load(ctx, org(req), (req.params as { cid: string }).cid);
    const p = getProject(ctx, row.org_id, row.project_id);
    let next: CampaignState;
    try { next = resume(state); } catch (e) { campaignError(e); }
    assertCanSpend(p, state.config.platform);
    await exclusive(row.id, async () => {
      await providerStep(p, state, row.id, ids => CAMPAIGN_ADAPTERS[state.config.platform].setStatus(providerCtx(ctx, p.org_id, CONNECTION[state.config.platform]), ids, 'active'));
      save(ctx, row.id, next);
    });
    activity(ctx, { orgId: p.org_id, projectId: p.id, userId: req.auth!.userId, action: 'launch.resumed', detail: { campaignId: row.id } });
    return view(ctx, p, ctx.db.get<CampaignRow>('SELECT * FROM campaigns WHERE id = ?', row.id)!);
  });

  /** Lowering applies at once; raising above the authorized maximum needs the new exact maximum confirmed. */
  app.post('/api/campaigns/:cid/budget', async (req) => {
    requireRole(req, ['owner', 'admin']);
    const { dailyBudgetCents, confirmMaxSpendCents } = z.object({ dailyBudgetCents: z.number().int().positive().max(100_000_000), confirmMaxSpendCents: z.number().int().positive().optional() }).parse(req.body);
    const { row } = load(ctx, org(req), (req.params as { cid: string }).cid);
    const p = getProject(ctx, row.org_id, row.project_id);
    const { state, next } = await exclusive(row.id, async () => {
      const state = load(ctx, row.org_id, row.id).state; // fresh, inside the lock
      let next: CampaignState;
      try {
        next = changeLiveBudget(state, dailyBudgetCents, confirmMaxSpendCents ? { maxSpendCents: confirmMaxSpendCents, approvedBy: req.auth!.userId, approvedAt: now() } : undefined, { today: today() });
      } catch (e) { campaignError(e); }
      const raising = next.authorization!.maxSpendCents > state.authorization!.maxSpendCents;
      if (raising) assertCanSpend(p, state.config.platform);
      const call = () => providerStep(p, state, row.id, ids => CAMPAIGN_ADAPTERS[state.config.platform].setDailyBudget(providerCtx(ctx, p.org_id, CONNECTION[state.config.platform]), ids, dailyBudgetCents, next.authorization!.maxSpendCents));
      // The recorded authorization is always at least what the provider was told:
      // an approved increase is saved before the call, a decrease only after it succeeded.
      if (raising) { save(ctx, row.id, next); await call(); }
      else { await call(); save(ctx, row.id, next); }
      return { state, next };
    });
    if (next.authorization!.maxSpendCents !== state.authorization!.maxSpendCents) audit(ctx, { orgId: p.org_id, userId: req.auth!.userId, action: 'campaign.budget_increase_authorized', target: row.id, meta: { maxSpendCents: next.authorization!.maxSpendCents }, ip: req.ip });
    activity(ctx, { orgId: p.org_id, projectId: p.id, userId: req.auth!.userId, action: 'launch.budget_changed', detail: { campaignId: row.id, dailyBudgetCents } });
    return view(ctx, p, ctx.db.get<CampaignRow>('SELECT * FROM campaigns WHERE id = ?', row.id)!);
  });

  /** Metrics come only from the provider. Nothing is estimated for a live campaign. */
  app.post('/api/campaigns/:cid/metrics/sync', async (req) => {
    const { row, state } = load(ctx, org(req), (req.params as { cid: string }).cid);
    const p = getProject(ctx, row.org_id, row.project_id);
    let values: Record<string, unknown> = {};
    await providerStep(p, state, row.id, async ids => { values = await CAMPAIGN_ADAPTERS[state.config.platform].metrics(providerCtx(ctx, p.org_id, CONNECTION[state.config.platform]), ids); });
    ctx.db.run('INSERT INTO campaign_metrics (campaign_id, fetched_at, metrics) VALUES (?,?,?)', row.id, now(), JSON.stringify(values));
    return view(ctx, p, row);
  });

  app.post('/api/campaigns/:cid/duplicate', async (req) => {
    const { row, state } = load(ctx, org(req), (req.params as { cid: string }).cid);
    const p = getProject(ctx, row.org_id, row.project_id);
    const copy = createCampaign({ ...state.config, name: `${state.config.name} (copy)` }, !!p.is_sample);
    const id = uid('cmp');
    ctx.db.run('INSERT INTO campaigns (id, org_id, project_id, platform, state, based_on, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)', id, p.org_id, p.id, row.platform, JSON.stringify(copy), campaignBasis(ctx, p), now(), now());
    return view(ctx, p, ctx.db.get<CampaignRow>('SELECT * FROM campaigns WHERE id = ?', id)!);
  });

  app.delete('/api/campaigns/:cid', async (req) => {
    const { row, state } = load(ctx, org(req), (req.params as { cid: string }).cid);
    if (LIVE.includes(state.status)) throw new HttpError(409, 'Pause the campaign in the ad platform first; live campaigns are kept for the record.');
    if (ctx.db.get(`SELECT 1 FROM campaign_publications WHERE campaign_id = ? AND status = 'published'`, row.id)) throw new HttpError(409, 'Published campaigns are kept for the record.');
    ctx.db.run('DELETE FROM campaigns WHERE id = ?', row.id);
    return { ok: true };
  });
}
