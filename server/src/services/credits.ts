import type { AppCtx } from '../context.js';
import { now } from '../db/db.js';
import { HttpError } from '../http/errors.js';
import { orgPlan, subscription } from './billing.js';
import { monthlyAllowanceMicro, spend, creditForCost, MICRO, TOPUP_PACKS_CENTS, TOPUP_MIN_CENTS, TOPUP_MAX_CENTS } from '../core/credits.js';
import { MANAGED_MODELS } from '../providers/ai/managed.js';

/**
 * AI credit balances (see core/credits.ts for the rules). Credits apply only
 * to the built-in CommerceForge AI on the hosted edition; self-hosted servers
 * and customers' own provider keys are not metered here.
 */

interface Row { org_id: string; period: string | null; monthly_micro: number; topup_micro: number; zero_alert: number; updated_at: string }

/** True when the built-in models can run on this server. */
export function managedAiAvailable(ctx: AppCtx): boolean { return ctx.cfg.mode === 'hosted' && !!ctx.cfg.managedAi?.geminiKey; }

/** True when the built-in models are paid with credits (hosted). Self-hosted operators pay Google directly. */
export function creditsEnforced(ctx: AppCtx): boolean { return ctx.cfg.mode === 'hosted' && managedAiAvailable(ctx); }

function ledger(ctx: AppCtx, orgId: string, kind: string, monthly: number, topup: number, ref: string | null, note: string | null) {
  ctx.db.run('INSERT INTO credit_ledger (org_id, kind, monthly_delta, topup_delta, ref, note, at) VALUES (?,?,?,?,?,?,?)', orgId, kind, monthly, topup, ref, note, now());
}

/** The org's balance row, created empty on first use. */
function current(ctx: AppCtx, orgId: string): Row {
  return ctx.db.tx(() => {
    let row = ctx.db.get<Row>('SELECT * FROM credit_balances WHERE org_id = ?', orgId);
    if (!row) {
      ctx.db.run('INSERT INTO credit_balances (org_id, period, monthly_micro, topup_micro, zero_alert, updated_at) VALUES (?, NULL, 0, 0, 0, ?)', orgId, now());
      row = ctx.db.get<Row>('SELECT * FROM credit_balances WHERE org_id = ?', orgId)!;
    }
    return row;
  });
}

/**
 * Reset the monthly credit when the subscription is charged (first payment and
 * every renewal, on the customer's own billing date). Unused monthly credit
 * does not roll over: the bucket is set, not added to. Applied once per
 * invoice. Returns false when that invoice was already applied.
 */
export function refillMonthly(ctx: AppCtx, orgId: string, invoiceRef: string): boolean {
  return ctx.db.tx(() => {
    const row = current(ctx, orgId);
    if (ctx.db.get('SELECT 1 FROM credit_ledger WHERE kind = ? AND ref = ?', 'monthly_refill', invoiceRef)) return false;
    const { plan, active } = orgPlan(ctx, orgId);
    const allowance = active && ctx.cfg.mode === 'hosted' ? monthlyAllowanceMicro(plan.priceCents) : 0;
    ctx.db.run('UPDATE credit_balances SET period = ?, monthly_micro = ?, zero_alert = CASE WHEN ? > 0 THEN 0 ELSE zero_alert END, updated_at = ? WHERE org_id = ?',
      now(), allowance, allowance, now(), orgId);
    ledger(ctx, orgId, 'monthly_refill', allowance - row.monthly_micro, 0, invoiceRef, plan.name);
    return true;
  });
}

/** The subscription ended: monthly credit goes; bought credit stays. */
export function endMonthly(ctx: AppCtx, orgId: string) {
  const row = current(ctx, orgId);
  if (row.monthly_micro <= 0) return;
  ctx.db.run('UPDATE credit_balances SET monthly_micro = 0, updated_at = ? WHERE org_id = ?', now(), orgId);
  ledger(ctx, orgId, 'monthly_end', -row.monthly_micro, 0, null, 'Subscription ended');
}

