import { describe, it, expect } from 'vitest';
import { makeApp, Client } from './helpers.js';
import { saveCredentials, recordResult } from '../src/services/connections.js';
import type { FetchImpl } from '../src/context.js';

// Meta answers ads_archive with code 10 until the Facebook account has confirmed its identity.
const notConfirmed = JSON.stringify({ error: { code: 10, error_subcode: 2332004, message: 'Application does not have permission for this action' } });

describe('Meta Ad Library access', () => {
  it('searches with the Meta Ads token when the Ad Library has none, and says identity is what is missing', async () => {
    const seen: string[] = [];
    const fetch: FetchImpl = async (url) => { seen.push(url); return { status: 400, headers: {}, text: notConfirmed } as any; };
    const t = await makeApp({ fetch, cfg: { sampleMode: false } });
    const c = new Client(t.app); await c.signup();
    const orgId = t.ctx.db.get<{ id: string }>('SELECT id FROM orgs LIMIT 1')!.id;

    let providers = (await c.get('/api/discover/providers')).data;
    expect(providers.find((p: any) => p.id === 'meta_ad_library')).toMatchObject({ connected: false, lastError: null });

    saveCredentials(t.ctx, orgId, 'meta_ads', { accessToken: 'ads-token', adAccountId: 'act_1', pageId: '1' });
    recordResult(t.ctx, orgId, 'meta_ads', true);
    providers = (await c.get('/api/discover/providers')).data;
    expect(providers.find((p: any) => p.id === 'meta_ad_library').connected).toBe(true);

    const r = await c.post('/api/discover/search', { provider: 'meta_ad_library', q: 'neck fan', countries: ['DE'], activeStatus: 'all' });
    expect(r.statusCode).toBeGreaterThanOrEqual(400);
    expect(seen[0]).toContain('/ads_archive');
    expect(seen[0]).toContain('access_token=ads-token');
    expect(JSON.stringify(r.data)).toMatch(/facebook\.com\/ID/);

    providers = (await c.get('/api/discover/providers')).data;
    expect(providers.find((p: any) => p.id === 'meta_ad_library').lastError).toMatch(/facebook\.com\/ID/);

    // Waiting on Meta's identity review is shown as waiting, not as a broken connection.
    const integ = (await c.get('/api/integrations')).data.connections;
    expect(integ.find((x: any) => x.info.id === 'meta_ad_library').status).toBe('waiting_on_provider');
    const dash = (await c.get('/api/dashboard')).data;
    expect(dash.connections.find((x: any) => x.provider === 'meta_ad_library').status).toBe('waiting_on_provider');
    await t.close();
  });
});
