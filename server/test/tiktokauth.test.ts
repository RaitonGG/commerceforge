import { describe, it, expect } from 'vitest';
import { tiktokAuthorizeUrl, parseTiktokRedirect, exchangeTiktokCode } from '../src/providers/campaigns/tiktokAuth.js';

describe('TikTok advertiser approval', () => {
  it('builds the portal authorization link with app_id, state and redirect_uri', () => {
    const u = new URL(tiktokAuthorizeUrl('123', 'http://localhost:8787/integrations/tiktok', 'st8'));
    expect(u.origin + u.pathname).toBe('https://business-api.tiktok.com/portal/auth');
    expect(Object.fromEntries(u.searchParams)).toEqual({ app_id: '123', state: 'st8', redirect_uri: 'http://localhost:8787/integrations/tiktok' });
  });
  it('reads auth_code and state from the address TikTok returns to, and rejects one without a code', () => {
    expect(parseTiktokRedirect('http://localhost:8787/integrations/tiktok?auth_code=abc&code=abc&state=st8')).toEqual({ authCode: 'abc', state: 'st8' });
    expect(parseTiktokRedirect('https://x.example/cb?a=1?auth_code=zz')).toEqual({ authCode: 'zz', state: null });
    expect(parseTiktokRedirect('http://localhost:8787/integrations')).toBeNull();
    expect(parseTiktokRedirect('not a url')).toBeNull();
  });
  it('swaps the code for a token at /oauth2/access_token/ and returns the approved ad accounts', async () => {
    const calls: { url: string; body: any }[] = [];
    const fetch = async (url: string, init?: { body?: string }) => { calls.push({ url, body: JSON.parse(init!.body!) }); return { status: 200, text: JSON.stringify({ code: 0, data: { access_token: 'tok', advertiser_ids: [111, '222'], scope: [4] } }) }; };
    const r = await exchangeTiktokCode({ fetch, now: () => new Date() } as any, 'app', 'sec', 'code1');
    expect(calls[0].url).toBe('https://business-api.tiktok.com/open_api/v1.3/oauth2/access_token/');
    expect(calls[0].body).toEqual({ app_id: 'app', secret: 'sec', auth_code: 'code1' });
    expect(r).toEqual({ accessToken: 'tok', advertiserIds: ['111', '222'] });
  });
  it('a refused code is an error that says to connect again, never a saved empty token', async () => {
    const fetch = async () => ({ status: 200, text: JSON.stringify({ code: 40102, message: 'auth_code expired', data: {} }) });
    await expect(exchangeTiktokCode({ fetch, now: () => new Date() } as any, 'app', 'sec', 'old')).rejects.toThrow(/Connect again/);
  });
});

describe('Connect with TikTok, end to end through the API', async () => {
  const { makeApp, Client } = await import('./helpers.js');
  const { credentials } = await import('../src/services/connections.js');
  it('start needs the app keys; the returned approval only counts with its own state; the token and first ad account are saved, never shown back', async () => {
    const seen: string[] = [];
    const fetch = (async (url: string) => {
      seen.push(url);
      if (url.includes('oauth2/access_token')) return { status: 200, headers: {}, text: JSON.stringify({ code: 0, data: { access_token: 'long-term-token', advertiser_ids: ['777'] } }) };
      return { status: 200, headers: {}, text: JSON.stringify({ code: 0, data: { list: [{ name: 'Shop', currency: 'EUR' }] } }) };
    }) as any;
    const t = await makeApp({ fetch, cfg: { sampleMode: false } });
    const c = new Client(t.app); await c.signup();
    const orgId = t.ctx.db.get<{ id: string }>('SELECT id FROM orgs LIMIT 1')!.id;

    expect((await c.post('/api/integrations/tiktok_ads/oauth/start')).statusCode).toBe(400);
    await c.put('/api/integrations/tiktok_ads', { appId: 'app1', appSecret: 'sec1' });
    const start = (await c.post('/api/integrations/tiktok_ads/oauth/start')).data;
    const state = new URL(start.url).searchParams.get('state')!;
    expect(start.url).toContain('app_id=app1');
    expect(start.redirectUri).toMatch(/\/integrations\/tiktok$/);

    expect((await c.post('/api/integrations/tiktok_ads/oauth/exchange', { address: `${start.redirectUri}?auth_code=x` })).statusCode).toBe(400);
    const forged = await c.post('/api/integrations/tiktok_ads/oauth/exchange', { address: `${start.redirectUri}?auth_code=x&state=forged` });
    expect(forged.statusCode).toBe(400);
    expect(seen.some(u => u.includes('access_token'))).toBe(false);

    const ok = await c.post('/api/integrations/tiktok_ads/oauth/exchange', { address: `${start.redirectUri}?auth_code=good&state=${state}` });
    expect(ok.statusCode).toBe(200);
    expect(credentials(t.ctx, orgId, 'tiktok_ads')).toMatchObject({ appId: 'app1', accessToken: 'long-term-token', advertiserId: '777' });
    // the same approval cannot be replayed
    expect((await c.post('/api/integrations/tiktok_ads/oauth/exchange', { address: `${start.redirectUri}?auth_code=good&state=${state}` })).statusCode).toBe(400);
    const listed = JSON.stringify((await c.get('/api/integrations')).data);
    expect(listed).not.toContain('long-term-token');
    expect(listed).not.toContain('sec1');
    await t.close();
  });
});
