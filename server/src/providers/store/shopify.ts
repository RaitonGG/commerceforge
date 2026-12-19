import type { ProviderContext, ProviderInfo } from '../types.js';
import { classifyHttp, ProviderError } from '../types.js';
import { hmacHex, safeEqual } from '../../security.js';
import type { StoreContent } from '../../generators/schemas.js';

/**
 * Shopify Admin API. Facts in docs/PROVIDER_RESEARCH.md §5.
 * Shopify offers no API to create a merchant store, so the user creates or
 * opens a store (optionally through the configured Shopify referral link) and
 * authorizes CommerceForge with OAuth or a custom-app token. Products are
 * written with productSet as DRAFT; pages are created unpublished. Nothing is
 * made visible to shoppers by CommerceForge.
 */

export const SHOPIFY_API_VERSION = '2026-10';
export const SHOP_RE = /^[a-zA-Z0-9][a-zA-Z0-9-]*\.myshopify\.com$/;

export const shopifyInfo: ProviderInfo = {
  id: 'shopify', name: 'Shopify', category: 'store', status: 'implemented_unverified',
  summary: 'Creates draft products and unpublished pages in your Shopify store through the Admin GraphQL API.',
  capabilities: ['OAuth connect', 'Client credentials (Dev Dashboard app, same organization)', 'Legacy custom-app token', 'Create draft product with variants (productSet)', 'Create unpublished pages', 'Shopify CSV export'],
  unsupported: ['Creating a Shopify store or subscription', 'Uploading a theme (needs a Shopify exemption)', 'Publishing products to sales channels'],
  credentials: [
    { key: 'shop', label: 'Store domain', secret: false, placeholder: 'your-store.myshopify.com' },
    { key: 'clientId', label: 'App client ID', secret: false, optional: true, help: 'From your app in the Shopify Dev Dashboard (Settings). Works for stores in the same Shopify organization as the app, such as a free dev store.' },
    { key: 'clientSecret', label: 'App client secret', secret: true, optional: true, help: 'CommerceForge trades the ID and secret for a 24-hour token and renews it when needed.' },
    { key: 'accessToken', label: 'Admin API access token (instead of ID and secret)', secret: true, optional: true, help: 'A token from an existing legacy custom app, or filled in by OAuth. New admin custom apps cannot be created since 2026-01-01.' },
  ],
  approvals: ['A Shopify store you own', 'For OAuth: a Shopify app (client ID and secret) configured by the instance operator'],
  limitations: ['Store creation is a manual step on shopify.com.', 'Theme upload is not available to general apps; the generated design is exported as a preview and CSV.', 'API version 2026-10.'],
  costs: 'Shopify plan fees are paid by you to Shopify.',
  docsUrl: 'https://shopify.dev/docs/api/admin-graphql',
  lastVerified: null,
};

export function authorizeUrl(shop: string, clientId: string, scopes: string, redirectUri: string, state: string): string {
  if (!SHOP_RE.test(shop)) throw new ProviderError('bad_request', 'Enter a store domain like your-store.myshopify.com.', 'shopify');
  const p = new URLSearchParams({ client_id: clientId, scope: scopes, redirect_uri: redirectUri, state });
  return `https://${shop}/admin/oauth/authorize?${p}`;
}

/** Verify the OAuth callback: HMAC-SHA256 (hex) over the remaining params sorted and joined as k=v&k=v. */
export function verifyCallbackHmac(query: Record<string, string>, secret: string): boolean {
  const { hmac, signature: _sig, ...rest } = query;
  if (!hmac) return false;
  const message = Object.keys(rest).sort().map(k => `${k}=${rest[k]}`).join('&');
  return safeEqual(hmacHex(secret, message), hmac);
}

export async function exchangeCode(ctx: ProviderContext, shop: string, clientId: string, clientSecret: string, code: string) {
  const res = await ctx.fetch(`https://${shop}/admin/oauth/access_token`, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, code, expiring: '1' }).toString(),
  });
  if (res.status !== 200) throw classifyHttp('Shopify', res.status, res.text);
  const b = JSON.parse(res.text);
  return { accessToken: b.access_token as string, scope: b.scope as string, refreshToken: b.refresh_token as string | undefined, expiresIn: b.expires_in as number | undefined };
}

/** Tokens from the client credentials grant last 24 h; cached in memory only, never stored. */
const ccTokens = new Map<string, { token: string; until: number }>();

/** Client credentials grant (shopify.dev .../access-tokens/client-credentials-grant). Only for stores in the app's own organization. */
export async function clientCredentialsToken(ctx: ProviderContext, shop: string, clientId: string, clientSecret: string): Promise<string> {
  const key = `${shop}|${clientId}`;
  const hit = ccTokens.get(key);
  if (hit && hit.until > Date.now()) return hit.token;
  const res = await ctx.fetch(`https://${shop}/admin/oauth/access_token`, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret }).toString(),
  });
  if (res.status !== 200) throw classifyHttp('Shopify', res.status, res.text);
  const b = JSON.parse(res.text);
  if (!b.access_token) throw new ProviderError('provider_error', 'Shopify returned no access token. Is the app installed on this store, and in the same organization?', 'shopify');
  const life = Number(b.expires_in) > 0 ? Number(b.expires_in) : 3600;
  ccTokens.set(key, { token: b.access_token, until: Date.now() + Math.max(60, life - 300) * 1000 });
  return b.access_token as string;
}

