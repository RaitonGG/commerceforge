import type { SuppliersProvider, ProviderContext } from '../types.js';
import { classifyHttp, ProviderError } from '../types.js';
import type { SupplierOffer } from '../../core/suppliers.js';
import { hmacHex } from '../../security.js';

const cents = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const s = String(v).split('--')[0].replace(/[^0-9.]/g, ''); // CJ sometimes returns ranges like "3.10 -- 4.20"
  const n = Number(s);
  return Number.isFinite(n) && s !== '' ? Math.round(n * 100) : null;
};

// ---- CJdropshipping API 2.0 (docs/PROVIDER_RESEARCH.md §4, verified) -------------

const CJ = 'https://developers.cjdropshipping.com/api2.0/v1';
const cjTokens = new Map<string, { token: string; expires: number }>();
let cjLastCall = 0;

async function cjThrottle() {
  const wait = cjLastCall + 1050 - Date.now(); // QPS = 1
  if (wait > 0) await new Promise(r => setTimeout(r, wait));
  cjLastCall = Date.now();
}

async function cjToken(ctx: ProviderContext): Promise<string> {
  const apiKey = ctx.credentials?.apiKey;
  if (!apiKey) throw new ProviderError('missing_credentials', 'Add your CJdropshipping API key under Integrations.', 'cj');
  const cached = cjTokens.get(apiKey);
  if (cached && cached.expires > ctx.now().getTime()) return cached.token;
  await cjThrottle();
  const res = await ctx.fetch(`${CJ}/authentication/getAccessToken`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ apiKey }) });
  if (res.status !== 200) throw classifyHttp('CJdropshipping', res.status, res.text);
  const body = JSON.parse(res.text);
  if (!body.result || !body.data?.accessToken) throw new ProviderError('invalid_credentials', `CJdropshipping rejected the API key: ${body.message ?? 'unknown error'}`, 'cj');
  const exp = Date.parse(body.data.accessTokenExpiryDate ?? '') || ctx.now().getTime() + 7 * 86_400_000;
  cjTokens.set(apiKey, { token: body.data.accessToken, expires: exp - 3_600_000 });
  return body.data.accessToken;
}

export const cjProvider: SuppliersProvider = {
  info: {
    id: 'cj', name: 'CJdropshipping', category: 'suppliers', status: 'implemented_unverified',
    summary: 'Product search, prices, inventory and delivery cycle through CJ’s official API 2.0.',
    capabilities: ['Keyword search', 'Destination country', 'Price', 'Warehouse inventory', 'Delivery cycle', 'Supplier name'],
    unsupported: ['Product ratings and reviews', 'Shipping cost in search results (needs a freight quote per variant)'],
    credentials: [{ key: 'apiKey', label: 'API key', secret: true, help: 'From your CJ account: Authorization → API.' }],
    approvals: ['A CJdropshipping account with API access'],
    limitations: ['1 request per second.', 'Search returns at most 6000 records.', 'Shipping cost is quoted separately and shown as unavailable in search.'],
    costs: 'Free API; you pay CJ for orders you place.',
    docsUrl: 'https://developers.cjdropshipping.com/en/api/api2/api/product.html',
    lastVerified: null,
  },
  async search(ctx, q) {
    const token = await cjToken(ctx);
    await cjThrottle();
    const params = new URLSearchParams({ keyWord: q.q.slice(0, 200), page: '1', size: String(Math.min(q.limit ?? 20, 100)), countryCode: q.shipTo });
    const res = await ctx.fetch(`${CJ}/product/listV2?${params}`, { headers: { 'CJ-Access-Token': token } });
    if (res.status !== 200) throw classifyHttp('CJdropshipping', res.status, res.text);
    const body = JSON.parse(res.text);
    if (!body.result) throw new ProviderError('provider_error', `CJdropshipping: ${body.message ?? 'request failed'}`, 'cj');
    const fetchedAt = ctx.now().toISOString();
    const products = (body.data?.content ?? []).flatMap((c: { productList?: unknown[] }) => c.productList ?? []) as Record<string, unknown>[];
    const offers: SupplierOffer[] = products.map(p => {
      const cycle = String(p.deliveryCycle ?? '').match(/(\d+)\s*-\s*(\d+)/);
      return {
        provider: 'cj', externalId: String(p.id ?? p.spu ?? ''), title: String(p.nameEn ?? ''),
        url: `https://cjdropshipping.com/product/-p-${encodeURIComponent(String(p.id ?? ''))}.html`,
        imageUrl: typeof p.bigImage === 'string' ? p.bigImage : null,
        priceCents: cents(p.nowPrice ?? p.discountPrice ?? p.sellPrice), currency: 'USD',
        shippingCents: null, shipsTo: [q.shipTo],
        deliveryDays: cycle ? { min: Number(cycle[1]), max: Number(cycle[2]) } : null,
        rating: null, reviews: null, orders: typeof p.listedNum === 'number' ? null : null,
        supplierName: typeof p.supplierName === 'string' ? p.supplierName : 'CJdropshipping',
        supplierRating: null, moq: 1, variants: null,
        inventory: typeof p.warehouseInventoryNum === 'number' ? p.warehouseInventoryNum : null,
        returns: null, updatedAt: fetchedAt,
      };
    }).filter((o: SupplierOffer) => o.externalId && o.title);
    return { offers, fetchedAt, notes: ['Shipping cost from CJ requires a freight quote; enter it in the economics calculator or request a quote.'] };
  },
  async test(ctx) { await cjToken(ctx); return { ok: true, message: 'CJdropshipping issued an access token.' }; },
};

