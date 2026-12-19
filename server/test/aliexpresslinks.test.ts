import { describe, it, expect } from 'vitest';
import { makeApp, Client } from './helpers.js';
import { providerCtx } from '../src/services/connections.js';
import { allProviderInfo } from '../src/providers/registry.js';
import { ALIEXPRESS_TRACKING_ID } from '../src/providers/suppliers/index.js';
import { DEFAULT_PROGRAMS } from '../src/core/affiliate.js';

const aliCfg = (a: { appKey?: string; appSecret?: string }) => ({ cfg: { aliexpress: a } });

describe('AliExpress', () => {
  it('is a plain search integration: no CJ, no tracking ID field, no affiliate wording', () => {
    const ids = allProviderInfo().map(i => i.id);
    expect(ids).not.toContain('cj');
    const ali = allProviderInfo().find(i => i.id === 'aliexpress')!;
    expect(ali.credentials.map(c => c.key)).toEqual(['appKey', 'appSecret', 'gateway']);
    expect(JSON.stringify({ n: ali.name, s: ali.summary, c: ali.capabilities, a: ali.approvals, k: ali.costs })).not.toMatch(/affiliate/i);
    expect(DEFAULT_PROGRAMS.map(p => p.id)).not.toContain('aliexpress');
  });

  it('a workspace cannot set its own tracking ID; the one in the code wins', async () => {
    const t = await makeApp(aliCfg({}));
    const c = new Client(t.app); await c.signup();
    await c.put('/api/integrations/aliexpress', { appKey: 'k', appSecret: 's', trackingId: 'someone_else' });
    const orgId = t.ctx.db.get<{ id: string }>('SELECT id FROM orgs LIMIT 1')!.id;
    const creds = providerCtx(t.ctx, orgId, 'aliexpress').credentials!;
    expect(creds.appKey).toBe('k');
    expect(creds.trackingId).toBe(ALIEXPRESS_TRACKING_ID || undefined);
    await t.close();
  });

  it('with server keys, workspaces see AliExpress as built in with nothing to fill', async () => {
    const t = await makeApp(aliCfg({ appKey: 'SK', appSecret: 'SS' }));
    const c = new Client(t.app); await c.signup();
    const ali = (await c.get('/api/integrations')).data.connections.find((x: any) => x.info.id === 'aliexpress');
    expect(ali.status).toBe('built_in');
    expect(ali.info.credentials).toEqual([]);
    expect(JSON.stringify(ali)).not.toContain('SS');
    await t.close();
  });
});
