import { computeTrend, normAdvertiser } from '../core/trends.js';
import type { AppCtx } from '../context.js';
import { now, uid, json, type Row } from '../db/db.js';
import type { NormalizedAd, AdQuery } from '../providers/types.js';
import { adsProvider } from '../providers/registry.js';
import { providerCtx, providerErrorToHttp, recordResult, isConnected } from './connections.js';
import { groupAds, normalizeUrl, type GroupableAd } from '../core/grouping.js';
import { score, DEFAULT_WEIGHTS, type Weights, type OpportunitySignals } from '../core/opportunity.js';
import { observedDays, platformRunDays, type Metric } from '../core/metrics.js';
import { HttpError } from '../http/errors.js';
import { recordUsage } from './billing.js';

export interface AdRow {
  id: string; org_id: string; provider: string; external_id: string; platform: string; advertiser: string | null; advertiser_url: string | null;
  body: string | null; headline: string | null; cta: string | null; format: string | null; duration_s: number | null; landing_url: string | null;
  landing_domain: string | null; source_url: string | null; media: string; countries: string; languages: string; platform_start: string | null;
  platform_end: string | null; active: number | null; metrics: string; first_observed: string; last_observed: string; is_sample: number;
}

export function ingest(ctx: AppCtx, orgId: string, providerId: string, ads: NormalizedAd[], isSample: boolean): string[] {
  const t = now();
  const ids: string[] = [];
  ctx.db.tx(() => {
    for (const a of ads) {
      const existing = ctx.db.get<{ id: string }>('SELECT id FROM ads WHERE org_id = ? AND provider = ? AND external_id = ?', orgId, providerId, a.externalId);
      const domain = normalizeUrl(a.landingUrl)?.split('/')[0] ?? null;
      const cols = [a.platform, a.advertiser, a.advertiserUrl, a.body, a.headline, a.cta, a.format, a.durationS, a.landingUrl, domain, a.sourceUrl,
        JSON.stringify(a.media), JSON.stringify(a.countries), JSON.stringify(a.languages), a.platformStart, a.platformEnd, a.active === null ? null : a.active ? 1 : 0, JSON.stringify(a.metrics)] as const;
      let id: string;
      if (existing) {
        id = existing.id;
        ctx.db.run(`UPDATE ads SET platform=?, advertiser=?, advertiser_url=?, body=?, headline=?, cta=?, format=?, duration_s=?, landing_url=?, landing_domain=?, source_url=?,
          media=?, countries=?, languages=?, platform_start=?, platform_end=?, active=?, metrics=?, last_observed=? WHERE id=?`, ...cols, t, id);
      } else {
        id = uid('ad');
        ctx.db.run(`INSERT INTO ads (id, org_id, provider, external_id, platform, advertiser, advertiser_url, body, headline, cta, format, duration_s, landing_url, landing_domain, source_url,
          media, countries, languages, platform_start, platform_end, active, metrics, first_observed, last_observed, is_sample) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          id, orgId, providerId, a.externalId, ...cols, t, t, isSample ? 1 : 0);
      }
      ctx.db.run('INSERT INTO ad_observations (ad_id, observed_at, active, metrics) VALUES (?, ?, ?, ?)', id, t, a.active === null ? null : a.active ? 1 : 0, JSON.stringify(a.metrics));
      ids.push(id);
    }
  });
  return ids;
}

export async function searchProvider(ctx: AppCtx, orgId: string, userId: string, providerId: string, q: AdQuery) {
  const p = adsProvider(providerId);
  if (!p) throw new HttpError(400, 'Unknown ads provider.');
  if (providerId === 'sample' && !ctx.cfg.sampleMode) throw new HttpError(403, 'Sample data is disabled on this instance.');
  if (providerId !== 'sample' && !isConnected(ctx, orgId, providerId)) throw new HttpError(412, `Connect ${p.info.name} under Integrations to search it.`, 'missing_credentials');
  const unsupported = (Object.keys(q) as (keyof AdQuery)[]).filter(k => q[k] !== undefined && q[k] !== '' && !(Array.isArray(q[k]) && !(q[k] as unknown[]).length) && !p.supportedFilters.includes(k) && k !== 'limit');
  let res;
  try { res = await p.search(providerCtx(ctx, orgId, providerId), q); }
  catch (e) { recordResult(ctx, orgId, providerId, false, (e as Error).message); providerErrorToHttp(e); }
  if (providerId !== 'sample') { recordResult(ctx, orgId, providerId, true); recordUsage(ctx, orgId, 'data_fetch', 1); }
  const ids = ingest(ctx, orgId, providerId, res.ads, providerId === 'sample');
  ctx.db.run('INSERT INTO search_history (org_id, user_id, query, at) VALUES (?, ?, ?, ?)', orgId, userId, JSON.stringify({ provider: providerId, ...q, cursor: undefined }), now());
  regroup(ctx, orgId);
  return { ids, nextCursor: res.nextCursor, fetchedAt: res.fetchedAt, notes: [...res.notes, ...(unsupported.length ? [`${p.info.name} does not support these filters: ${unsupported.join(', ')}. They were applied to saved results only.`] : [])] };
}

export function adView(ctx: AppCtx, a: AdRow, extras: { favorite?: boolean; groupId?: string | null } = {}) {
  const t = ctx.now().toISOString();
  const metrics = json<Record<string, Metric>>(a.metrics, {});
  return {
    id: a.id, provider: a.provider, externalId: a.external_id, platform: a.platform, advertiser: a.advertiser, advertiserUrl: a.advertiser_url,
    body: a.body, headline: a.headline, cta: a.cta, format: a.format, durationS: a.duration_s, landingUrl: a.landing_url, landingDomain: a.landing_domain,
    sourceUrl: a.source_url, media: json(a.media, []), countries: json<string[]>(a.countries, []), languages: json<string[]>(a.languages, []),
    platformStart: a.platform_start, platformEnd: a.platform_end, active: a.active === null ? null : !!a.active,
    platformRunDays: platformRunDays(a.platform_start, a.platform_end, t),
    firstObserved: a.first_observed, lastObserved: a.last_observed, observedDays: observedDays(a.first_observed, a.last_observed),
    metrics, isSample: !!a.is_sample, favorite: !!extras.favorite, groupId: extras.groupId ?? null,
  };
}
export type AdView = ReturnType<typeof adView>;

export interface ListFilters {
  q?: string; platform?: string[]; country?: string[]; language?: string; active?: 'active' | 'inactive' | 'all'; format?: string; advertiser?: string;
  domain?: string; from?: string; to?: string; minDuration?: number; maxDuration?: number; minRunDays?: number; minReach?: number;
  provider?: string; favorites?: boolean; collection?: string; sort?: 'recent' | 'longest' | 'reach' | 'advertiser'; limit?: number; offset?: number; includeSample?: boolean;
}

export function listAds(ctx: AppCtx, orgId: string, f: ListFilters) {
  const where = ['a.org_id = ?'];
  const params: (string | number)[] = [orgId];
  if (!f.includeSample) where.push('a.is_sample = 0');
  if (f.q) { where.push(`(a.headline LIKE ? OR a.body LIKE ? OR a.advertiser LIKE ? OR a.landing_url LIKE ?)`); const like = `%${f.q.replace(/[%_]/g, '')}%`; params.push(like, like, like, like); }
  if (f.platform?.length) { where.push(`a.platform IN (${f.platform.map(() => '?').join(',')})`); params.push(...f.platform); }
  if (f.country?.length) { where.push(`(${f.country.map(() => 'a.countries LIKE ?').join(' OR ')})`); params.push(...f.country.map(c => `%"${c.replace(/[^A-Z]/g, '')}"%`)); }
  if (f.language) { where.push('a.languages LIKE ?'); params.push(`%"${f.language.replace(/[^a-z]/g, '')}"%`); }
  if (f.active === 'active') where.push('a.active = 1');
  if (f.active === 'inactive') where.push('a.active = 0');
  if (f.format) { where.push('a.format = ?'); params.push(f.format); }
  if (f.advertiser) { where.push('a.advertiser LIKE ?'); params.push(`%${f.advertiser}%`); }
  if (f.domain) { where.push('a.landing_domain LIKE ?'); params.push(`%${f.domain}%`); }
  if (f.from) { where.push('COALESCE(a.platform_end, ?) >= ?'); params.push('9999', f.from); }
  if (f.to) { where.push('COALESCE(a.platform_start, a.first_observed) <= ?'); params.push(`${f.to}T23:59:59Z`); }
  if (f.minDuration !== undefined) { where.push('a.duration_s >= ?'); params.push(f.minDuration); }
  if (f.maxDuration !== undefined) { where.push('a.duration_s <= ?'); params.push(f.maxDuration); }
  if (f.provider) { where.push('a.provider = ?'); params.push(f.provider); }
  if (f.favorites) where.push('EXISTS (SELECT 1 FROM favorites fv WHERE fv.org_id = a.org_id AND fv.ad_id = a.id)');
  if (f.collection) { where.push('EXISTS (SELECT 1 FROM collection_items ci JOIN collections c ON c.id = ci.collection_id WHERE ci.ad_id = a.id AND c.id = ? AND c.org_id = a.org_id)'); params.push(f.collection); }
  const rows = ctx.db.all<AdRow & { fav: number | null; group_id: string | null }>(
    `SELECT a.*, (SELECT 1 FROM favorites fv WHERE fv.org_id = a.org_id AND fv.ad_id = a.id) fav,
       (SELECT gm.group_id FROM group_members gm JOIN product_groups g ON g.id = gm.group_id WHERE gm.ad_id = a.id AND g.org_id = a.org_id LIMIT 1) group_id
     FROM ads a WHERE ${where.join(' AND ')} ORDER BY a.last_observed DESC LIMIT 2000`, ...params);
  let views = rows.map(r => adView(ctx, r, { favorite: !!r.fav, groupId: r.group_id }));
  if (f.minRunDays) views = views.filter(v => (v.platformRunDays ?? v.observedDays) >= f.minRunDays!);
  if (f.minReach) views = views.filter(v => { const m = v.metrics.reach?.value as { lower?: number } | number | null; const lo = typeof m === 'number' ? m : m?.lower; return typeof lo === 'number' && lo >= f.minReach!; });
  const reachLo = (v: AdView) => { const m = v.metrics.reach?.value as { lower?: number } | number | null; return typeof m === 'number' ? m : m?.lower ?? -1; };
  if (f.sort === 'longest') views.sort((a, b) => (b.platformRunDays ?? b.observedDays) - (a.platformRunDays ?? a.observedDays));
  else if (f.sort === 'reach') views.sort((a, b) => reachLo(b) - reachLo(a));
  else if (f.sort === 'advertiser') views.sort((a, b) => (a.advertiser ?? '').localeCompare(b.advertiser ?? ''));
  else views.sort((a, b) => (b.platformStart ?? b.firstObserved).localeCompare(a.platformStart ?? a.firstObserved));
  const total = views.length;
  const offset = f.offset ?? 0, limit = Math.min(f.limit ?? 60, 200);
  return { total, ads: views.slice(offset, offset + limit) };
}

export function getAd(ctx: AppCtx, orgId: string, id: string) {
  const a = ctx.db.get<AdRow>('SELECT * FROM ads WHERE id = ? AND org_id = ?', id, orgId);
  if (!a) throw new HttpError(404, 'Ad not found.');
  return a;
}

// ---- Grouping ------------------------------------------------------------------------------

export function regroup(ctx: AppCtx, orgId: string) {
  const ads = ctx.db.all<AdRow>('SELECT * FROM ads WHERE org_id = ?', orgId);
  const overrides = new Map(ctx.db.all<{ ad_id: string; group_key: string | null }>('SELECT ad_id, group_key FROM group_overrides WHERE org_id = ?', orgId).map(o => [o.ad_id, o.group_key]));
  const groups = groupAds(ads.map<GroupableAd>(a => ({ id: a.id, advertiser: a.advertiser, landingUrl: a.landing_url, headline: a.headline, body: a.body, platform: a.platform })), overrides);
  const t = now();
  ctx.db.tx(() => {
    const existing = new Map(ctx.db.all<{ id: string; group_key: string; name: string; name_locked: number; representative_ad_id: string | null }>('SELECT id, group_key, name, name_locked, representative_ad_id FROM product_groups WHERE org_id = ?', orgId).map(g => [g.group_key, g]));
    const keep = new Set<string>();
    for (const g of groups) {
      const prev = existing.get(g.key);
      const id = prev?.id ?? uid('grp');
      keep.add(g.key);
      const rep = prev?.representative_ad_id && g.adIds.includes(prev.representative_ad_id) ? prev.representative_ad_id : g.adIds[0];
      if (prev) ctx.db.run('UPDATE product_groups SET name = ?, representative_ad_id = ?, confidence = ?, evidence = ?, conflicts = ?, updated_at = ? WHERE id = ?', prev.name_locked ? prev.name : g.name, rep, g.confidence, JSON.stringify(g.evidence), JSON.stringify(g.conflicts), t, id);
      else ctx.db.run('INSERT INTO product_groups (id, org_id, group_key, name, representative_ad_id, confidence, evidence, conflicts, updated_at) VALUES (?,?,?,?,?,?,?,?,?)', id, orgId, g.key, g.name, rep, g.confidence, JSON.stringify(g.evidence), JSON.stringify(g.conflicts), t);
      ctx.db.run('DELETE FROM group_members WHERE group_id = ?', id);
      for (const adId of g.adIds) ctx.db.run('INSERT INTO group_members (group_id, ad_id) VALUES (?, ?)', id, adId);
    }
    for (const [key, g] of existing) if (!keep.has(key) && !g.name_locked) ctx.db.run('DELETE FROM product_groups WHERE id = ?', g.id);
    for (const [key, g] of existing) if (!keep.has(key) && g.name_locked) ctx.db.run('DELETE FROM group_members WHERE group_id = ?', g.id);
  });
}

export function groupSignals(ads: AdView[], marginBps: number | null = null): OpportunitySignals {
  const reported = ads.filter(a => a.metrics.likes?.value !== null && a.metrics.likes?.value !== undefined);
  return {
    distinctAdvertisers: new Set(ads.map(a => normAdvertiser(a.advertiser)).filter(Boolean)).size || null,
    creatives: ads.length,
    longestRunDays: ads.length ? Math.max(...ads.map(a => a.platformRunDays ?? a.observedDays)) : null,
    activeShare: ads.some(a => a.active !== null) ? ads.filter(a => a.active === true).length / ads.filter(a => a.active !== null).length : null,
    countries: new Set(ads.flatMap(a => a.countries)).size || null,
    engagementPerAd: reported.length ? reported.reduce((s, a) => s + Number(a.metrics.likes.value), 0) / reported.length : null,
    marginBps,
  };
}

export function listGroups(ctx: AppCtx, orgId: string, opts: { includeSample?: boolean; weights?: Weights; q?: string } = {}) {
  const groups = ctx.db.all<{ id: string; group_key: string; name: string; name_locked: number; representative_ad_id: string | null; confidence: number; evidence: string; conflicts: string }>('SELECT * FROM product_groups WHERE org_id = ?', orgId);
  const out = [];
  for (const g of groups) {
    const rows = ctx.db.all<AdRow>('SELECT a.* FROM ads a JOIN group_members gm ON gm.ad_id = a.id WHERE gm.group_id = ?', g.id);
    if (!rows.length) continue;
    if (!opts.includeSample && rows.every(r => r.is_sample)) continue;
    if (opts.q && !`${g.name} ${rows.map(r => `${r.headline} ${r.advertiser}`).join(' ')}`.toLowerCase().includes(opts.q.toLowerCase())) continue;
    const ads = rows.map(r => adView(ctx, r, { groupId: g.id }));
    const signals = groupSignals(ads);
    const rep = ads.find(a => a.id === g.representative_ad_id) ?? ads[0];
    out.push({
      id: g.id, key: g.group_key, name: g.name, nameLocked: !!g.name_locked, confidence: g.confidence,
      evidence: json(g.evidence, []), conflicts: json(g.conflicts, []), representative: rep, adIds: ads.map(a => a.id),
      advertisers: [...new Map(ads.filter(a => normAdvertiser(a.advertiser)).map(a => [normAdvertiser(a.advertiser), a.advertiser!.trim()])).values()], platforms: [...new Set(ads.map(a => a.platform))],
      isSample: ads.every(a => a.isSample), signals, score: score(signals, opts.weights ?? DEFAULT_WEIGHTS),
      trend: computeTrend(ads, ctx.now()),
    });
  }
  return out.sort((a, b) => (b.score.score ?? -1) - (a.score.score ?? -1) || b.adIds.length - a.adIds.length);
}

/**
 * Stores behind the ads: one row per advertiser, with the products (groups)
 * they advertise. Counts only what the ad libraries returned.
 */
export function listStores(ctx: AppCtx, orgId: string, opts: { includeSample?: boolean } = {}) {
  const groups = listGroups(ctx, orgId, { includeSample: opts.includeSample });
  const groupOf = new Map<string, { id: string; name: string }>();
  for (const g of groups) for (const id of g.adIds) groupOf.set(id, { id: g.id, name: g.name });
  const rows = ctx.db.all<AdRow>('SELECT * FROM ads WHERE org_id = ?', orgId).filter(r => opts.includeSample || !r.is_sample);
  const by = new Map<string, AdView[]>();
  for (const r of rows) {
    const a = adView(ctx, r);
    if (!a.advertiser) continue;
    const k = normAdvertiser(a.advertiser);
    if (!k) continue;
    by.set(k, [...(by.get(k) ?? []), a]);
  }
  const nowMs = ctx.now().getTime();
  const out = [...by.values()].map(ads => {
    const products = new Map<string, { id: string; name: string; ads: number }>();
    for (const a of ads) {
      const g = groupOf.get(a.id);
      if (!g) continue;
      const cur = products.get(g.id) ?? { ...g, ads: 0 };
      cur.ads++;
      products.set(g.id, cur);
    }
    const known = ads.filter(a => a.active !== null);
    const starts = ads.map(a => a.platformStart).filter((d): d is string => !!d).map(d => Date.parse(d)).filter(t => Number.isFinite(t) && t <= nowMs);
    return {
      name: mostCommon(ads.map(a => a.advertiser!.trim())),
      url: ads.find(a => a.advertiserUrl)?.advertiserUrl ?? null,
      domains: [...new Set(ads.map(a => a.landingDomain).filter(Boolean))] as string[],
      platforms: [...new Set(ads.map(a => a.platform))],
      ads: ads.length,
      activeAds: known.length ? known.filter(a => a.active).length : null,
      longestRunDays: Math.max(...ads.map(a => a.platformRunDays ?? a.observedDays)),
      startedLast14: starts.length ? starts.filter(t => nowMs - t < 14 * 86_400_000).length : null,
      latestStart: starts.length ? new Date(Math.max(...starts)).toISOString() : null,
      products: [...products.values()].sort((a, b) => b.ads - a.ads),
      thumb: (ads.map(a => (a.media as { url?: string }[])[0]?.url).find(Boolean)) ?? null,
      isSample: ads.every(a => a.isSample),
    };
  });
  return out.sort((a, b) => b.products.length - a.products.length || b.ads - a.ads || a.name.localeCompare(b.name));
}

function mostCommon(xs: string[]) {
  const c = new Map<string, number>();
  for (const x of xs) c.set(x, (c.get(x) ?? 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
}

export function getGroup(ctx: AppCtx, orgId: string, id: string) {
  const g = ctx.db.get<{ id: string; group_key: string }>('SELECT id, group_key FROM product_groups WHERE id = ? AND org_id = ?', id, orgId);
  if (!g) throw new HttpError(404, 'Product group not found.');
  return g;
}

export function groupAdIds(ctx: AppCtx, groupId: string) {
  return ctx.db.all<{ ad_id: string }>('SELECT ad_id FROM group_members WHERE group_id = ?', groupId).map(r => r.ad_id);
}

export function setOverride(ctx: AppCtx, orgId: string, adIds: string[], key: string | null) {
  for (const id of adIds) {
    getAd(ctx, orgId, id);
    ctx.db.run('INSERT INTO group_overrides (org_id, ad_id, group_key, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(org_id, ad_id) DO UPDATE SET group_key = excluded.group_key', orgId, id, key, now());
  }
}

/** Preserve the group's identity when it becomes manual: move its row to the manual key. */
export function pinGroup(ctx: AppCtx, orgId: string, groupId: string): string {
  const g = getGroup(ctx, orgId, groupId);
  if (g.group_key.startsWith('manual:')) return g.group_key;
  const key = `manual:${uid('g')}`;
  setOverride(ctx, orgId, groupAdIds(ctx, groupId), key);
  ctx.db.run('UPDATE product_groups SET group_key = ? WHERE id = ?', key, groupId);
  return key;
}

export function adRowsByIds(ctx: AppCtx, orgId: string, ids: string[]): Row[] {
  if (!ids.length) return [];
  return ctx.db.all(`SELECT * FROM ads WHERE org_id = ? AND id IN (${ids.map(() => '?').join(',')})`, orgId, ...ids);
}
