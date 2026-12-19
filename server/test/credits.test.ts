import { describe, it, expect } from 'vitest';
import { makeApp, Client } from './helpers.js';
import { monthlyAllowanceMicro, creditForCost, spend, validTopup, MICRO } from '../src/core/credits.js';
import { balance, chargeUsage, requireCredits, addTopup } from '../src/services/credits.js';
import { applySubscription } from '../src/services/billing.js';
import { handleStripeEvent } from '../src/routes/billing.js';
import { generateStructured } from '../src/services/ai.js';
import { z } from 'zod';
import type { FetchImpl } from '../src/context.js';

describe('credit rules', () => {
  it('monthly credit is 10% of the plan price', () => {
    expect(monthlyAllowanceMicro(1000)).toBe(1 * MICRO);       // €10 plan → €1
    expect(monthlyAllowanceMicro(2000)).toBe(2 * MICRO);       // €20 → €2
    expect(monthlyAllowanceMicro(4900)).toBe(4.9 * MICRO);
    expect(monthlyAllowanceMicro(0)).toBe(0);
  });

  it('model cost is 80% of the credit spent: €8 of usage takes €10 of credit', () => {
    expect(creditForCost(8, 1)).toBe(10 * MICRO);
    expect(creditForCost(0, 1)).toBe(0);
    expect(creditForCost(1, 0.9)).toBe(Math.ceil(1.125 * MICRO));
  });

  it('spends monthly first, then top-up, never below zero, and flags the moment it hits zero', () => {
    const a = spend({ monthly: 300, topup: 1000 }, 500);
    expect(a.next).toEqual({ monthly: 0, topup: 800 });
    expect(a.hitZero).toBe(false);
    const b = spend({ monthly: 0, topup: 100 }, 500);
    expect(b.next).toEqual({ monthly: 0, topup: 0 });
    expect(b.fromTopup).toBe(100);
    expect(b.hitZero).toBe(true);
    const c = spend({ monthly: 0, topup: 0 }, 50);
    expect(c.hitZero).toBe(false); // already empty: not a new "ran out" moment
  });

  it('bounds top-ups', () => {
    expect(validTopup(1000)).toBe(true);
    expect(validTopup(499)).toBe(false);
    expect(validTopup(50_001)).toBe(false);
    expect(validTopup(10.5)).toBe(false);
  });
});

async function hostedOrg(now: { d: Date }, fetch?: FetchImpl) {
  const t = await makeApp({ cfg: { mode: 'hosted', managedAi: { geminiKey: 'test-gemini-key', eurPerUsd: 1 }, stripe: { secretKey: 'sk_test_x', webhookSecret: 'whsec_x' } }, fetch });
  t.ctx.now = () => now.d;
  const c = new Client(t.app); await c.signup();
  const orgId = t.ctx.db.get<{ id: string }>('SELECT id FROM orgs LIMIT 1')!.id;
  applySubscription(t.ctx, { orgId, planId: 'starter', status: 'active', subscription: 'sub_1', customer: 'cus_1' }); // €20 plan → €2 a month
  paidInvoice(t, 'in_first', '2026-12-14T00:00:00Z', '2027-01-14T00:00:00Z');
  return { t, c, orgId };
}

/** Stripe's invoice.paid for a subscription charge, in the current API shape. */
function paidInvoice(t: { ctx: any }, id: string, start: string, end: string, extra: Record<string, unknown> = {}) {
  const s = (iso: string) => Math.floor(Date.parse(iso) / 1000);
  return handleStripeEvent(t.ctx, { id: `evt_${id}`, type: 'invoice.paid', data: { object: {
    id, customer: 'cus_1', status: 'paid',
    parent: { type: 'subscription_details', subscription_details: { subscription: 'sub_1', metadata: {} } },
    lines: { data: [{ period: { start: s(start), end: s(end) } }] }, ...extra,
  } } });
}

