import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { computeTrend, competitionLevel, trendRank, TREND_WEEKS, type TrendAd } from '../src/core/trends.js';
import { makeApp, Client } from './helpers.js';

const NOW = new Date('2026-12-19T12:00:00Z');
const ago = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();
const ad = (startDaysAgo: number | null, o: Partial<TrendAd> = {}): TrendAd => ({ platformStart: startDaysAgo === null ? null : ago(startDaysAgo), firstObserved: ago(1), active: true, advertiser: 'A', ...o });

describe('computeTrend', () => {
  it('counts each dated ad once in the right week, and recent/prior by 14-day windows', () => {
    const t = computeTrend([ad(2), ad(5), ad(10), ad(20), ad(40), ad(200)], NOW);
    expect(t.weekly).toHaveLength(TREND_WEEKS);
    // 200 days ago is outside the 12-week window; the other five are inside
    expect(t.weekly!.reduce((s, n) => s + n, 0)).toBe(5);
    expect(t.weekly![TREND_WEEKS - 1]).toBe(2); // 2 and 5 days ago
    expect(t.recent).toBe(3);
    expect(t.prior).toBe(1);
    expect(t.datedAds).toBe(6);
    expect(t.basis).toBe('platform');
  });

  it('tags rising, new, steady and cooling from the dates', () => {
    expect(computeTrend([ad(60), ad(3), ad(8)], NOW).momentum).toBe('rising');
    expect(computeTrend([ad(3), ad(9)], NOW).momentum).toBe('new');
    expect(computeTrend([ad(60), ad(5), ad(20)], NOW).momentum).toBe('steady');
    expect(computeTrend([ad(60), ad(45)], NOW).momentum).toBe('cooling');
    expect(computeTrend([ad(60, { active: false }), ad(20, { active: false })], NOW).momentum).toBe('cooling');
  });

  it('a product with no dates gets no chart, no tag and ranks last', () => {
    const t = computeTrend([{ platformStart: null, firstObserved: 'not a date', active: null, advertiser: 'A' }], NOW);
    expect(t.weekly).toBeNull();
    expect(t.momentum).toBeNull();
    expect(t.reason).toBeNull();
    expect(t.activeAds).toBeNull();
    expect(trendRank(t)).toBe(-1);
  });

  it('never treats the day we saved an ad as its launch date', () => {
    const t = computeTrend([ad(null, { firstObserved: ago(1) }), ad(null, { firstObserved: ago(2) })], NOW);
    expect(t.weekly).toBeNull();
    expect(t.momentum).toBeNull();
    const mixed = computeTrend([ad(null, { firstObserved: ago(4) }), ad(30)], NOW);
    expect(mixed.basis).toBe('mixed');
    expect(mixed.recent).toBe(0);
    expect(mixed.datedAds).toBe(1);
  });

  it('ignores start dates in the future', () => {
    const t = computeTrend([ad(-3), ad(40)], NOW);
    expect(t.datedAds).toBe(1);
    expect(t.recent).toBe(0);
  });

  it('competition comes from distinct advertisers', () => {
    expect(competitionLevel(0)).toBeNull();
    expect(competitionLevel(2)).toBe('low');
    expect(competitionLevel(3)).toBe('medium');
    expect(competitionLevel(6)).toBe('high');
    const t = computeTrend([ad(3, { advertiser: 'X' }), ad(4, { advertiser: 'x ' }), ad(5, { advertiser: 'Y' })], NOW);
    expect(t.advertisers).toBe(2);
    expect(t.competition).toBe('low');
  });

  it('ranks rising above steady above cooling', () => {
    const rising = computeTrend([ad(60), ad(3), ad(8)], NOW);
    const steady = computeTrend([ad(60), ad(5), ad(20)], NOW);
    const cooling = computeTrend([ad(60), ad(45)], NOW);
    expect(trendRank(rising)).toBeGreaterThan(trendRank(steady));
    expect(trendRank(steady)).toBeGreaterThan(trendRank(cooling));
  });
});

describe('trend and stores routes on the sample data', () => {
  let t: Awaited<ReturnType<typeof makeApp>>;
  let owner: Client;
  beforeAll(async () => { t = await makeApp(); owner = new Client(t.app); await owner.signup(); await owner.post('/api/onboarding/sample'); });
  afterAll(async () => { await t.close(); });

  it('every group carries a trend whose chart matches its own ads', async () => {
    const groups = (await owner.get('/api/discover/groups')).data.groups;
    expect(groups.length).toBeGreaterThan(0);
    for (const g of groups) {
      expect(g.trend).toBeDefined();
      expect(g.trend.datedAds).toBeLessThanOrEqual(g.adIds.length);
      if (g.trend.weekly) expect(g.trend.weekly.reduce((s: number, n: number) => s + n, 0)).toBeLessThanOrEqual(g.trend.datedAds);
    }
    expect(new Set(groups.map((g: any) => g.trend.momentum)).size).toBeGreaterThan(1);
  });

  it('stores list advertisers with their products, counted from saved ads only', async () => {
    const r = await owner.get('/api/discover/stores');
    expect(r.statusCode).toBe(200);
    const stores = r.data.stores;
    const ads = (await owner.get('/api/discover/ads?limit=500')).data;
    const all = ads.ads ?? ads.items ?? ads;
    expect(stores.reduce((s: number, x: any) => s + x.ads, 0)).toBe(all.filter((a: any) => a.advertiser).length);
    const breezely = stores.find((s: any) => s.name === 'Breezely');
    expect(breezely.products.length).toBeGreaterThan(0);
    expect(breezely.isSample).toBe(true);
  });

  it('stores need a signed-in user', async () => {
    expect((await new Client(t.app).get('/api/discover/stores')).statusCode).toBe(401);
  });
});
