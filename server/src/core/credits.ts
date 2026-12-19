/**
 * AI credits for the built-in CommerceForge models (hosted edition).
 *
 * Units: micro-euros of credit (1_000_000 = €1.00). Two buckets:
 *  - monthly: 10% of the plan price, refilled at the start of each calendar
 *    month (UTC). Unused monthly credit does not roll over.
 *  - top-up: bought through Stripe. Never expires.
 * Usage spends monthly credit first, then top-up credit.
 *
 * Usage is priced so that model cost is MODEL_COST_SHARE of the credit spent:
 * €10 of credit pays for €8 of model usage.
 */

export const MICRO = 1_000_000;
export const MONTHLY_SHARE_OF_PLAN = 0.10;
export const MODEL_COST_SHARE = 0.8;

export interface Buckets { monthly: number; topup: number }

/** Monthly allowance for a plan, from its price in cents. */
export function monthlyAllowanceMicro(priceCents: number): number {
  return Math.max(0, Math.round(priceCents * MONTHLY_SHARE_OF_PLAN * (MICRO / 100)));
}

/** Credit charged for a model call that cost `costUsd` at the provider's list price. */
export function creditForCost(costUsd: number, eurPerUsd: number): number {
  if (!(costUsd > 0)) return 0;
  return Math.ceil((costUsd * eurPerUsd / MODEL_COST_SHARE) * MICRO);
}

/**
 * Take `amount` from the buckets, monthly first. Never goes below zero: the
 * last call that crosses zero is absorbed. Returns the new buckets, what was
 * taken from each, and whether this charge emptied the balance.
 */
export function spend(b: Buckets, amount: number): { next: Buckets; fromMonthly: number; fromTopup: number; hitZero: boolean } {
  const want = Math.max(0, Math.ceil(amount));
  const fromMonthly = Math.min(Math.max(0, b.monthly), want);
  const fromTopup = Math.min(Math.max(0, b.topup), want - fromMonthly);
  const next = { monthly: b.monthly - fromMonthly, topup: b.topup - fromTopup };
  const before = Math.max(0, b.monthly) + Math.max(0, b.topup);
  const hitZero = before > 0 && next.monthly + next.topup <= 0;
  return { next, fromMonthly, fromTopup, hitZero };
}

/** Calendar month key, e.g. 2026-12. */
export function periodOf(d: Date): string { return d.toISOString().slice(0, 7); }

/** First instant of the next calendar month (UTC), when monthly credit refills. */
export function nextReset(d: Date): string {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString();
}

/** Top-up amounts offered, in euro cents. A custom amount must fall within the limits. */
export const TOPUP_PACKS_CENTS = [1000, 2500, 5000];
export const TOPUP_MIN_CENTS = 500;
export const TOPUP_MAX_CENTS = 50_000;
export function validTopup(cents: number): boolean {
  return Number.isInteger(cents) && cents >= TOPUP_MIN_CENTS && cents <= TOPUP_MAX_CENTS;
}