describe('credit balances (hosted)', () => {
  it('resets the monthly credit on each paid renewal (the billing date), not on the 1st, without rollover', async () => {
    const now = { d: new Date('2026-12-15T00:00:00Z') };
    const { t, orgId } = await hostedOrg(now);
    expect(balance(t.ctx, orgId)).toMatchObject({ monthlyMicro: 2 * MICRO, resetsAt: '2027-01-14T00:00:00.000Z' });
    addTopup(t.ctx, orgId, 1000, 'cs_1');
    chargeUsage(t.ctx, orgId, 0.8, 'store'); // €1 of credit
    expect(balance(t.ctx, orgId)).toMatchObject({ monthlyMicro: 1 * MICRO, topupMicro: 10 * MICRO });
    now.d = new Date('2027-01-02T00:00:00Z'); // a new calendar month changes nothing
    expect(balance(t.ctx, orgId).monthlyMicro).toBe(1 * MICRO);
    paidInvoice(t, 'in_jan', '2027-01-14T00:00:00Z', '2027-02-14T00:00:00Z');
    paidInvoice(t, 'in_jan', '2027-01-14T00:00:00Z', '2027-02-14T00:00:00Z'); // Stripe retry of the same invoice
    expect(balance(t.ctx, orgId)).toMatchObject({ monthlyMicro: 2 * MICRO, topupMicro: 10 * MICRO, resetsAt: '2027-02-14T00:00:00.000Z' }); // reset to 2, not 3
    await t.close();
  });

  it('a cancelled subscription loses its monthly credit but keeps bought credit', async () => {
    const now = { d: new Date('2026-12-15T00:00:00Z') };
    const { t, orgId } = await hostedOrg(now);
    addTopup(t.ctx, orgId, 500, 'cs_k');
    handleStripeEvent(t.ctx, { id: 'evt_del', type: 'customer.subscription.deleted', data: { object: { id: 'sub_1', metadata: { org_id: orgId } } } });
    expect(balance(t.ctx, orgId)).toMatchObject({ monthlyMicro: 0, topupMicro: 5 * MICRO, resetsAt: null });
    await t.close();
  });

  it('an invoice for an unknown subscription is retried, not applied', async () => {
    const now = { d: new Date('2026-12-15T00:00:00Z') };
    const { t } = await hostedOrg(now);
    expect(() => handleStripeEvent(t.ctx, { id: 'evt_x', type: 'invoice.paid', data: { object: { id: 'in_x', customer: 'cus_other', parent: { subscription_details: { subscription: 'sub_other', metadata: {} } } } } })).not.toThrow();
    await t.close();
  });

  it('raises the prompt each time credit reaches zero, and refuses calls at zero', async () => {
    const now = { d: new Date('2026-12-15T00:00:00Z') };
    const { t, orgId } = await hostedOrg(now);
    chargeUsage(t.ctx, orgId, 5, 'store'); // more than the €2 left
    expect(balance(t.ctx, orgId)).toMatchObject({ totalMicro: 0, zeroAlert: true });
    expect(() => requireCredits(t.ctx, orgId)).toThrow(/out of AI credits/);
    const c = new Client(t.app); // dismissing clears it until the next time
    t.ctx.db.run('UPDATE credit_balances SET zero_alert = 0 WHERE org_id = ?', orgId);
    addTopup(t.ctx, orgId, 500, 'cs_2');
    expect(() => requireCredits(t.ctx, orgId)).not.toThrow();
    chargeUsage(t.ctx, orgId, 4, 'store');
    expect(balance(t.ctx, orgId).zeroAlert).toBe(true); // second time it runs out
    void c;
    await t.close();
  });

  it('credits a paid Stripe top-up once, in euros only', async () => {
    const now = { d: new Date('2026-12-15T00:00:00Z') };
    const { t, orgId } = await hostedOrg(now);
    const ev = (id: string, o: Record<string, unknown>) => ({ id, type: 'checkout.session.completed', data: { object: { id: 'cs_paid', client_reference_id: orgId, metadata: { org_id: orgId, type: 'credit_topup', amount_cents: '2500' }, amount_total: 2500, currency: 'eur', payment_status: 'paid', ...o } } });
    handleStripeEvent(t.ctx, ev('evt_1', {}));
    handleStripeEvent(t.ctx, ev('evt_2', {})); // a second event for the same session
    expect(balance(t.ctx, orgId).topupMicro).toBe(25 * MICRO);
    handleStripeEvent(t.ctx, ev('evt_3', { id: 'cs_unpaid', payment_status: 'unpaid' }));
    handleStripeEvent(t.ctx, ev('evt_4', { id: 'cs_usd', currency: 'usd' }));
    expect(balance(t.ctx, orgId).topupMicro).toBe(25 * MICRO);
    await t.close();
  });

  it('runs the built-in model under its CommerceForge name and charges credits', async () => {
    const now = { d: new Date('2026-12-15T00:00:00Z') };
    const seen: string[] = [];
    const fetch: FetchImpl = async (url) => {
      seen.push(url);
      return { status: 200, headers: {}, text: JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }], usageMetadata: { promptTokenCount: 1_000_000, candidatesTokenCount: 0 } }) } as any;
    };
    const { t, c, orgId } = await hostedOrg(now, fetch);
    await c.put('/api/settings/ai', { defaultProvider: 'commerceforge', defaultModel: 'commerceforge-dropshipper', sendProjectData: true });
    const r = await generateStructured(t.ctx, { orgId, projectId: null, feature: 'store', schema: z.object({ ok: z.boolean() }), schemaName: 'x', prompt: 'p' });
    expect(r.model).toBe('commerceforge-dropshipper');
    expect(seen[0]).toContain('gemini-3.8-flash');
    // 1M input tokens at $1.50, at 80% → €1.875 of credit.
    expect(balance(t.ctx, orgId).monthlyMicro).toBe(2 * MICRO - 1_875_000);
    const list = (await c.get('/api/integrations')).data.connections.find((x: any) => x.info.id === 'commerceforge');
    expect(JSON.stringify(list)).not.toMatch(/gemini|google|test-gemini-key/i);
    await t.close();
  });

  it('charges the thinking Google billed even when the answer was cut off', async () => {
    const now = { d: new Date('2026-12-15T00:00:00Z') };
    const fetch: FetchImpl = async () => ({ status: 200, headers: {}, text: JSON.stringify({ candidates: [{ content: { parts: [{ text: '' }] }, finishReason: 'MAX_TOKENS' }], usageMetadata: { promptTokenCount: 0, thoughtsTokenCount: 100_000 } }) } as any);
    const { t, c, orgId } = await hostedOrg(now, fetch);
    await c.put('/api/settings/ai', { defaultProvider: 'commerceforge', defaultModel: 'commerceforge-retailer', sendProjectData: true });
    await expect(generateStructured(t.ctx, { orgId, projectId: null, feature: 'store', schema: z.object({ ok: z.boolean() }), schemaName: 'x', prompt: 'p' })).rejects.toThrow(/ran out of room/);
    // 100k thinking tokens at $15 per million = $1.50, at 80% → €1.875 of credit.
    expect(balance(t.ctx, orgId).monthlyMicro).toBe(2 * MICRO - 1_875_000);
    await t.close();
  });

  it('self-hosted servers never meter credits or offer the built-in AI', async () => {
    const t = await makeApp({ cfg: { managedAi: { geminiKey: 'k', eurPerUsd: 1 } } });
    const c = new Client(t.app); await c.signup();
    const orgId = t.ctx.db.get<{ id: string }>('SELECT id FROM orgs LIMIT 1')!.id;
    expect(balance(t.ctx, orgId).enforced).toBe(false);
    expect(() => requireCredits(t.ctx, orgId)).not.toThrow();
    expect(chargeUsage(t.ctx, orgId, 10, 'x')).toBe(0);
    // Built-in AI is hosted-only: a self-hosted server with the key set neither lists nor uses it.
    expect(balance(t.ctx, orgId).available).toBe(false);
    const conns = (await c.get('/api/integrations')).data.connections;
    expect(conns.some((x: any) => x.info.id === 'commerceforge')).toBe(false);
    await t.close();
  });
});
