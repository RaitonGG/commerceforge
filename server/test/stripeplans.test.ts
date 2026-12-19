import { describe, it, expect } from 'vitest';
import { makeApp, Client } from './helpers.js';
import type { FetchImpl } from '../src/context.js';

/** A fake Stripe that keeps the prices it was asked to create, findable by lookup key. */
function fakeStripe() {
  const prices: { id: string; transfer: string | null; lookup_key: string; unit_amount: number; currency: string; product: string }[] = [];
  const calls: string[] = [];
  let n = 0;
  const fetch: FetchImpl = async (url, init) => {
    const u = new URL(url);
    const body = new URLSearchParams(init?.body ?? '');
    calls.push(`${init?.method ?? 'GET'} ${u.pathname}`);
    if (u.pathname === '/v1/prices' && (init?.method ?? 'GET') === 'GET') {
      const keys = u.searchParams.getAll('lookup_keys[]');
      return { status: 200, text: JSON.stringify({ data: prices.filter(p => keys.includes(p.lookup_key)) }) };
    }
    if (u.pathname === '/v1/products') return { status: 200, text: JSON.stringify({ id: `prod_${++n}` }) };
    if (u.pathname === '/v1/prices') {
      const p = { id: `price_${++n}`, transfer: body.get('transfer_lookup_key'), lookup_key: body.get('lookup_key')!, unit_amount: Number(body.get('unit_amount')), currency: body.get('currency')!, product: body.get('product')! };
      prices.push(p);
      return { status: 200, text: JSON.stringify(p) };
    }
    if (u.pathname === '/v1/checkout/sessions') return { status: 200, text: JSON.stringify({ id: 'cs_1', url: `https://checkout.stripe.test/${body.get('line_items[0][price]')}` }) };
    return { status: 404, text: '{}' };
  };
  return { fetch, prices, calls };
}

describe('Stripe plans set themselves up', () => {
  it('creates the plan price on the first checkout and reuses it after', async () => {
    const s = fakeStripe();
    const t = await makeApp({ cfg: { mode: 'hosted', stripe: { secretKey: 'sk_test_x', webhookSecret: 'whsec_x' } }, fetch: s.fetch });
    const c = new Client(t.app); await c.signup();

    const a = await c.post('/api/billing/checkout', { planId: 'starter' });
    expect(a.statusCode).toBe(200);
    expect(s.prices).toHaveLength(1);
    expect(s.prices[0]).toMatchObject({ lookup_key: 'commerceforge_starter_eur_2000_month', unit_amount: 2000, currency: 'eur', transfer: 'true' }); // an archived price never blocks the key
    expect(a.data.url).toBe(`https://checkout.stripe.test/${s.prices[0].id}`);

    const b = await c.post('/api/billing/checkout', { planId: 'starter' });
    expect(b.statusCode).toBe(200);
    expect(s.prices).toHaveLength(1); // found again by lookup key, not made twice
    expect(b.data.url).toBe(a.data.url);
    expect(s.calls.filter(x => x === 'POST /v1/products')).toHaveLength(1);
  });

  it('a price set by hand in the plan config is used as is', async () => {
    const s = fakeStripe();
    const t = await makeApp({ cfg: { mode: 'hosted', stripe: { secretKey: 'sk_test_x', webhookSecret: 'whsec_x' } }, fetch: s.fetch });
    t.ctx.cfg.plans = t.ctx.cfg.plans.map(p => p.id === 'growth' ? { ...p, stripePriceId: 'price_manual' } : p);
    const c = new Client(t.app); await c.signup();
    const r = await c.post('/api/billing/checkout', { planId: 'growth' });
    expect(r.data.url).toBe('https://checkout.stripe.test/price_manual');
    expect(s.prices).toHaveLength(0);
  });

  it('refuses an unknown plan', async () => {
    const s = fakeStripe();
    const t = await makeApp({ cfg: { mode: 'hosted', stripe: { secretKey: 'sk_test_x', webhookSecret: 'whsec_x' } }, fetch: s.fetch });
    const c = new Client(t.app); await c.signup();
    expect((await c.post('/api/billing/checkout', { planId: 'nope' })).statusCode).toBe(404);
  });
});
