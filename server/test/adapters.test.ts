import { describe, it, expect } from 'vitest';
import { metaAds, tiktokAds } from '../src/providers/campaigns/index.js';
import type { CampaignConfig } from '../src/core/campaign.js';

const cfg = (o: Partial<CampaignConfig> = {}): CampaignConfig => ({
  name: 'Test', platform: 'meta', objective: 'OUTCOME_SALES', destinationUrl: 'https://shop.example/products/x', creativeIds: ['c1'],
  primaryText: 'Primary', headline: 'Headline', cta: 'SHOP_NOW', countries: ['DE'], ageMin: 25, ageMax: 44, placements: 'automatic',
  dailyBudgetCents: 2000, currency: 'EUR', startDate: '2027-01-01', endDate: '2027-01-07', ...o,
});

function recorder(reply: (url: string) => unknown) {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  const fetch = async (url: string, init?: { body?: string; headers?: Record<string, string> }) => {
    let body: Record<string, unknown> = {};
    if (init?.body) { try { body = JSON.parse(init.body); } catch { body = Object.fromEntries(new URLSearchParams(init.body)); } }
    calls.push({ url, body });
    return { status: 200, text: JSON.stringify(reply(url)) };
  };
  return { calls, fetch };
}

describe('TikTok publish sends the authorized maximum as a hard total, nothing live until the last step', () => {
  it('campaign total budget = authorized maximum in currency units; ad group disabled; ages follow the config', async () => {
    let n = 0;
    const r = recorder(u => u.includes('advertiser/info') ? { code: 0, data: { list: [{ currency: 'EUR' }] } } : { code: 0, data: { campaign_id: `c${++n}`, adgroup_id: `g${n}` } });
    const ctx = { credentials: { accessToken: 'test-token', advertiserId: '42', locationIds: '{"DE":"2921044"}' }, fetch: r.fetch, now: () => new Date() };
    await tiktokAds.publish(ctx, cfg({ platform: 'tiktok', objective: 'WEB_CONVERSIONS' }), { maxSpendCents: 14000, creatives: [], idempotencyKey: 'k-0001' });
    const camp = r.calls.find(c => c.url.endsWith('campaign/create/'))!;
    expect(camp.body.budget_mode).toBe('BUDGET_MODE_TOTAL');
    expect(camp.body.budget).toBe(140);
    expect(camp.body.operation_status).toBe('DISABLE');
    const group = r.calls.find(c => c.url.endsWith('adgroup/create/'))!;
    expect(group.body.operation_status).toBe('DISABLE');
    expect(group.body.budget).toBe(20);
    expect(group.body.age_groups).toEqual(['AGE_25_34', 'AGE_35_44']);
    expect(group.body.location_ids).toEqual(['2921044']);
    // enabling the campaign is the last call
    expect(r.calls.at(-1)!.url).toContain('campaign/status/update/');
  });
  it('refuses to publish when a country has no TikTok location ID', async () => {
    const r = recorder(() => ({ code: 0, data: {} }));
    const ctx = { credentials: { accessToken: 't', advertiserId: '42', locationIds: '{}' }, fetch: r.fetch, now: () => new Date() };
    await expect(tiktokAds.publish(ctx, cfg({ platform: 'tiktok', objective: 'WEB_CONVERSIONS' }), { maxSpendCents: 14000, creatives: [], idempotencyKey: 'k-0002' })).rejects.toThrow(/location/i);
    expect(r.calls).toHaveLength(0);
  });
});

describe('Meta publish', () => {
  it('below Meta’s spend-cap minimum, the ad set lifetime budget is the cap; activation comes last', async () => {
    let n = 0;
    const r = recorder(u => u.includes('act_1?') ? { currency: 'EUR' } : { id: `o${++n}` });
    const ctx = { credentials: { accessToken: 'test-token', adAccountId: 'act_1', pageId: 'p1' }, fetch: r.fetch, now: () => new Date() };
    await metaAds.publish(ctx, cfg({ dailyBudgetCents: 300 }), { maxSpendCents: 2100, creatives: [{ id: 'c1', videoUrl: null, imageUrl: 'https://cf.example/m.png' }], idempotencyKey: 'k-0003' });
    const camp = r.calls.find(c => c.url.endsWith('/campaigns'))!;
    expect(camp.body.spend_cap).toBeUndefined();
    const adset = r.calls.find(c => c.url.endsWith('/adsets'))!;
    expect(adset.body.lifetime_budget).toBe('2100');
    expect(adset.body.end_time).toBeTruthy();
    expect(JSON.parse(String(adset.body.targeting)).age_min).toBe(25);
    const activations = r.calls.filter(c => c.body.status === 'ACTIVE');
    const firstActivation = r.calls.indexOf(activations[0]);
    expect(r.calls.slice(0, firstActivation).every(c => c.body.status !== 'ACTIVE')).toBe(true);
    expect(r.calls.slice(firstActivation).every(c => c.body.status === 'ACTIVE')).toBe(true);
    // the campaign itself is switched on last
    expect(r.calls.at(-1)!.url.endsWith('/o1')).toBe(true); // o1 is the campaign: the first object created
    expect(r.calls.at(-1)!.body.status).toBe('ACTIVE');
  });
  it('at or above the minimum, the campaign also gets a spend cap equal to the maximum', async () => {
    const r = recorder(u => u.includes('act_1?') ? { currency: 'EUR' } : { id: 'x' });
    const ctx = { credentials: { accessToken: 't', adAccountId: 'act_1', pageId: 'p1' }, fetch: r.fetch, now: () => new Date() };
    await metaAds.publish(ctx, cfg(), { maxSpendCents: 14000, creatives: [], idempotencyKey: 'k-0004' });
    expect(r.calls.find(c => c.url.endsWith('/campaigns'))!.body.spend_cap).toBe('14000');
  });
});

