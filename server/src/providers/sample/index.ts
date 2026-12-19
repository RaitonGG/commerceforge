import type { AdsProvider, SuppliersProvider, NormalizedAd, ProviderInfo, AdQuery } from '../types.js';
import { provider as providerMetric, unavailable } from '../../core/metrics.js';
import type { SupplierOffer } from '../../core/suppliers.js';
import { tokens } from '../../core/grouping.js';
import { SAMPLE_PRODUCTS } from './catalog.js';

const info = (category: 'ads' | 'suppliers'): ProviderInfo => ({
  id: 'sample',
  name: 'Sample data',
  category,
  status: 'sample',
  summary: 'Fictional products, advertisers and suppliers for the guided demo. Not real market data.',
  capabilities: category === 'ads' ? ['Search', 'Country filter', 'Platform filter', 'Active filter', 'Media type filter'] : ['Search', 'Price', 'Shipping', 'Delivery', 'Ratings', 'Variants'],
  unsupported: ['Live data', 'Publishing'],
  credentials: [],
  approvals: [],
  limitations: ['Every record is invented and labelled “Sample data”.', 'Sample projects can never publish a store or campaign.'],
  costs: 'Free',
  docsUrl: '/docs/providers#sample',
  lastVerified: null,
});

function daysAgo(now: Date, n: number) {
  return new Date(now.getTime() - n * 86_400_000).toISOString();
}

export function sampleAds(now: Date): NormalizedAd[] {
  const out: NormalizedAd[] = [];
  for (const p of SAMPLE_PRODUCTS) {
    p.ads.forEach((a, i) => {
      const start = daysAgo(now, a.startDaysAgo);
      const end = a.stoppedDaysAgo !== undefined ? daysAgo(now, a.stoppedDaysAgo) : null;
      const vertical = a.format === 'video';
      const media = [{ type: 'image' as const, url: `/api/sample-media/${p.slug}/${i}?w=${vertical ? 360 : 400}&h=${vertical ? 640 : 400}`, width: vertical ? 360 : 400, height: vertical ? 640 : 400 }];
      const reachSrc = a.platform === 'meta' ? 'Meta Ad Library (EU reach) — sample' : 'TikTok Commercial Content API (unique users seen) — sample';
      out.push({
        externalId: `${p.slug}-${i}`,
        platform: a.platform,
        advertiser: a.advertiser,
        advertiserUrl: `https://${a.domain}/`,
        body: a.body,
        headline: a.headline,
        cta: a.cta,
        format: a.format,
        durationS: a.durationS ?? null,
        landingUrl: `https://${a.domain}${a.path}`,
        sourceUrl: null,
        media,
        countries: a.countries,
        languages: [a.language],
        platformStart: start,
        platformEnd: end,
        active: end === null,
        metrics: {
          reach: a.reach ? providerMetric({ lower: a.reach[0], upper: a.reach[1] }, reachSrc, now.toISOString()) : unavailable('Reach not reported for this ad'),
          spend: unavailable('Not published for commercial ads'),
          impressions: unavailable('Not published for commercial ads'),
          likes: unavailable('Engagement not provided by this source'),
        },
      });
    });
  }
  return out;
}

function matches(ad: NormalizedAd, q: AdQuery): boolean {
  const words = tokens(q.q);
  const text = tokens(`${ad.headline} ${ad.body} ${ad.advertiser} ${ad.landingUrl}`);
  if (words.length && !words.some(w => text.some(t => t.startsWith(w)))) return false;
  if (q.countries.length && !ad.countries.some(c => q.countries.includes(c))) return false;
  if (q.platform?.length && !q.platform.includes(ad.platform)) return false;
  if (q.activeStatus === 'active' && ad.active !== true) return false;
  if (q.activeStatus === 'inactive' && ad.active !== false) return false;
  if (q.mediaType === 'video' && ad.format !== 'video') return false;
  if (q.mediaType === 'image' && ad.format !== 'image') return false;
  if (q.advertiser && !(ad.advertiser ?? '').toLowerCase().includes(q.advertiser.toLowerCase())) return false;
  if (q.dateFrom && ad.platformStart && ad.platformStart.slice(0, 10) < q.dateFrom && (ad.platformEnd ?? '9999') < q.dateFrom) return false;
  return true;
}

export const sampleAdsProvider: AdsProvider = {
  info: info('ads'),
  supportedFilters: ['q', 'countries', 'platform', 'activeStatus', 'mediaType', 'advertiser', 'dateFrom'],
  async search(ctx, q) {
    const all = sampleAds(ctx.now()).filter(a => matches(a, q));
    const start = q.cursor ? Number(q.cursor) : 0;
    const limit = q.limit ?? 50;
    return {
      ads: all.slice(start, start + limit),
      nextCursor: start + limit < all.length ? String(start + limit) : null,
      fetchedAt: ctx.now().toISOString(),
      notes: ['Sample data: fictional advertisers and products for the demo.'],
    };
  },
  async test() { return { ok: true, message: 'Sample data is built in.' }; },
};

export function sampleOffersFor(query: string, now: Date): SupplierOffer[] {
  const words = tokens(query);
  const scored = SAMPLE_PRODUCTS.map(p => ({ p, hit: words.filter(w => p.keywords.includes(w) || tokens(p.name).includes(w)).length }))
    .filter(x => x.hit > 0).sort((a, b) => b.hit - a.hit);
  const offers: SupplierOffer[] = [];
  for (const { p } of scored.slice(0, 2)) {
    for (const o of p.offers) {
      offers.push({
        provider: 'sample', externalId: o.id, title: o.title,
        url: `https://supplier.example/item/${o.id}`,
        imageUrl: `/api/sample-media/${p.slug}/offer-${o.id}?w=400&h=400`,
        priceCents: o.price, currency: 'USD', shippingCents: o.shipping,
        shipsTo: ['DE', 'FR', 'NL', 'ES', 'IT', 'SE', 'PL', 'IE', 'BE', 'AT', 'US', 'GB'],
        deliveryDays: o.delivery ? { min: o.delivery[0], max: o.delivery[1] } : null,
        rating: o.rating, reviews: o.reviews, orders: o.orders, supplierName: o.supplier, supplierRating: o.supplierRating,
        moq: o.moq, variants: o.variants, inventory: o.inventory, returns: o.returns,
        updatedAt: now.toISOString(), isSample: true,
      });
    }
  }
  return offers;
}

export const sampleSuppliersProvider: SuppliersProvider = {
  info: info('suppliers'),
  async search(ctx, q) {
    return { offers: sampleOffersFor(q.q, ctx.now()), fetchedAt: ctx.now().toISOString(), notes: ['Sample data: fictional suppliers.'] };
  },
  async test() { return { ok: true, message: 'Sample data is built in.' }; },
};
