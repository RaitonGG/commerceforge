import type { AdsProvider, NormalizedAd, ProviderContext } from '../types.js';
import { classifyHttp, ProviderError } from '../types.js';
import { provider as providerMetric, unavailable } from '../../core/metrics.js';

/**
 * Meta Ad Library API (ads_archive). Facts in docs/PROVIDER_RESEARCH.md §1.
 * Commercial ads are only returned when they reached the EU, the UK or Brazil
 * (facebook.com/ads/library/api, checked 2026-12-19). Spend and
 * impressions are never available for commercial ads; eu_total_reach is.
 * The API returns no landing URL, only link captions (usually a domain).
 */

export const META_EU_UK = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'GB', 'BR'];

const FIELDS = ['id', 'ad_creation_time', 'ad_creative_bodies', 'ad_creative_link_captions', 'ad_creative_link_descriptions', 'ad_creative_link_titles',
  'ad_delivery_start_time', 'ad_delivery_stop_time', 'ad_snapshot_url', 'languages', 'page_id', 'page_name', 'publisher_platforms', 'eu_total_reach', 'target_locations'];

interface ArchivedAd {
  id: string; ad_creative_bodies?: string[]; ad_creative_link_captions?: string[]; ad_creative_link_titles?: string[]; ad_creative_link_descriptions?: string[];
  ad_delivery_start_time?: string; ad_delivery_stop_time?: string; ad_snapshot_url?: string; languages?: string[]; page_id?: string; page_name?: string;
  publisher_platforms?: string[]; eu_total_reach?: number; target_locations?: { name: string; excluded?: boolean }[];
}

function captionToUrl(caption: string | undefined): string | null {
  if (!caption) return null;
  const c = caption.trim().toLowerCase();
  if (!/^[a-z0-9.-]+\.[a-z]{2,}(\/\S*)?$/.test(c)) return null;
  return `https://${c}`;
}

export function normalizeMeta(a: ArchivedAd, countries: string[], fetchedAt: string): NormalizedAd {
  const stop = a.ad_delivery_stop_time ?? null;
  return {
    externalId: a.id,
    platform: 'meta',
    advertiser: a.page_name ?? null,
    advertiserUrl: a.page_id ? `https://www.facebook.com/${encodeURIComponent(a.page_id)}` : null,
    body: a.ad_creative_bodies?.[0] ?? null,
    headline: a.ad_creative_link_titles?.[0] ?? a.ad_creative_link_descriptions?.[0] ?? null,
    cta: null, // not exposed by the Ad Library API
    format: 'unknown',
    durationS: null,
    landingUrl: captionToUrl(a.ad_creative_link_captions?.[0]),
    sourceUrl: `https://www.facebook.com/ads/library/?id=${encodeURIComponent(a.id)}`,
    media: [], // ad_snapshot_url needs an access token; we link to the Ad Library instead of storing creatives
    countries,
    languages: (a.languages ?? []).map(l => l.toLowerCase()),
    platformStart: a.ad_delivery_start_time ?? null,
    platformEnd: stop,
    active: stop === null ? true : Date.parse(stop) > Date.parse(fetchedAt),
    metrics: {
      reach: typeof a.eu_total_reach === 'number' ? providerMetric(a.eu_total_reach, 'Meta Ad Library (eu_total_reach)', fetchedAt, 'Estimated EU reach as reported by Meta') : unavailable('Meta reports reach only for ads delivered in the EU'),
      spend: unavailable('Meta does not publish spend for commercial ads'),
      impressions: unavailable('Meta does not publish impressions for commercial ads'),
      likes: unavailable('Engagement is not in the Ad Library API'),
    },
    raw: { id: a.id, page_id: a.page_id, publisher_platforms: a.publisher_platforms },
  };
}

