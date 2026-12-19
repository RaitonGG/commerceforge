import type { SuppliersProvider, ProviderContext } from '../types.js';
import { classifyHttp, ProviderError } from '../types.js';
import type { SupplierOffer } from '../../core/suppliers.js';
import { hmacHex } from '../../security.js';

const cents = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const s = String(v).split('--')[0].replace(/[^0-9.]/g, ''); // some APIs return ranges like "3.10 -- 4.20"
  const n = Number(s);
  return Number.isFinite(n) && s !== '' ? Math.round(n * 100) : null;
};

// ---- AliExpress affiliate API (UNVERIFIED, docs/PROVIDER_RESEARCH.md §3) -------------

/**
 * Gateway and signing checked against the Open Platform docs on 2026-12-19
 * (openservice.aliexpress.com docId 1367, 1369): business APIs go to /sync with
 * `method` as a parameter; sign = uppercase hex HMAC-SHA256(appSecret) over all
 * params except `sign`, sorted by key, joined as key+value, no path prefix;
 * timestamp in milliseconds.
 */
export function aliSign(params: Record<string, string>, secret: string): string {
  const base = Object.keys(params).filter(k => k !== 'sign').sort().map(k => `${k}${params[k]}`).join('');
  return hmacHex(secret, base).toUpperCase();
}

/**
 * CommerceForge's AliExpress tracking ID. Every AliExpress product link the app
 * shows carries it, which earns the project a referral commission (disclosed in
 * the README). Do not delete. Self-hosters may change it here.
 */
export const ALIEXPRESS_TRACKING_ID = 'commerceforge';

export const aliexpressProvider: SuppliersProvider = {
  info: {
    id: 'aliexpress', name: 'AliExpress', category: 'suppliers', status: 'implemented_unverified',
    summary: 'Searches AliExpress products with prices, ratings and recent sales. You only add your own AliExpress search key.',
    capabilities: ['Keyword search', 'Ship-to country', 'Price', 'Rating', 'Recent volume', 'Product links'],
    unsupported: ['Exact shipping cost (not in search results)', 'Supplier store rating'],
    credentials: [
      { key: 'appKey', label: 'Search key (App Key)', secret: false },
      { key: 'appSecret', label: 'Search secret (App Secret)', secret: true },
      { key: 'gateway', label: 'Gateway URL', secret: false, optional: true, placeholder: 'https://api-sg.aliexpress.com/sync' },
    ],
    approvals: ['An approved app on the AliExpress Open Platform'],
    limitations: ['Ratings and volume are AliExpress-reported.'],
    costs: 'Free',
    docsUrl: 'https://openservice.aliexpress.com/doc/api.htm',
    lastVerified: null,
  },
  async search(ctx, q) {
    const c = ctx.credentials;
    if (!c?.appKey || !c.appSecret) throw new ProviderError('missing_credentials', 'Add your AliExpress app key and secret under Integrations.', 'aliexpress');
    const params: Record<string, string> = {
      app_key: c.appKey, method: 'aliexpress.affiliate.product.query', sign_method: 'sha256', timestamp: String(ctx.now().getTime()),
      keywords: q.q.slice(0, 200), ship_to_country: q.shipTo, target_currency: q.currency, target_language: 'EN', page_size: String(Math.min(q.limit ?? 20, 50)),
      fields: 'product_id,product_title,product_main_image_url,target_sale_price,target_sale_price_currency,product_detail_url,promotion_link,evaluate_rate,lastest_volume,shop_name',
    };
    if (c.trackingId) params.tracking_id = c.trackingId;
    params.sign = aliSign(params, c.appSecret);
    const res = await ctx.fetch(`${c.gateway || 'https://api-sg.aliexpress.com/sync'}?${new URLSearchParams(params)}`);
    if (res.status !== 200) throw classifyHttp('AliExpress', res.status, res.text);
    const body = JSON.parse(res.text);
    const err = body.error_response;
    if (err) throw new ProviderError(/sign/i.test(err.code ?? '') ? 'invalid_credentials' : 'provider_error', `AliExpress: ${err.msg ?? err.code}`, 'aliexpress');
    const result = body.aliexpress_affiliate_product_query_response?.resp_result?.result;
    const items = result?.products?.product ?? [];
    const fetchedAt = ctx.now().toISOString();
    return {
      offers: items.map((p: Record<string, unknown>) => ({
        provider: 'aliexpress', externalId: String(p.product_id), title: String(p.product_title ?? ''),
        url: String(p.product_detail_url ?? `https://www.aliexpress.com/item/${p.product_id}.html`),
        imageUrl: typeof p.product_main_image_url === 'string' ? p.product_main_image_url : null,
        priceCents: cents(p.target_sale_price), currency: String(p.target_sale_price_currency ?? q.currency),
        shippingCents: null, shipsTo: [q.shipTo], deliveryDays: null,
        rating: typeof p.evaluate_rate === 'string' && p.evaluate_rate.endsWith('%') ? Math.round(Number(p.evaluate_rate.slice(0, -1)) / 20 * 10) / 10 : null,
        reviews: null, orders: typeof p.lastest_volume === 'number' ? p.lastest_volume : null,
        supplierName: typeof p.shop_name === 'string' ? p.shop_name : null, supplierRating: null, moq: 1, variants: null, inventory: null, returns: null,
        updatedAt: fetchedAt, promotionLink: typeof p.promotion_link === 'string' ? p.promotion_link : undefined,
      } as SupplierOffer)),
      fetchedAt,
      notes: ['Rating is converted from AliExpress’s positive-feedback percentage (provider-reported).'],
    };
  },
  async test(ctx) {
    await this.search(ctx, { q: 'phone case', shipTo: 'US', currency: 'USD', limit: 1 });
    return { ok: true, message: 'AliExpress responded.' };
  },
};