describe('pause, budget change and missing metrics', () => {
  const metaCtx = (r: ReturnType<typeof recorder>) => ({ credentials: { accessToken: 'test-token', adAccountId: 'act_1', pageId: 'p1' }, fetch: r.fetch, now: () => new Date() });
  const ttCtx = (r: ReturnType<typeof recorder>) => ({ credentials: { accessToken: 'test-token', advertiserId: '42' }, fetch: r.fetch, now: () => new Date() });
  it('pause sends PAUSED / DISABLE to the campaign, resume sends ACTIVE / ENABLE', async () => {
    const m = recorder(() => ({ success: true }));
    await metaAds.setStatus(metaCtx(m), { campaign: 'c1' }, 'paused');
    await metaAds.setStatus(metaCtx(m), { campaign: 'c1' }, 'active');
    expect(m.calls.map(c => [c.url.split('/').at(-1), c.body.status, c.body.access_token])).toEqual([['c1', 'PAUSED', 'test-token'], ['c1', 'ACTIVE', 'test-token']]);
    expect(m.calls[0].url.startsWith('https://graph.facebook.com/')).toBe(true);
    const t = recorder(() => ({ code: 0, data: {} }));
    await tiktokAds.setStatus(ttCtx(t), { campaign: 'tc' }, 'paused');
    await tiktokAds.setStatus(ttCtx(t), { campaign: 'tc' }, 'active');
    expect(t.calls.map(c => [c.body.campaign_ids, c.body.operation_status])).toEqual([[['tc'], 'DISABLE'], [['tc'], 'ENABLE']]);
  });
  it('a budget change moves the hard total to the new authorized maximum', async () => {
    const m = recorder(() => ({ success: true }));
    await metaAds.setDailyBudget(metaCtx(m), { campaign: 'c1', adset: 's1' }, 500, 3500);
    expect(m.calls.map(c => [c.url.split('/').at(-1), c.body.lifetime_budget, c.body.spend_cap])).toEqual([['s1', '3500', undefined]]);
    const m2 = recorder(() => ({ success: true }));
    await metaAds.setDailyBudget(metaCtx(m2), { campaign: 'c1', adset: 's1' }, 5000, 35000);
    expect(m2.calls.map(c => [c.url.split('/').at(-1), c.body.lifetime_budget ?? c.body.spend_cap])).toEqual([['s1', '35000'], ['c1', '35000']]);
    const t = recorder(() => ({ code: 0, data: {} }));
    await tiktokAds.setDailyBudget(ttCtx(t), { campaign: 'tc', adgroup: 'g1' }, 2500, 17500);
    expect(t.calls[0].body.budget).toBe(175);
    expect(t.calls[1].body.budget).toEqual([{ adgroup_id: 'g1', budget: 25 }]);
  });
  it('a TikTok error code is a failure, never a silent success', async () => {
    const t = recorder(() => ({ code: 40002, message: 'budget too low', data: {} }));
    await expect(tiktokAds.setStatus(ttCtx(t), { campaign: 'tc' }, 'paused')).rejects.toThrow(/budget too low/);
    expect(t.calls[0].url).toBe('https://business-api.tiktok.com/open_api/v1.3/campaign/status/update/');
  });
  it('no delivery yet: metrics are unavailable, never zero', async () => {
    const m = recorder(() => ({ data: [] }));
    const r = await metaAds.metrics(metaCtx(m), { campaign: 'c1' });
    for (const k of ['spend', 'impressions', 'clicks']) { expect(r[k].value).toBeNull(); expect(r[k].provenance).toBe('unavailable'); }
    const live = recorder(() => ({ data: [{ spend: '12.34', impressions: '1000', clicks: '20', ctr: '2', cpc: '0.62' }] }));
    const r2 = await metaAds.metrics(metaCtx(live), { campaign: 'c1' });
    expect(r2.spend.value).toBe(1234);
    expect(r2.spend.provenance).toBe('provider');
    expect(r2.conversions.value).toBeNull();
    expect(r2.roas.value).toBeNull();
  });
});