async function gql(ctx: ProviderContext, query: string, variables: Record<string, unknown>) {
  const c = ctx.credentials ?? {};
  const shop = c.shop;
  if (!shop) throw new ProviderError('missing_credentials', 'Connect your Shopify store first.', 'shopify');
  if (!SHOP_RE.test(shop)) throw new ProviderError('bad_request', 'The store domain must end in .myshopify.com.', 'shopify');
  const token = c.accessToken || (c.clientId && c.clientSecret ? await clientCredentialsToken(ctx, shop, c.clientId, c.clientSecret) : '');
  if (!token) throw new ProviderError('missing_credentials', 'Enter the app client ID and secret, or an Admin API access token.', 'shopify');
  const res = await ctx.fetch(`https://${shop}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'X-Shopify-Access-Token': token }, body: JSON.stringify({ query, variables }),
  });
  if (res.status !== 200) throw classifyHttp('Shopify', res.status, res.text);
  const body = JSON.parse(res.text);
  if (body.errors?.length) {
    const msg = body.errors.map((e: { message: string }) => e.message).join('; ');
    throw new ProviderError(/throttl/i.test(msg) ? 'rate_limited' : /access/i.test(msg) ? 'permission' : 'provider_error', `Shopify: ${msg}`, 'shopify', /throttl/i.test(msg));
  }
  return body.data;
}

export async function testShopify(ctx: ProviderContext) {
  const d = await gql(ctx, '{ shop { name myshopifyDomain currencyCode } }', {});
  return { ok: true, message: `Connected to ${d.shop.name} (${d.shop.currencyCode}).`, shop: d.shop };
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const paras = (s: string) => s.split(/\n{2,}/).map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');

export function productHtml(c: StoreContent): string {
  return `${paras(c.product.description)}<ul>${c.product.benefits.map(b => `<li><strong>${esc(b.title)}</strong> — ${esc(b.body)}</li>`).join('')}</ul>`;
}

/** Write the store draft: a DRAFT product via productSet and unpublished pages. */
export async function pushDraft(ctx: ProviderContext, c: StoreContent, priceCents: number) {
  const options = c.product.variants.slice(0, 3);
  const combos: string[][] = options.reduce<string[][]>((acc, o) => acc.flatMap(a => o.options.map(v => [...a, v])), [[]]).slice(0, 100);
  const price = (priceCents / 100).toFixed(2);
  const input = {
    title: c.product.title,
    descriptionHtml: productHtml(c),
    handle: c.seo.handle,
    status: 'DRAFT',
    vendor: c.brand.name,
    seo: { title: c.seo.title, description: c.seo.description },
    productOptions: options.map(o => ({ name: o.name, values: o.options.map(v => ({ name: v })) })),
    variants: options.length
      ? combos.map(vals => ({ price, optionValues: vals.map((v, i) => ({ optionName: options[i].name, name: v })) }))
      : [{ price, optionValues: [{ optionName: 'Title', name: 'Default Title' }] }],
  };
  if (!options.length) (input as Record<string, unknown>).productOptions = [{ name: 'Title', values: [{ name: 'Default Title' }] }];
  const d = await gql(ctx, `mutation($input: ProductSetInput!) { productSet(input: $input, synchronous: true) { product { id handle status } userErrors { field message } } }`, { input });
  const errs = d.productSet?.userErrors ?? [];
  if (errs.length) throw new ProviderError('bad_request', `Shopify rejected the product: ${errs.map((e: { message: string }) => e.message).join('; ')}`, 'shopify');
  const pages: { title: string; id: string }[] = [];
  for (const [title, body] of [['About', c.pages.about], ['Contact', c.pages.contact], ['Shipping', c.pages.shipping], ['FAQ', c.faq.map(f => `${f.q}\n${f.a}`).join('\n\n')]] as const) {
    const p = await gql(ctx, `mutation($page: PageCreateInput!) { pageCreate(page: $page) { page { id title } userErrors { field message } } }`, { page: { title, body: paras(body), isPublished: false } });
    if (p.pageCreate?.page) pages.push(p.pageCreate.page);
  }
  return { productId: d.productSet.product.id as string, handle: d.productSet.product.handle as string, pages };
}

/** Shopify product CSV (Admin → Products → Import). Works without any API access. */
export function shopifyCsv(c: StoreContent, priceCents: number | null): string {
  const cols = ['Handle', 'Title', 'Body (HTML)', 'Vendor', 'Product Category', 'Type', 'Tags', 'Published', 'Option1 Name', 'Option1 Value', 'Option2 Name', 'Option2 Value', 'Variant Price', 'Variant Requires Shipping', 'Variant Taxable', 'Image Src', 'SEO Title', 'SEO Description', 'Status'];
  const q = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const o1 = c.product.variants[0], o2 = c.product.variants[1];
  const combos = o1 ? o1.options.flatMap(a => (o2 ? o2.options.map(b => [a, b]) : [[a, '']])) : [['Default Title', '']];
  const price = priceCents !== null ? (priceCents / 100).toFixed(2) : '';
  const rows = combos.map((vals, i) => [
    c.seo.handle, i === 0 ? c.product.title : '', i === 0 ? productHtml(c) : '', i === 0 ? c.brand.name : '', '', '', '', i === 0 ? 'FALSE' : '',
    i === 0 ? (o1?.name ?? 'Title') : '', vals[0], i === 0 ? (o2?.name ?? '') : '', vals[1], price, 'TRUE', 'TRUE',
    i === 0 && c.images.hero?.startsWith('http') ? c.images.hero : '', i === 0 ? c.seo.title : '', i === 0 ? c.seo.description : '', i === 0 ? 'draft' : '',
  ].map(v => q(String(v))).join(','));
  return [cols.join(','), ...rows].join('\n');
}
