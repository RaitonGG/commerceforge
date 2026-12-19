import { describe, it, expect } from 'vitest';
import { testShopify } from '../src/providers/store/shopify.js';

describe('Shopify client credentials', () => {
  it('trades client ID and secret for a token, reuses it, and sends it to GraphQL', async () => {
    const calls: { url: string; body?: string; headers?: Record<string, string> }[] = [];
    const fetch = async (url: string, init: any = {}) => {
      calls.push({ url, body: init.body, headers: init.headers });
      if (url.endsWith('/admin/oauth/access_token')) return { status: 200, text: JSON.stringify({ access_token: 'tok-cc', expires_in: 86399, scope: 'write_products' }) };
      return { status: 200, text: JSON.stringify({ data: { shop: { name: 'Dev', myshopifyDomain: 'dev-cc.myshopify.com', currencyCode: 'USD' } } }) };
    };
    const ctx = { credentials: { shop: 'dev-cc.myshopify.com', clientId: 'cid', clientSecret: 'not-a-real-secret' }, fetch, now: () => new Date() } as any;
    await testShopify(ctx);
    await testShopify(ctx);
    const tokenCalls = calls.filter(c => c.url.endsWith('/admin/oauth/access_token'));
    expect(tokenCalls).toHaveLength(1);
    expect(new URLSearchParams(tokenCalls[0].body).get('grant_type')).toBe('client_credentials');
    expect(calls.filter(c => c.url.includes('graphql.json')).every(c => c.headers?.['X-Shopify-Access-Token'] === 'tok-cc')).toBe(true);
  });

  it('asks for credentials when neither a token nor ID and secret are given', async () => {
    const ctx = { credentials: { shop: 'dev-x.myshopify.com' }, fetch: async () => ({ status: 500, text: '' }), now: () => new Date() } as any;
    await expect(testShopify(ctx)).rejects.toThrow(/client ID and secret/);
  });
});