export const metaAdLibrary: AdsProvider = {
  info: {
    id: 'meta_ad_library', name: 'Meta Ad Library', category: 'ads', status: 'implemented_unverified',
    summary: 'Searches Facebook and Instagram ads through Meta’s official Ad Library API.',
    capabilities: ['Keyword search', 'Country filter (EU, UK, Brazil)', 'Active status', 'Delivery dates', 'Media type', 'Languages', 'Platforms', 'EU reach'],
    unsupported: ['Ads that never reached the EU or UK', 'Spend and impressions for commercial ads', 'Landing page URL (only the caption domain)', 'Creative media files', 'Engagement'],
    credentials: [
      { key: 'accessToken', label: 'Access token', secret: true, help: 'A user access token from a Meta app with Ad Library API access (identity confirmation required).' },
      { key: 'apiVersion', label: 'Graph API version', secret: false, optional: true, placeholder: 'v27.0' },
    ],
    approvals: ['Confirm your identity at facebook.com/ID', 'Create a Meta developer app and accept the Ad Library API terms'],
    limitations: ['Commercial ads are returned only if they reached the EU or UK.', 'Rate limits are enforced by Meta (error 613).', 'Data storage and redistribution terms were not confirmed; CommerceForge stores IDs, text and metrics and links to the original.'],
    costs: 'Free API; subject to Meta platform terms.',
    docsUrl: 'https://developers.facebook.com/docs/graph-api/reference/ads_archive/',
    lastVerified: null,
  },
  supportedFilters: ['q', 'countries', 'activeStatus', 'dateFrom', 'dateTo', 'mediaType', 'languages', 'cursor'],
  async search(ctx: ProviderContext, q) {
    const token = ctx.credentials?.accessToken;
    if (!token) throw new ProviderError('missing_credentials', 'Add a Meta Ad Library access token under Integrations.', 'meta_ad_library');
    const countries = (q.countries.length ? q.countries : META_EU_UK).filter(c => META_EU_UK.includes(c));
    const notes: string[] = [];
    if (q.countries.length && countries.length < q.countries.length) notes.push('Meta only returns commercial ads that reached the EU or UK; other countries were ignored.');
    if (!countries.length) return { ads: [], nextCursor: null, fetchedAt: ctx.now().toISOString(), notes: [...notes, 'Choose at least one EU or UK country for Meta.'] };
    const version = ctx.credentials?.apiVersion || 'v27.0';
    const params = new URLSearchParams({
      search_terms: q.q.slice(0, 100),
      ad_reached_countries: JSON.stringify(countries),
      ad_active_status: q.activeStatus === 'inactive' ? 'INACTIVE' : q.activeStatus === 'all' ? 'ALL' : 'ACTIVE',
      ad_type: 'ALL',
      fields: FIELDS.join(','),
      limit: String(Math.min(q.limit ?? 50, 100)),
      access_token: token,
    });
    if (q.mediaType === 'image') params.set('media_type', 'IMAGE');
    if (q.mediaType === 'video') params.set('media_type', 'VIDEO');
    if (q.dateFrom) params.set('ad_delivery_date_min', q.dateFrom);
    if (q.dateTo) params.set('ad_delivery_date_max', q.dateTo);
    if (q.languages?.length) params.set('languages', JSON.stringify(q.languages.map(l => l.toLowerCase())));
    if (q.cursor) params.set('after', q.cursor);
    const res = await ctx.fetch(`https://graph.facebook.com/${encodeURIComponent(version)}/ads_archive?${params}`);
    if (res.status !== 200) {
      let err: { code?: number; error_subcode?: number; message?: string; error_user_msg?: string } = {};
      try { err = JSON.parse(res.text)?.error ?? {}; } catch { /* ignore */ }
      const code = err.code;
      // Code 10 (subcode 2332002): the token is fine, but the Facebook account behind it has not
      // finished Meta's Ad Library API access steps (identity confirmation and the API terms).
      if (code === 10) throw new ProviderError('permission', 'Your token works, but Meta has not let this Facebook account use the Ad Library API yet. Confirm your identity and location at facebook.com/ID (Meta checks an ID; approval can take a few days). Once approved, generate a new token in the Graph API Explorer and test again.', 'meta_ad_library');
      if (code === 190) throw new ProviderError('expired_credentials', 'The Meta access token is invalid or expired. Generate a new one.', 'meta_ad_library');
      if (code === 613) throw new ProviderError('rate_limited', 'Meta rate limit reached. Try again in a few minutes.', 'meta_ad_library', true, 300);
      if (err.message) throw new ProviderError(res.status === 403 ? 'permission' : 'bad_request', `Meta Ad Library: ${err.error_user_msg || err.message}`, 'meta_ad_library');
      throw classifyHttp('Meta Ad Library', res.status, res.text);
    }
    const body = JSON.parse(res.text) as { data?: ArchivedAd[]; paging?: { cursors?: { after?: string }; next?: string } };
    const fetchedAt = ctx.now().toISOString();
    const ads = (body.data ?? []).map(a => normalizeMeta(a, countries, fetchedAt));
    return { ads, nextCursor: body.paging?.next && body.paging.cursors?.after ? body.paging.cursors.after : null, fetchedAt, notes };
  },
  async test(ctx) {
    const r = await this.search(ctx, { q: 'shop', countries: ['DE'], limit: 1 });
    return { ok: true, message: `Meta Ad Library reachable (${r.ads.length} sample result).` };
  },
};
