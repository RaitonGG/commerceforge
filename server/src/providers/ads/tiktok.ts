import type { AdsProvider, NormalizedAd, ProviderContext } from '../types.js';
import { classifyHttp, ProviderError } from '../types.js';
import { provider as providerMetric, unavailable } from '../../core/metrics.js';

/**
 * TikTok Commercial Content API (ad library). Facts in docs/PROVIDER_RESEARCH.md §2.
 * EU data only, at most 10 ads per page, search_term up to 50 characters,
 * paging via search_id, client-credentials token valid for 2 hours.
 */

const EU = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE'];
const FIELDS = 'ad.id,ad.first_shown_date,ad.last_shown_date,ad.status,ad.videos,ad.image_urls,ad.reach,advertiser.business_id,advertiser.business_name';

const tokenCache = new Map<string, { token: string; expires: number }>();

async function accessToken(ctx: ProviderContext): Promise<string> {
  const key = ctx.credentials?.clientKey, secret = ctx.credentials?.clientSecret;
  if (!key || !secret) throw new ProviderError('missing_credentials', 'Add your TikTok Commercial Content API client key and secret under Integrations.', 'tiktok_ad_library');
  const cached = tokenCache.get(key);
  if (cached && cached.expires > ctx.now().getTime() + 60_000) return cached.token;
  const res = await ctx.fetch('https://open.tiktokapis.com/v2/oauth/token/', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_key: key, client_secret: secret, grant_type: 'client_credentials' }).toString(),
  });
  if (res.status !== 200) throw classifyHttp('TikTok', res.status, res.text);
  const body = JSON.parse(res.text);
  if (!body.access_token) throw new ProviderError('invalid_credentials', `TikTok did not issue a token: ${body.error_description ?? body.error ?? 'unknown error'}`, 'tiktok_ad_library');
  tokenCache.set(key, { token: body.access_token, expires: ctx.now().getTime() + (Number(body.expires_in) || 7200) * 1000 });
  return body.access_token;
}

const ymd = (d: string) => d.replace(/-/g, '');
const fromYmd = (v: unknown): string | null => {
  const s = String(v ?? '');
  return /^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T00:00:00.000Z` : null;
};

/** TikTok reports reach as a bucket string such as "10K-100K" or "1M+". */
export function parseReachBucket(v: unknown): { lower: number; upper: number | null } | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return { lower: v, upper: v };
  const unit = (s: string) => { const m = s.trim().match(/^([\d.]+)\s*([KMB]?)$/i); if (!m) return NaN; return Number(m[1]) * ({ K: 1e3, M: 1e6, B: 1e9 }[m[2].toUpperCase() as 'K'] ?? 1); };
  const s = String(v);
  if (s.endsWith('+')) { const lo = unit(s.slice(0, -1)); return Number.isFinite(lo) ? { lower: lo, upper: null } : null; }
  const [a, b] = s.split('-');
  const lo = unit(a), hi = b !== undefined ? unit(b) : lo;
  return Number.isFinite(lo) && Number.isFinite(hi) ? { lower: lo, upper: hi } : null;
}

interface TikTokAd { ad?: { id?: string | number; first_shown_date?: unknown; last_shown_date?: unknown; status?: string; videos?: { url?: string; cover_image_url?: string }[]; image_urls?: string[]; reach?: { unique_users_seen?: unknown } }; advertiser?: { business_id?: string | number; buisness_id?: string | number; business_name?: string } }

export function normalizeTikTok(item: TikTokAd, countries: string[], fetchedAt: string): NormalizedAd {
  const ad = item.ad ?? {};
  const reach = parseReachBucket(ad.reach?.unique_users_seen);
  const videos = (ad.videos ?? []).filter(v => v.url);
  return {
    externalId: String(ad.id ?? ''),
    platform: 'tiktok',
    advertiser: item.advertiser?.business_name ?? null,
    advertiserUrl: null,
    body: null, headline: null, cta: null, // not provided by the Commercial Content API
    format: videos.length ? 'video' : ad.image_urls?.length ? 'image' : 'unknown',
    durationS: null,
    landingUrl: null,
    sourceUrl: ad.id ? `https://library.tiktok.com/ads/detail/?ad_id=${encodeURIComponent(String(ad.id))}` : null,
    media: [
      ...videos.map(v => ({ type: 'video' as const, url: v.url!, poster: v.cover_image_url })),
      ...(ad.image_urls ?? []).map(url => ({ type: 'image' as const, url })),
    ],
    countries,
    languages: [],
    platformStart: fromYmd(ad.first_shown_date),
    platformEnd: ad.status === 'active' ? null : fromYmd(ad.last_shown_date),
    active: ad.status ? ad.status.toLowerCase() === 'active' : null,
    metrics: {
      reach: reach ? providerMetric(reach, 'TikTok Commercial Content API (unique users seen)', fetchedAt) : unavailable('TikTok did not report reach'),
      spend: unavailable('TikTok does not publish spend for commercial ads'),
      impressions: unavailable('Not provided by the Commercial Content API'),
      likes: unavailable('Not provided by the Commercial Content API'),
    },
  };
}

