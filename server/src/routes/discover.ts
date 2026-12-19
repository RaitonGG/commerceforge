import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppCtx } from '../context.js';
import { now, uid, json } from '../db/db.js';
import { searchProvider, listAds, listGroups, listStores, getAd, adView, getGroup, groupAdIds, setOverride, pinGroup, regroup, type ListFilters } from '../services/discover.js';
import { ADS_PROVIDERS } from '../providers/registry.js';
import { isConnected } from '../services/connections.js';
import { DEFAULT_WEIGHTS, SIGNAL_LABELS } from '../core/opportunity.js';
import { HttpError } from '../http/errors.js';

const csv = (v: unknown) => typeof v === 'string' && v ? v.split(',').map(s => s.trim()).filter(Boolean) : undefined;
const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const Search = z.object({
  provider: z.string(),
  q: z.string().trim().max(100).default(''),
  countries: z.array(z.string().regex(/^[A-Z]{2}$/)).max(30).default([]),
  languages: z.array(z.string().regex(/^[a-z]{2}$/)).max(10).optional(),
  platform: z.array(z.string()).max(5).optional(),
  activeStatus: z.enum(['active', 'inactive', 'all']).optional(),
  dateFrom: iso.optional(), dateTo: iso.optional(),
  mediaType: z.enum(['all', 'image', 'video']).optional(),
  advertiser: z.string().max(100).optional(),
  cursor: z.string().max(500).nullable().optional(),
  limit: z.number().int().min(1).max(100).optional(),
});

const Weights = z.object(Object.fromEntries(Object.keys(DEFAULT_WEIGHTS).map(k => [k, z.number().min(0).max(100)])) as Record<keyof typeof DEFAULT_WEIGHTS, z.ZodNumber>);

