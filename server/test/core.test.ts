import { describe, it, expect } from 'vitest';
import { randomBytes } from 'node:crypto';
import { groupAds } from '../src/core/grouping.js';
import { rankOffers, type SupplierOffer, type MatchResult } from '../src/core/suppliers.js';
import { score, DEFAULT_WEIGHTS } from '../src/core/opportunity.js';
import { canActivateProject, canAddMember, canRenderMedia } from '../src/core/entitlements.js';
import { encryptJson, decryptJson, redact } from '../src/security.js';
import { verifyStripeSignature, signStripePayload } from '../src/providers/billing/stripe.js';
import { loadConfig, SELF_HOSTED_PLAN } from '../src/config.js';
import { makeApp, Client } from './helpers.js';

const ad = (id: string, advertiser: string, landingUrl: string, headline: string) => ({ id, advertiser, landingUrl, headline, body: null, platform: 'meta' });

describe('product grouping', () => {
  const ads = [
    ad('a1', 'Shop A', 'https://a.example/products/neck-fan?utm=1', 'Bladeless neck fan'),
    ad('a2', 'Shop B', 'https://b.example/products/neck-fan', 'Neck fan, bladeless and quiet'),
    ad('a3', 'Shop C', 'https://c.example/products/sunset-lamp', 'Sunset lamp for your room'),
  ];
  it('is deterministic: the same ads in another order give the same groups', () => {
    const key = (g: ReturnType<typeof groupAds>) => g.map(x => [...x.adIds].sort().join(',')).sort();
    expect(key(groupAds(ads))).toEqual(key(groupAds([...ads].reverse())));
  });
  it('a manual move survives regrouping', () => {
    const base = groupAds(ads);
    const lamp = base.find(g => g.adIds.includes('a3'))!;
    const moved = groupAds(ads, new Map([['a1', lamp.key]]));
    expect(moved.find(g => g.adIds.includes('a1'))!.adIds).toContain('a3');
  });
});

describe('supplier ranking ignores affiliate status', () => {
  const offer = (id: string, price: number): SupplierOffer => ({ provider: 'x', externalId: id, title: id, url: `https://x.example/${id}`, imageUrl: null, priceCents: price, currency: 'USD', shippingCents: 100, shipsTo: ['US'], deliveryDays: { min: 5, max: 9 }, rating: 4.5, reviews: 100, orders: null, supplierName: id, supplierRating: null, moq: null, variants: null, inventory: null, returns: null, updatedAt: '2026-12-19T00:00:00Z' });
  const m: MatchResult = { confidence: 0.8, kind: 'likely', evidence: [], conflicts: [] };
  it('marking an offer as affiliate does not change the order', () => {
    const items = [{ offer: offer('cheap', 500), match: m, affiliate: false }, { offer: offer('dear', 900), match: m, affiliate: false }];
    const before = rankOffers(items).map(x => x.offer.externalId);
    const after = rankOffers(items.map(x => ({ ...x, affiliate: x.offer.externalId === 'dear' }))).map(x => x.offer.externalId);
    expect(after).toEqual(before);
  });
});

describe('opportunity score', () => {
  it('explains itself, skips missing signals and never claims a probability', () => {
    const s = score({ distinctAdvertisers: 3, creatives: 6, longestRunDays: 40, activeShare: 0.5, countries: 2, engagementPerAd: null, marginBps: null }, DEFAULT_WEIGHTS);
    expect(s.parts.length).toBeGreaterThan(0);
    expect(s.skipped.length).toBeGreaterThan(0);
    expect(s.disclaimer).toMatch(/Not a prediction of sales or profit/);
  });
});