describe('publishing never spends past a failure or in the wrong currency', async () => {
  const { PublishError, numericRequestId } = await import('../src/providers/campaigns/index.js');
  const ctxOf = (fetch: ReturnType<typeof recorder>['fetch']) => ({ credentials: { accessToken: 't', adAccountId: 'act_1', pageId: 'p1' }, fetch, now: () => new Date() });
  const opts = { maxSpendCents: 2100, creatives: [{ id: 'c1', videoUrl: null, imageUrl: null }, { id: 'c2', videoUrl: null, imageUrl: null }], idempotencyKey: 'k-0005' };

  it('refuses before creating anything when the ad account bills in another currency', async () => {
    for (const cur of ['USD', 'JPY', undefined]) {
      const r = recorder(u => u.includes('act_1?') ? { currency: cur } : { id: 'x' });
      await expect(metaAds.publish(ctxOf(r.fetch), cfg(), opts)).rejects.toThrow(/Nothing was created/);
      expect(r.calls.filter(c => Object.keys(c.body).length > 0)).toHaveLength(0);
    }
    const t = recorder(u => u.includes('advertiser/info') ? { code: 0, data: { list: [{ currency: 'USD' }] } } : { code: 0, data: {} });
    await expect(tiktokAds.publish({ credentials: { accessToken: 't', advertiserId: '42', locationIds: '{"DE":"1"}' }, fetch: t.fetch, now: () => new Date() }, cfg({ platform: 'tiktok', objective: 'WEB_CONVERSIONS' }), opts)).rejects.toThrow(/bills in USD/);
    expect(t.calls).toHaveLength(1);
  });

  it('a failure while building keeps every created ID and never switches the campaign on', async () => {
    let n = 0;
    const r = recorder(u => u.includes('act_1?') ? { currency: 'EUR' } : u.endsWith('/ads') && n++ === 1 ? { error: 'boom' } : { id: `o${n}-${u.split('/').at(-1)}` });
    const failing = async (url: string, init?: { body?: string }) => { const res = await r.fetch(url, init); return JSON.parse(res.text).error ? { status: 500, text: '{"error":{"message":"boom"}}' } : res; };
    const e = await metaAds.publish(ctxOf(failing), cfg(), opts).catch(x => x);
    expect(e).toBeInstanceOf(PublishError);
    expect(e.maybeLive).toBe(false);
    expect(Object.keys(e.externalIds)).toEqual(['campaign', 'adset', 'ad_1']);
    expect(r.calls.some(c => c.body.status === 'ACTIVE')).toBe(false);
  });

  it('a failed switch is paused again; if that pause also fails the campaign is flagged as possibly live', async () => {
    const mk = (pauseOk: boolean) => async (url: string, init?: { body?: string }) => {
      const body = Object.fromEntries(new URLSearchParams(init?.body ?? ''));
      if (url.includes('act_1?')) return { status: 200, text: '{"currency":"EUR"}' };
      if (url.endsWith('/campaigns')) return { status: 200, text: '{"id":"camp"}' };
      if (url.endsWith('/camp') && body.status === 'ACTIVE') return { status: 500, text: '{"error":{"message":"timeout"}}' };
      if (url.endsWith('/camp') && body.status === 'PAUSED') return pauseOk ? { status: 200, text: '{"success":true}' } : { status: 500, text: '{}' };
      return { status: 200, text: `{"id":"x${Math.random()}"}` };
    };
    const ok = await metaAds.publish(ctxOf(mk(true)), cfg(), opts).catch(x => x);
    expect(ok.maybeLive).toBe(false);
    expect(ok.externalIds.campaign).toBe('camp');
    const bad = await metaAds.publish(ctxOf(mk(false)), cfg(), opts).catch(x => x);
    expect(bad.maybeLive).toBe(true);
    expect(bad.message).toMatch(/Check the campaign in your ad account/);
  });

  it('TikTok request IDs are 18 digits, stable per key, different across keys, even with no digits in the key', () => {
    const a = numericRequestId('abcdefgh-key');
    expect(a).toMatch(/^\d{18}$/);
    expect(numericRequestId('abcdefgh-key')).toBe(a);
    expect(numericRequestId('abcdefgh-kez')).not.toBe(a);
  });
});