export function balance(ctx: AppCtx, orgId: string) {
  const r = current(ctx, orgId);
  const { plan } = orgPlan(ctx, orgId);
  const monthly = Math.max(0, r.monthly_micro), topup = Math.max(0, r.topup_micro);
  return {
    enforced: creditsEnforced(ctx),
    available: managedAiAvailable(ctx),
    currency: 'EUR',
    monthlyMicro: monthly, topupMicro: topup, totalMicro: monthly + topup,
    monthlyAllowanceMicro: ctx.cfg.mode === 'hosted' ? monthlyAllowanceMicro(plan.priceCents) : 0,
    // Next charge of the subscription, when the monthly credit resets. Null without an active subscription.
    resetsAt: subscription(ctx, orgId)?.status === 'active' ? subscription(ctx, orgId)?.current_period_end ?? null : null,
    zeroAlert: creditsEnforced(ctx) && !!r.zero_alert,
    packsCents: TOPUP_PACKS_CENTS, minCents: TOPUP_MIN_CENTS, maxCents: TOPUP_MAX_CENTS,
    models: MANAGED_MODELS.map(m => ({ id: m.id, name: m.name, blurb: m.blurb })),
  };
}

/** Refuse a metered call when the balance is empty, and raise the out-of-credits prompt. */
export function requireCredits(ctx: AppCtx, orgId: string) {
  if (!creditsEnforced(ctx)) return;
  const r = current(ctx, orgId);
  if (Math.max(0, r.monthly_micro) + Math.max(0, r.topup_micro) > 0) return;
  ctx.db.run('UPDATE credit_balances SET zero_alert = 1, updated_at = ? WHERE org_id = ?', now(), orgId);
  throw new HttpError(402, 'You are out of AI credits. Add credits to keep using CommerceForge AI.', 'credits_exhausted');
}

/** Charge a finished call. Returns the credit taken, in micro-euros. */
export function chargeUsage(ctx: AppCtx, orgId: string, costUsd: number | null, note: string): number {
  if (!creditsEnforced(ctx) || costUsd === null) return 0;
  const amount = creditForCost(costUsd, ctx.cfg.managedAi.eurPerUsd);
  if (!amount) return 0;
  return ctx.db.tx(() => {
    const r = current(ctx, orgId);
    const s = spend({ monthly: r.monthly_micro, topup: r.topup_micro }, amount);
    ctx.db.run('UPDATE credit_balances SET monthly_micro = ?, topup_micro = ?, zero_alert = CASE WHEN ? THEN 1 ELSE zero_alert END, updated_at = ? WHERE org_id = ?',
      s.next.monthly, s.next.topup, s.hitZero ? 1 : 0, now(), orgId);
    ledger(ctx, orgId, 'usage', -s.fromMonthly, -s.fromTopup, null, note);
    return s.fromMonthly + s.fromTopup;
  });
}

/** Credit a paid top-up once per payment reference. Returns false when it was already applied. */
export function addTopup(ctx: AppCtx, orgId: string, amountCents: number, ref: string): boolean {
  const micro = amountCents * (MICRO / 100);
  return ctx.db.tx(() => {
    current(ctx, orgId);
    if (ctx.db.get('SELECT 1 FROM credit_ledger WHERE kind = ? AND ref = ?', 'topup', ref)) return false;
    ctx.db.run('UPDATE credit_balances SET topup_micro = MAX(topup_micro, 0) + ?, zero_alert = 0, updated_at = ? WHERE org_id = ?', micro, now(), orgId);
    ledger(ctx, orgId, 'topup', 0, micro, ref, `€${(amountCents / 100).toFixed(2)}`);
    return true;
  });
}

export function dismissZeroAlert(ctx: AppCtx, orgId: string) {
  current(ctx, orgId);
  ctx.db.run('UPDATE credit_balances SET zero_alert = 0, updated_at = ? WHERE org_id = ?', now(), orgId);
}

export function recentLedger(ctx: AppCtx, orgId: string, limit = 20) {
  return ctx.db.all<{ kind: string; monthly_delta: number; topup_delta: number; note: string | null; at: string }>(
    'SELECT kind, monthly_delta, topup_delta, note, at FROM credit_ledger WHERE org_id = ? ORDER BY id DESC LIMIT ?', orgId, limit);
}