export const tiktokAdLibrary: AdsProvider = {
  info: {
    id: 'tiktok_ad_library', name: 'TikTok Commercial Content API', category: 'ads', status: 'implemented_unverified',
    summary: 'Searches TikTok ads shown in the EU through TikTok’s official Commercial Content API.',
    capabilities: ['Keyword search', 'EU country filter', 'Published date range', 'Active status', 'Media type', 'Reach bucket'],
    unsupported: ['Ads outside the EU', 'Ad text, headline and CTA', 'Landing page', 'Spend, impressions and engagement'],
    credentials: [
      { key: 'clientKey', label: 'Client key', secret: false },
      { key: 'clientSecret', label: 'Client secret', secret: true },
    ],
    approvals: ['Apply for Commercial Content API access on TikTok for Developers (about 2 working days)'],
    limitations: ['EU data only.', 'At most 10 ads per request.', 'Search terms are limited to 50 characters.', 'Data storage and redistribution terms were not confirmed.'],
    costs: 'Free API; subject to TikTok developer terms.',
    docsUrl: 'https://developers.tiktok.com/docs/en/commercial-content-api-query-ads',
    lastVerified: null,
  },
  supportedFilters: ['q', 'countries', 'activeStatus', 'dateFrom', 'dateTo', 'mediaType', 'cursor'],
  async search(ctx, q) {
    const token = await accessToken(ctx);
    const countries = (q.countries.length ? q.countries : EU).filter(c => EU.includes(c));
    const notes: string[] = [];
    if (q.countries.length && countries.length < q.countries.length) notes.push('TikTok’s ad library covers EU countries only; other countries were ignored.');
    if (!countries.length) return { ads: [], nextCursor: null, fetchedAt: ctx.now().toISOString(), notes: [...notes, 'Choose at least one EU country for TikTok.'] };
    const today = ctx.now().toISOString().slice(0, 10);
    const yearAgo = new Date(ctx.now().getTime() - 364 * 86_400_000).toISOString().slice(0, 10);
    const min = q.dateFrom && q.dateFrom > yearAgo ? q.dateFrom : yearAgo;
    const filters: Record<string, unknown> = { ad_published_date_range: { min: ymd(min), max: ymd(q.dateTo ?? today) }, country_code_list: countries };
    if (q.activeStatus === 'active') filters.ad_status = 'ACTIVE';
    if (q.activeStatus === 'inactive') filters.ad_status = 'INACTIVE';
    if (q.mediaType === 'video') filters.ad_type = 'VIDEO';
    if (q.mediaType === 'image') filters.ad_type = 'IMAGES';
    if (q.q.length > 50) notes.push('TikTok limits search terms to 50 characters; the term was shortened.');
    const body: Record<string, unknown> = { filters, search_term: q.q.slice(0, 50), search_type: 'fuzzy_phrase', max_count: 10 };
    if (q.cursor) body.search_id = q.cursor;
    const res = await ctx.fetch(`https://open.tiktokapis.com/v2/research/adlib/ad/query/?fields=${FIELDS}`, {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    if (res.status !== 200) throw classifyHttp('TikTok', res.status, res.text);
    const parsed = JSON.parse(res.text);
    if (parsed.error?.code && parsed.error.code !== 'ok') throw new ProviderError('provider_error', `TikTok: ${parsed.error.message ?? parsed.error.code}`, 'tiktok_ad_library');
    const fetchedAt = ctx.now().toISOString();
    const ads = (parsed.data?.ads ?? []).map((a: TikTokAd) => normalizeTikTok(a, countries, fetchedAt)).filter((a: NormalizedAd) => a.externalId);
    const hasMore = parsed.data?.has_more === true || parsed.data?.has_more === 'true';
    return { ads, nextCursor: hasMore && parsed.data?.search_id ? String(parsed.data.search_id) : null, fetchedAt, notes };
  },
  async test(ctx) {
    await accessToken(ctx);
    return { ok: true, message: 'TikTok issued an access token.' };
  },
};