describe('plans', () => {
  it('hosted plans: 20/49/99, Starter 5 products, Growth and Scale unlimited; no AI or render caps; seats enforced', () => {
    const cfg = loadConfig({ secretKey: randomBytes(32) });
    const byId = Object.fromEntries(cfg.plans.map(p => [p.id, p]));
    expect([byId.starter.priceCents, byId.growth.priceCents, byId.scale.priceCents]).toEqual([2000, 4900, 9900]);
    expect([byId.starter.activeProjects, byId.growth.activeProjects, byId.scale.activeProjects]).toEqual([5, null, null]);
    for (const p of cfg.plans) { expect(p.monthlyAiCredits).toBeNull(); expect(p.monthlyMediaRenders).toBeNull(); }
    const u = (n: number) => ({ activeProjects: n, aiCreditsThisMonth: 0, mediaRendersThisMonth: 9999 });
    expect(canActivateProject(byId.starter, u(4), true).ok).toBe(true);
    expect(canActivateProject(byId.starter, u(5), true).ok).toBe(false);
    expect(canActivateProject(byId.growth, u(500), true).ok).toBe(true);
    expect(canRenderMedia(byId.starter, u(0)).ok).toBe(true);
    expect([canAddMember(byId.starter, 1).ok, canAddMember(byId.starter, 2).ok, canAddMember(byId.growth, 5).ok, canAddMember(byId.scale, 500).ok]).toEqual([true, false, false, true]);
    expect(canAddMember(SELF_HOSTED_PLAN, 10_000).ok).toBe(true);
  });
});

describe('secrets', () => {
  it('credentials round-trip through AES-GCM and a tampered blob is refused', () => {
    const key = randomBytes(32);
    const blob = encryptJson(key, { token: 'test-token-not-real' });
    expect(blob).not.toContain('test-token');
    expect(decryptJson<{ token: string }>(key, blob).token).toBe('test-token-not-real');
    const bad = blob.slice(0, -4) + (blob.endsWith('AAAA') ? 'BBBB' : 'AAAA');
    expect(() => decryptJson(key, bad)).toThrow();
  });
  it('log redaction hides secret-looking fields', () => {
    expect(JSON.stringify(redact({ accessToken: 'abc123secret', password: 'pw', name: 'ok' }))).not.toMatch(/abc123secret|"pw"/);
  });
  it('Stripe webhook signatures are checked, with a time tolerance', () => {
    const body = '{"id":"evt_1"}', secret = 'whsec_test_not_real', t = 1_800_000_000;
    const header = signStripePayload(body, secret, t);
    expect(verifyStripeSignature(body, header, secret, t)).toBe(true);
    expect(verifyStripeSignature(body + ' ', header, secret, t)).toBe(false);
    expect(verifyStripeSignature(body, header, secret, t + 3600)).toBe(false);
  });
});

describe('persistence', () => {
  it('a project survives a server restart on the same database', async () => {
    const first = await makeApp();
    const c = new Client(first.app);
    await c.signup();
    const p = (await c.post('/api/projects', { name: 'Kept', market: 'US', currency: 'USD' })).data;
    const dbPath = first.ctx.cfg.dbPath, dataDir = first.ctx.cfg.dataDir, key = first.ctx.cfg.secretKey;
    await first.app.close();
    const second = await makeApp({ dbPath, dataDir, cfg: { secretKey: key } });
    expect(second.ctx.db.get<{ name: string }>('SELECT name FROM projects WHERE id = ?', p.id)?.name).toBe('Kept');
  });
});

describe('group name', () => {
  it('uses the most common landing slug, whatever the ad order', async () => {
    const { groupName } = await import('../src/core/grouping.js');
    const ads = ['neck-fan-bladeless', 'bladeless-neck-fan', 'bladeless-neck-fan?x=1', 'bladeless-neck-fan-pro']
      .map((p, i) => ({ id: `a${i}`, landingUrl: `https://s${i}.example/products/${p}`, headline: 'x' })) as any;
    expect(groupName(ads)).toBe('Bladeless Neck Fan');
    expect(groupName([...ads].reverse())).toBe('Bladeless Neck Fan');
  });
});
