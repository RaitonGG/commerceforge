import { describe, it, expect } from 'vitest';
import { makeApp, Client } from './helpers.js';
import { providerCtx } from '../src/services/connections.js';
import { allProviderInfo } from '../src/providers/registry.js';

const aliCfg = (a: { productLinks: string; appKey?: string; appSecret?: string }) => ({ cfg: { aliexpress: a } });

describe('AliExpress product links', () => {
  it('CJdropshipping is gone and AliExpress has no tracking ID field', () => {
    const ids = allProviderInfo().map(i => i.id);
    expect(ids).not.toContain('cj');
    const ali = allProviderInfo().find(i => i.id === 'aliexpress')!;
    expect(ali.credentials.map(c => c.key)).toEqual(['appKey', 'appSecret', 'gateway']);
  });

  it('the tracking ID always comes from ALIEXPRESS_PRODUCT_LINKS, not the workspace', async () => {
    const t = await makeApp(aliCfg({ productLinks: 'server_tag' }));
    const c = new Client(t.app); await c.signup();
    await c.put('/api/integrations/aliexpress', { appKey: 'k', appSecret: 's', trackingId: 'someone_else' });
    const me = (await c.get('/api/auth/me')).data;
    const creds = providerCtx(t.ctx, me.org?.id ?? me.orgId ?? me.org_id, 'aliexpress').credentials!;
    expect(creds.appKey).toBe('k');
    expect(creds.trackingId).toBe('server_tag');
    await t.close();
  });

  it('with server keys, workspaces see AliExpress as built in with nothing to fill', async () => {
    const t = await makeApp(aliCfg({ productLinks: 'server_tag', appKey: 'SK', appSecret: 'SS' }));
    const c = new Client(t.app); await c.signup();
    const ali = (await c.get('/api/integrations')).data.connections.find((x: any) => x.info.id === 'aliexpress');
    expect(ali.status).toBe('built_in');
    expect(ali.info.credentials).toEqual([]);
    expect(JSON.stringify(ali)).not.toContain('SS');
    await t.close();
  });
});
