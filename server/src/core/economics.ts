/**
 * Unit economics. Pure functions over integer cents and basis points so the
 * numbers are exact. A missing input is `null` and makes every output that
 * depends on it `null` ("Needs input") — never a silent zero.
 */

export interface EconomicsInputs {
  currency: string;
  priceCents: number | null;           // proposed retail price
  productCostCents: number | null;     // supplier unit cost
  shippingCents: number | null;        // supplier shipping per unit
  packagingCents: number | null;       // 0 only if known to be zero
  paymentFeeBps: number | null;        // e.g. 290 = 2.9 %
  paymentFixedCents: number | null;    // e.g. 30
  platformFeeBps: number | null;       // store platform transaction fee
  dutiesBps: number | null;            // duties/taxes as % of price, if applicable
  refundAllowanceBps: number | null;   // expected refunds as % of price
  otherCents: number | null;           // any other per-unit cost
  assumedCpaCents: number | null;      // assumed advertising cost per acquisition (an estimate)
  /** Which inputs are confirmed vs. estimated, for display. */
  confirmed?: Partial<Record<keyof Omit<EconomicsInputs, 'currency' | 'confirmed'>, boolean>>;
}

export const REQUIRED: (keyof EconomicsInputs)[] = [
  'priceCents', 'productCostCents', 'shippingCents', 'packagingCents',
  'paymentFeeBps', 'paymentFixedCents', 'platformFeeBps', 'dutiesBps', 'refundAllowanceBps', 'otherCents',
];

export interface EconomicsResult {
  missing: (keyof EconomicsInputs)[];
  revenueCents: number | null;
  variableCostCents: number | null;   // all per-unit costs before advertising
  contributionCents: number | null;   // before advertising
  contributionMarginBps: number | null;
  breakEvenCpaCents: number | null;   // = contribution: the most you can pay per sale and break even
  breakEvenRoas: number | null;       // price / contribution (rounded to 2 dp); null when contribution <= 0
  afterAdsCents: number | null;       // contribution - assumed CPA
  afterAdsMarginBps: number | null;
  costBreakdown: { key: string; label: string; cents: number | null }[];
}

/** Round half away from zero to integer cents. */
export function roundCents(x: number): number {
  return x < 0 ? -Math.round(-x) : Math.round(x);
}

/** Percentage of a cent amount, from basis points, rounded to cents. */
export function pct(cents: number, bps: number): number {
  return roundCents((cents * bps) / 10000);
}

const nn = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v);

export function validateInputs(i: EconomicsInputs): string[] {
  const errors: string[] = [];
  for (const k of [...REQUIRED, 'assumedCpaCents'] as (keyof EconomicsInputs)[]) {
    const v = i[k];
    if (v === null || v === undefined) continue;
    if (typeof v !== 'number' || !Number.isInteger(v)) errors.push(`${k} must be a whole number`);
    else if (v < 0) errors.push(`${k} cannot be negative`);
    else if (v > 100_000_000_00) errors.push(`${k} is out of range`);
  }
  for (const k of ['paymentFeeBps', 'platformFeeBps', 'dutiesBps', 'refundAllowanceBps'] as const) {
    const v = i[k];
    if (nn(v) && v > 10000) errors.push(`${k} cannot exceed 100%`);
  }
  if (nn(i.priceCents) && i.priceCents === 0) errors.push('priceCents must be above zero');
  return errors;
}

export function computeEconomics(i: EconomicsInputs): EconomicsResult {
  const missing = REQUIRED.filter(k => !nn(i[k] as number | null));
  const price = i.priceCents;
  const parts = {
    productCostCents: i.productCostCents,
    shippingCents: i.shippingCents,
    packagingCents: i.packagingCents,
    paymentFee: nn(price) && nn(i.paymentFeeBps) && nn(i.paymentFixedCents) ? pct(price, i.paymentFeeBps) + i.paymentFixedCents : null,
    platformFee: nn(price) && nn(i.platformFeeBps) ? pct(price, i.platformFeeBps) : null,
    duties: nn(price) && nn(i.dutiesBps) ? pct(price, i.dutiesBps) : null,
    refunds: nn(price) && nn(i.refundAllowanceBps) ? pct(price, i.refundAllowanceBps) : null,
    otherCents: i.otherCents,
  };
  const costBreakdown = [
    { key: 'productCostCents', label: 'Product cost', cents: parts.productCostCents },
    { key: 'shippingCents', label: 'Shipping', cents: parts.shippingCents },
    { key: 'packagingCents', label: 'Packaging', cents: parts.packagingCents },
    { key: 'paymentFee', label: 'Payment processing', cents: parts.paymentFee },
    { key: 'platformFee', label: 'Platform fee', cents: parts.platformFee },
    { key: 'duties', label: 'Duties & taxes', cents: parts.duties },
    { key: 'refunds', label: 'Refund allowance', cents: parts.refunds },
    { key: 'otherCents', label: 'Other', cents: parts.otherCents },
  ];
  const complete = missing.length === 0 && costBreakdown.every(c => nn(c.cents)) && nn(price);
  if (!complete) {
    return {
      missing, revenueCents: nn(price) ? price : null, variableCostCents: null, contributionCents: null,
      contributionMarginBps: null, breakEvenCpaCents: null, breakEvenRoas: null, afterAdsCents: null,
      afterAdsMarginBps: null, costBreakdown,
    };
  }
  const variable = costBreakdown.reduce((s, c) => s + (c.cents as number), 0);
  const contribution = (price as number) - variable;
  const afterAds = nn(i.assumedCpaCents) ? contribution - i.assumedCpaCents : null;
  return {
    missing,
    revenueCents: price as number,
    variableCostCents: variable,
    contributionCents: contribution,
    contributionMarginBps: Math.round((contribution * 10000) / (price as number)),
    breakEvenCpaCents: contribution > 0 ? contribution : 0,
    breakEvenRoas: contribution > 0 ? Math.round(((price as number) / contribution) * 100) / 100 : null,
    afterAdsCents: afterAds,
    afterAdsMarginBps: afterAds === null ? null : Math.round((afterAds * 10000) / (price as number)),
    costBreakdown,
  };
}

/** Sensitivity grid: contribution after ads across price and CPA deltas. */
export function sensitivity(i: EconomicsInputs, priceSteps = [-0.2, -0.1, 0, 0.1, 0.2], cpaSteps = [-0.3, -0.15, 0, 0.15, 0.3]) {
  if (!nn(i.priceCents) || !nn(i.assumedCpaCents)) return null;
  const rows = priceSteps.map(p => {
    const price = roundCents(i.priceCents! * (1 + p));
    return {
      priceDelta: p,
      priceCents: price,
      cells: cpaSteps.map(c => {
        const cpa = roundCents(i.assumedCpaCents! * (1 + c));
        const r = computeEconomics({ ...i, priceCents: price, assumedCpaCents: cpa });
        return { cpaDelta: c, cpaCents: cpa, afterAdsCents: r.afterAdsCents };
      }),
    };
  });
  return { priceSteps, cpaSteps, rows };
}

export function emptyInputs(currency = 'USD'): EconomicsInputs {
  return {
    currency, priceCents: null, productCostCents: null, shippingCents: null, packagingCents: null,
    paymentFeeBps: null, paymentFixedCents: null, platformFeeBps: null, dutiesBps: null,
    refundAllowanceBps: null, otherCents: null, assumedCpaCents: null, confirmed: {},
  };
}
