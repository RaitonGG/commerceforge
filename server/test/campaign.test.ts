import { describe, it, expect } from 'vitest';
import {
  createCampaign, edit, markReady, authorize, beginPublish, publishSucceeded, publishFailed, pause, resume,
  changeLiveBudget, maxSpendCents, invariantViolations, CampaignError, type CampaignConfig, type CampaignState,
} from '../src/core/campaign.js';

const cfg = (o: Partial<CampaignConfig> = {}): CampaignConfig => ({
  name: 'Test', platform: 'meta', objective: 'OUTCOME_SALES', destinationUrl: 'https://shop.example/products/x', creativeIds: ['c1'],
  primaryText: 'Primary', headline: 'Headline', cta: 'SHOP_NOW', countries: ['DE'], ageMin: 18, ageMax: 65, placements: 'automatic',
  dailyBudgetCents: 2000, currency: 'USD', startDate: '2027-01-01', endDate: '2027-01-07', ...o,
});
const who = { approvedBy: 'u1', approvedAt: '2026-12-19T00:00:00Z' };
const authorized = (o: Partial<CampaignConfig> = {}) => {
  const s = markReady(createCampaign(cfg(o), false));
  return authorize(s, { maxSpendCents: maxSpendCents(s.config)!, ...who });
};
const code = (fn: () => unknown) => { try { fn(); return null; } catch (e) { return (e as CampaignError).code; } };

describe('spend authorization gate', () => {
  it('maximum spend is daily budget × days', () => {
    expect(maxSpendCents(cfg())).toBe(2000 * 7);
  });

  it('a budget raised after authorization is refused at publish time', () => {
    const a = authorized();
    // edit drops the authorization; publishing is then refused
    const raised = edit(a, { dailyBudgetCents: 5000 });
    expect(raised.authorization).toBeNull();
    expect(raised.status).toBe('draft');
    expect(code(() => beginPublish(raised, 'key-00000001'))).toBe('state');
    // even a forged state that keeps the old authorization is refused
    const forged: CampaignState = { ...raised, status: 'authorized', authorization: a.authorization };
    expect(code(() => beginPublish(forged, 'key-00000002'))).toBe('unauthorized');
  });

  it('authorization must confirm the exact computed maximum', () => {
    const s = markReady(createCampaign(cfg(), false));
    expect(code(() => authorize(s, { maxSpendCents: 13999, ...who }))).toBe('mismatch');
    expect(code(() => authorize(s, { maxSpendCents: 100000, ...who }))).toBe('mismatch');
  });

  it('double publish with the same key creates one publication', () => {
    const a = authorized();
    const p1 = beginPublish(a, 'key-same-0001');
    const p2 = beginPublish(p1, 'key-same-0001');
    expect(p2).toBe(p1);
    expect(p2.publications).toHaveLength(1);
    // a different key while one is pending is refused
    expect(code(() => beginPublish(p1, 'key-other-002'))).toBe('state');
    const live = publishSucceeded(p1, 'key-same-0001');
    expect(code(() => beginPublish(live, 'key-other-003'))).toBe('state');
    expect(beginPublish(live, 'key-same-0001')).toBe(live);
  });

  it('a failed publish can be retried once with a new key, never two live', () => {
    const a = authorized();
    const failed = publishFailed(beginPublish(a, 'key-fail-0001'), 'key-fail-0001', 'boom');
    const retry = beginPublish(failed, 'key-retry-001');
    expect(retry.publications.filter(p => p.status !== 'failed')).toHaveLength(1);
  });

  it('sample campaigns can never be authorized or published', () => {
    const s = markReady(createCampaign(cfg(), true));
    expect(code(() => authorize(s, { maxSpendCents: 14000, ...who }))).toBe('sample');
    const forged: CampaignState = { ...authorized(), isSample: true };
    expect(code(() => beginPublish(forged, 'key-sample-01'))).toBe('sample');
  });

  it('live budget: lowering applies, raising needs the exact new maximum', () => {
    const live = publishSucceeded(beginPublish(authorized(), 'key-live-0001'), 'key-live-0001');
    const lower = changeLiveBudget(live, 1500);
    expect(lower.config.dailyBudgetCents).toBe(1500);
    expect(code(() => changeLiveBudget(live, 3000))).toBe('needs_authorization');
    expect(code(() => changeLiveBudget(live, 3000, { maxSpendCents: 14000, ...who }))).toBe('mismatch');
    const raised = changeLiveBudget(live, 3000, { maxSpendCents: 21000, ...who });
    expect(raised.authorization!.maxSpendCents).toBe(21000);
    expect(invariantViolations(raised)).toEqual([]);
  });

  it('pause and resume keep the gate', () => {
    const live = publishSucceeded(beginPublish(authorized(), 'key-pause-001'), 'key-pause-001');
    const paused = pause(live);
    expect(resume(paused).status).toBe('published');
    expect(code(() => edit(paused, { headline: 'x' }))).toBe('live');
  });

  it('random walks never reach a state that breaks the invariants', () => {
    let seed = 7;
    const rnd = () => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed / 2 ** 31; };
    for (let run = 0; run < 300; run++) {
      let s: CampaignState = createCampaign(cfg(), rnd() < 0.1);
      for (let step = 0; step < 25; step++) {
        const k = Math.floor(rnd() * 9);
        const key = `key-${Math.floor(rnd() * 4)}-xxxx`;
        try {
          s = k === 0 ? edit(s, { dailyBudgetCents: 1000 + Math.floor(rnd() * 5) * 500 })
            : k === 1 ? markReady(s)
            : k === 2 ? authorize(s, { maxSpendCents: rnd() < 0.7 ? maxSpendCents(s.config)! : 999, ...who })
            : k === 3 ? beginPublish(s, key)
            : k === 4 ? publishSucceeded(s, s.publications.at(-1)?.key ?? key)
            : k === 5 ? publishFailed(s, s.publications.at(-1)?.key ?? key, 'x')
            : k === 6 ? pause(s)
            : k === 7 ? resume(s)
            : changeLiveBudget(s, 1000 + Math.floor(rnd() * 6) * 500, rnd() < 0.5 ? undefined : { maxSpendCents: (1000 + Math.floor(rnd() * 6) * 500) * 7, ...who });
        } catch (e) { if (!(e instanceof CampaignError)) throw e; }
        expect(invariantViolations(s)).toEqual([]);
      }
    }
  });
});

describe('edit', () => {
  it('an undefined key in a patch never erases a field', () => {
    const s = createCampaign(cfg(), false);
    const e = edit(s, { countries: undefined, headline: 'New' });
    expect(e.config.countries).toEqual(['DE']);
    expect(e.config.headline).toBe('New');
  });
});

describe('TikTok age bands', async () => {
  const { tiktokAgeGroups } = await import('../src/providers/campaigns/index.js');
  it('keeps only bands that overlap the chosen ages', () => {
    expect(tiktokAgeGroups(18, 65)).toEqual(['AGE_18_24', 'AGE_25_34', 'AGE_35_44', 'AGE_45_54', 'AGE_55_100']);
    expect(tiktokAgeGroups(25, 34)).toEqual(['AGE_25_34']);
    expect(tiktokAgeGroups(30, 50)).toEqual(['AGE_25_34', 'AGE_35_44', 'AGE_45_54']);
  });
});