export function registerDiscoverRoutes(app: FastifyInstance, ctx: AppCtx) {
  const org = (req: { auth?: { orgId: string } }) => req.auth!.orgId;
  const settings = (orgId: string) => json<{ discover?: { weights?: typeof DEFAULT_WEIGHTS } }>(ctx.db.get<{ settings: string }>('SELECT settings FROM orgs WHERE id = ?', orgId)?.settings, {});

  app.get('/api/discover/providers', async (req) => ADS_PROVIDERS
    .filter(p => p.info.id !== 'sample' || ctx.cfg.sampleMode)
    .map(p => {
      const row = ctx.db.get<{ status: string; last_error: string | null }>('SELECT status, last_error FROM connections WHERE org_id = ? AND provider = ?', org(req), p.info.id);
      return {
        id: p.info.id, name: p.info.name, status: p.info.status, connected: p.info.id === 'sample' || isConnected(ctx, org(req), p.info.id),
        // Why the last search or test failed, so the page can say what is missing instead of "not connected".
        lastError: row?.status === 'error' ? row.last_error : null,
        supportedFilters: p.supportedFilters, limitations: p.info.limitations, unsupported: p.info.unsupported,
      };
    }));

  app.post('/api/discover/search', async (req) => {
    const body = Search.parse(req.body);
    const { provider, ...q } = body;
    return searchProvider(ctx, org(req), req.auth!.userId, provider, q);
  });

  app.get('/api/discover/ads', async (req) => {
    const q = req.query as Record<string, string>;
    const f: ListFilters = {
      q: q.q, platform: csv(q.platform), country: csv(q.country), language: q.language, active: q.active as ListFilters['active'], format: q.format,
      advertiser: q.advertiser, domain: q.domain, from: q.from, to: q.to, provider: q.provider,
      minDuration: q.minDuration ? Number(q.minDuration) : undefined, maxDuration: q.maxDuration ? Number(q.maxDuration) : undefined,
      minRunDays: q.minRunDays ? Number(q.minRunDays) : undefined, minReach: q.minReach ? Number(q.minReach) : undefined,
      favorites: q.favorites === 'true', collection: q.collection, sort: q.sort as ListFilters['sort'],
      limit: q.limit ? Number(q.limit) : undefined, offset: q.offset ? Number(q.offset) : undefined, includeSample: q.includeSample === undefined ? ctx.cfg.sampleMode : q.includeSample !== 'false',
    };
    return listAds(ctx, org(req), f);
  });

  app.get('/api/discover/ads/:id', async (req) => {
    const a = getAd(ctx, org(req), (req.params as { id: string }).id);
    const fav = !!ctx.db.get('SELECT 1 FROM favorites WHERE org_id = ? AND ad_id = ?', a.org_id, a.id);
    const group = ctx.db.get<{ id: string; name: string }>('SELECT g.id, g.name FROM product_groups g JOIN group_members gm ON gm.group_id = g.id WHERE gm.ad_id = ? AND g.org_id = ?', a.id, a.org_id);
    const observations = ctx.db.all<{ observed_at: string; active: number | null }>('SELECT observed_at, active FROM ad_observations WHERE ad_id = ? ORDER BY observed_at DESC LIMIT 30', a.id);
    const projects = ctx.db.all<{ id: string; name: string; role: string }>('SELECT p.id, p.name, pa.role FROM project_ads pa JOIN projects p ON p.id = pa.project_id WHERE pa.ad_id = ? AND p.org_id = ?', a.id, a.org_id);
    const collections = ctx.db.all<{ id: string }>('SELECT collection_id id FROM collection_items ci JOIN collections c ON c.id = ci.collection_id WHERE ci.ad_id = ? AND c.org_id = ?', a.id, a.org_id).map(c => c.id);
    return { ...adView(ctx, a, { favorite: fav, groupId: group?.id }), group: group ?? null, observations, projects, collections };
  });

  app.post('/api/discover/ads/:id/favorite', async (req) => {
    const a = getAd(ctx, org(req), (req.params as { id: string }).id);
    const { on } = z.object({ on: z.boolean() }).parse(req.body);
    if (on) ctx.db.run('INSERT OR IGNORE INTO favorites (org_id, ad_id, added_at) VALUES (?, ?, ?)', a.org_id, a.id, now());
    else ctx.db.run('DELETE FROM favorites WHERE org_id = ? AND ad_id = ?', a.org_id, a.id);
    return { ok: true, favorite: on };
  });

  // Groups ------------------------------------------------------------------------------
  app.get('/api/discover/groups', async (req) => {
    const q = req.query as Record<string, string>;
    const s = settings(org(req));
    return { groups: listGroups(ctx, org(req), { includeSample: q.includeSample === undefined ? ctx.cfg.sampleMode : q.includeSample !== 'false', weights: s.discover?.weights ?? DEFAULT_WEIGHTS, q: q.q }), weights: s.discover?.weights ?? DEFAULT_WEIGHTS, defaults: DEFAULT_WEIGHTS, labels: SIGNAL_LABELS };
  });

  app.get('/api/discover/stores', async (req) => {
    const q = req.query as Record<string, string>;
    return { stores: listStores(ctx, org(req), { includeSample: q.includeSample === undefined ? ctx.cfg.sampleMode : q.includeSample !== 'false' }) };
  });

  app.put('/api/discover/weights', async (req) => {
    const w = Weights.parse(req.body);
    const o = org(req);
    const s = settings(o) as Record<string, unknown>;
    ctx.db.run('UPDATE orgs SET settings = ? WHERE id = ?', JSON.stringify({ ...s, discover: { ...(s.discover as object ?? {}), weights: w } }), o);
    return { ok: true };
  });

  app.patch('/api/discover/groups/:id', async (req) => {
    const g = getGroup(ctx, org(req), (req.params as { id: string }).id);
    const body = z.object({ name: z.string().trim().min(1).max(120).optional(), representativeAdId: z.string().optional() }).parse(req.body);
    if (body.representativeAdId && !groupAdIds(ctx, g.id).includes(body.representativeAdId)) throw new HttpError(400, 'That ad is not in this group.');
    ctx.db.run('UPDATE product_groups SET name = COALESCE(?, name), name_locked = CASE WHEN ? IS NULL THEN name_locked ELSE 1 END, representative_ad_id = COALESCE(?, representative_ad_id) WHERE id = ?', body.name ?? null, body.name ?? null, body.representativeAdId ?? null, g.id);
    if (body.name) pinGroup(ctx, org(req), g.id);
    regroup(ctx, org(req));
    return { ok: true };
  });

  /** Split: move the given ads into a new manual group. */
  app.post('/api/discover/groups/:id/split', async (req) => {
    const g = getGroup(ctx, org(req), (req.params as { id: string }).id);
    const { adIds, name } = z.object({ adIds: z.array(z.string()).min(1).max(200), name: z.string().trim().max(120).optional() }).parse(req.body);
    const members = groupAdIds(ctx, g.id);
    if (adIds.some(id => !members.includes(id))) throw new HttpError(400, 'Every ad must belong to this group.');
    if (adIds.length === members.length) throw new HttpError(400, 'Leave at least one ad in the original group.');
    pinGroup(ctx, org(req), g.id);
    const key = `manual:${uid('g')}`;
    setOverride(ctx, org(req), adIds, key);
    regroup(ctx, org(req));
    if (name) ctx.db.run('UPDATE product_groups SET name = ?, name_locked = 1 WHERE org_id = ? AND group_key = ?', name, org(req), key);
    return { ok: true };
  });

  app.post('/api/discover/groups/merge', async (req) => {
    const { groupIds, name } = z.object({ groupIds: z.array(z.string()).min(2).max(10), name: z.string().trim().max(120).optional() }).parse(req.body);
    const o = org(req);
    const target = pinGroup(ctx, o, groupIds[0]);
    for (const id of groupIds.slice(1)) {
      getGroup(ctx, o, id);
      setOverride(ctx, o, groupAdIds(ctx, id), target);
      ctx.db.run('DELETE FROM product_groups WHERE id = ?', id);
    }
    if (name) ctx.db.run('UPDATE product_groups SET name = ?, name_locked = 1 WHERE org_id = ? AND group_key = ?', name, o, target);
    regroup(ctx, o);
    return { ok: true, groupId: ctx.db.get<{ id: string }>('SELECT id FROM product_groups WHERE org_id = ? AND group_key = ?', o, target)?.id };
  });

  /** Remove ads from their group (excluded from automatic grouping). */
  app.post('/api/discover/groups/:id/remove', async (req) => {
    const g = getGroup(ctx, org(req), (req.params as { id: string }).id);
    const { adIds } = z.object({ adIds: z.array(z.string()).min(1) }).parse(req.body);
    const members = groupAdIds(ctx, g.id);
    if (adIds.some(id => !members.includes(id))) throw new HttpError(400, 'Every ad must belong to this group.');
    pinGroup(ctx, org(req), g.id);
    setOverride(ctx, org(req), adIds, null);
    regroup(ctx, org(req));
    return { ok: true };
  });

  app.post('/api/discover/overrides/reset', async (req) => {
    ctx.db.run('DELETE FROM group_overrides WHERE org_id = ?', org(req));
    ctx.db.run('UPDATE product_groups SET name_locked = 0 WHERE org_id = ?', org(req));
    regroup(ctx, org(req));
    return { ok: true };
  });

  // Saved searches, history, collections ---------------------------------------------
  app.get('/api/discover/saved', async (req) => ({
    saved: ctx.db.all<{ id: string; name: string; query: string; created_at: string }>('SELECT * FROM saved_searches WHERE org_id = ? ORDER BY created_at DESC', org(req)).map(s => ({ ...s, query: json(s.query, {}) })),
    history: ctx.db.all<{ query: string; at: string }>('SELECT query, MAX(at) at FROM search_history WHERE org_id = ? AND user_id = ? GROUP BY query ORDER BY at DESC LIMIT 15', org(req), req.auth!.userId).map(h => ({ ...h, query: json(h.query, {}) })),
  }));
  app.post('/api/discover/saved', async (req) => {
    const { name, query } = z.object({ name: z.string().trim().min(1).max(80), query: Search.partial() }).parse(req.body);
    const id = uid('ss');
    ctx.db.run('INSERT INTO saved_searches (id, org_id, name, query, created_at) VALUES (?, ?, ?, ?, ?)', id, org(req), name, JSON.stringify(query), now());
    return { id };
  });
  app.delete('/api/discover/saved/:id', async (req) => {
    ctx.db.run('DELETE FROM saved_searches WHERE id = ? AND org_id = ?', (req.params as { id: string }).id, org(req));
    return { ok: true };
  });

  app.get('/api/discover/collections', async (req) => ctx.db.all('SELECT c.id, c.name, c.created_at, (SELECT COUNT(*) FROM collection_items ci WHERE ci.collection_id = c.id) count FROM collections c WHERE c.org_id = ? ORDER BY c.created_at', org(req)));
  app.post('/api/discover/collections', async (req) => {
    const { name } = z.object({ name: z.string().trim().min(1).max(80) }).parse(req.body);
    const id = uid('col');
    ctx.db.run('INSERT INTO collections (id, org_id, name, created_at) VALUES (?, ?, ?, ?)', id, org(req), name, now());
    return { id, name };
  });
  app.post('/api/discover/collections/:id/items', async (req) => {
    const c = ctx.db.get<{ id: string }>('SELECT id FROM collections WHERE id = ? AND org_id = ?', (req.params as { id: string }).id, org(req));
    if (!c) throw new HttpError(404, 'Collection not found.');
    const { adIds, on } = z.object({ adIds: z.array(z.string()).min(1).max(200), on: z.boolean() }).parse(req.body);
    for (const id of adIds) {
      getAd(ctx, org(req), id);
      if (on) ctx.db.run('INSERT OR IGNORE INTO collection_items (collection_id, ad_id, added_at) VALUES (?, ?, ?)', c.id, id, now());
      else ctx.db.run('DELETE FROM collection_items WHERE collection_id = ? AND ad_id = ?', c.id, id);
    }
    return { ok: true };
  });
  app.delete('/api/discover/collections/:id', async (req) => {
    ctx.db.run('DELETE FROM collections WHERE id = ? AND org_id = ?', (req.params as { id: string }).id, org(req));
    return { ok: true };
  });
}