// ---- AliExpress affiliate API (UNVERIFIED, docs/PROVIDER_RESEARCH.md §3) -------------

/**
 * Built from the method names the open platform publishes and the TOP-style
 * signing used by Alibaba gateways. The official docs could not be read, so
 * the adapter refuses to run until the operator confirms the gateway details
 * (credential `confirmedGateway` = "yes") after checking them in the console.
 */
export function aliSign(params: Record<string, string>, secret: string): string {
  const base = Object.keys(params).filter(k => k !== 'sign').sort().map(k => `${k}${params[k]}`).join('');
  return hmacHex(secret, base).toUpperCase();
}

export const aliexpressProvider: SuppliersProvider = {
  info: {
    id: 'aliexpress', name: 'AliExpress (affiliate API)', category: 'suppliers', status: 'implemented_unverified',
    summary: 'Product search with prices, ratings and affiliate links through the AliExpress Open Platform affiliate API.',
    capabilities: ['Keyword search', 'Ship-to country', 'Price', 'Rating', 'Recent volume', 'Affiliate promotion link'],
    unsupported: ['Exact shipping cost (not in search results)', 'Supplier store rating'],
    credentials: [
      { key: 'appKey', label: 'App key', secret: false },
      { key: 'appSecret', label: 'App secret', secret: true },
      { key: 'trackingId', label: 'Tracking ID', secret: false, optional: true, help: 'Your Portals tracking ID, used to generate affiliate links.' },
      { key: 'gateway', label: 'Gateway URL', secret: false, optional: true, placeholder: 'https://api-sg.aliexpress.com/sync' },
      { key: 'confirmedGateway', label: 'I checked the gateway and signing in the AliExpress console (type yes)', secret: false },
    ],
    approvals: ['AliExpress Portals affiliate account', 'Open Platform app approved for affiliate APIs'],
    limitations: ['Gateway and signature details could not be verified from public docs; confirm them in your Open Platform console before enabling.', 'Ratings and volume are AliExpress-reported.'],
    costs: 'Free API; affiliate commission terms apply.',
    docsUrl: 'https://openservice.aliexpress.com/doc/api.htm',
    lastVerified: null,
  },
  async search(ctx, q) {
    const c = ctx.credentials;
    if (!c?.appKey || !c.appSecret) throw new ProviderError('missing_credentials', 'Add your AliExpress app key and secret under Integrations.', 'aliexpress');
    if (c.confirmedGateway?.toLowerCase() !== 'yes') throw new ProviderError('unsupported', 'AliExpress is disabled until you confirm the gateway and signing details from your console (see docs/PROVIDERS.md).', 'aliexpress');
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
