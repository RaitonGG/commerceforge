import { describe, it, expect } from 'vitest';
import { computeEconomics, emptyInputs, type EconomicsInputs } from '../src/core/economics.js';

const planted = (o: Partial<EconomicsInputs> = {}): EconomicsInputs => ({
  ...emptyInputs('USD'), priceCents: 3999, productCostCents: 820, shippingCents: 410, packagingCents: 0,
  paymentFeeBps: 290, paymentFixedCents: 30, platformFeeBps: 0, dutiesBps: 0, refundAllowanceBps: 300, otherCents: 0, assumedCpaCents: null, ...o,
});

describe('unit economics, planted case (price 39.99, cost 8.20, ship 4.10, fee 2.9% + 0.30, refunds 3%)', () => {
  it('is exact to the cent', () => {
    const r = computeEconomics(planted());
    // fee = round(39.99 × 2.9%) + 0.30 = 1.16 + 0.30 = 1.46; refunds = round(39.99 × 3%) = 1.20
    expect(r.variableCostCents).toBe(820 + 410 + 146 + 120);
    expect(r.contributionCents).toBe(2503);
    expect(r.breakEvenCpaCents).toBe(2503);
    expect(r.breakEvenRoas).toBe(1.6);
    expect(r.contributionMarginBps).toBe(6259);
    expect(r.missing).toEqual([]);
  });
  it('after-ads profit uses the assumed CPA', () => {
    expect(computeEconomics(planted({ assumedCpaCents: 1500 })).afterAdsCents).toBe(1003);
  });
  it('a missing input never becomes zero', () => {
    const r = computeEconomics(planted({ shippingCents: null }));
    expect(r.missing).toContain('shippingCents');
    expect(r.contributionCents).toBeNull();
    expect(r.breakEvenRoas).toBeNull();
    expect(r.breakEvenCpaCents).toBeNull();
  });
  it('negative contribution has no break-even ROAS', () => {
    const r = computeEconomics(planted({ priceCents: 1000 }));
    expect(r.contributionCents! < 0).toBe(true);
    expect(r.breakEvenRoas).toBeNull();
    expect(r.breakEvenCpaCents).toBe(0);
  });
});
