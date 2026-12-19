import type { AppCtx } from '../context.js';
import { now } from '../db/db.js';
import { planFor, type Plan } from '../config.js';
import { canActivateProject, canSpendAi, canRenderMedia, type UsageSnapshot } from '../core/entitlements.js';
import { HttpError } from '../http/errors.js';

export function monthStart(d = new Date()) { return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString(); }

export function subscription(ctx: AppCtx, orgId: string) {
  return ctx.db.get<{ provider: string; plan_id: string; status: string; customer_ref: string | null; subscription_ref: string | null; current_period_end: string | null; cancel_at_period_end: number }>('SELECT * FROM subscriptions WHERE org_id = ?', orgId);
}

export function orgPlan(ctx: AppCtx, orgId: string): { plan: Plan; active: boolean; status: string } {
  if (ctx.cfg.mode === 'self-hosted') return { plan: planFor(ctx.cfg, null), active: true, status: 'self_hosted' };
  const sub = subscription(ctx, orgId);
  const active = !!sub && ['active', 'trialing'].includes(sub.status);
  return { plan: planFor(ctx.cfg, sub?.plan_id ?? null), active, status: sub?.status ?? 'none' };
}

export function usage(ctx: AppCtx, orgId: string): UsageSnapshot {
  const since = monthStart(ctx.now());
  const sum = (kind: string) => ctx.db.get<{ n: number | null }>('SELECT SUM(quantity) n FROM usage_events WHERE org_id = ? AND kind = ? AND at >= ?', orgId, kind, since)!.n ?? 0;
  return {
    activeProjects: ctx.db.get<{ n: number }>(`SELECT COUNT(*) n FROM projects WHERE org_id = ? AND status = 'active' AND is_sample = 0`, orgId)!.n,
    aiCreditsThisMonth: sum('ai_credit'),
    mediaRendersThisMonth: sum('media_render'),
  };
}

export function recordUsage(ctx: AppCtx, orgId: string, kind: string, quantity: number, costMicroUsd: number | null = null) {
  ctx.db.run('INSERT INTO usage_events (org_id, kind, quantity, cost_microusd, at) VALUES (?, ?, ?, ?, ?)', orgId, kind, quantity, costMicroUsd, now());
}

function gate(g: ReturnType<typeof canActivateProject>) {
  if (!g.ok) throw new HttpError(402, g.message, g.code);
}

/** Sample projects never count against the plan. */
export function checkProjectAllowance(ctx: AppCtx, orgId: string) {
  const { plan, active } = orgPlan(ctx, orgId);
  gate(canActivateProject(plan, usage(ctx, orgId), active));
}
export function checkAiAllowance(ctx: AppCtx, orgId: string, cost: number) {
  const { plan, active } = orgPlan(ctx, orgId);
  if (!active) gate({ ok: false, code: 'inactive_subscription', message: 'Your subscription is not active.' });
  gate(canSpendAi(plan, usage(ctx, orgId), cost));
}
export function checkMediaAllowance(ctx: AppCtx, orgId: string) {
  const { plan } = orgPlan(ctx, orgId);
  gate(canRenderMedia(plan, usage(ctx, orgId)));
}

/**
 * Apply a Stripe subscription state. Downgrades never delete or archive
 * anything; the UI asks the user which projects stay active.
 */
export function applySubscription(ctx: AppCtx, o: { orgId: string; planId: string; status: string; customer?: string | null; subscription?: string | null; periodEnd?: string | null; cancelAtPeriodEnd?: boolean }) {
  if (!ctx.cfg.plans.some(p => p.id === o.planId)) throw new Error(`Unknown plan ${o.planId}`);
  ctx.db.run(`INSERT INTO subscriptions (org_id, provider, plan_id, status, customer_ref, subscription_ref, current_period_end, cancel_at_period_end, updated_at)
    VALUES (?, 'stripe', ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(org_id) DO UPDATE SET plan_id = excluded.plan_id, status = excluded.status, customer_ref = COALESCE(excluded.customer_ref, customer_ref),
      subscription_ref = COALESCE(excluded.subscription_ref, subscription_ref), current_period_end = COALESCE(excluded.current_period_end, current_period_end),
      cancel_at_period_end = excluded.cancel_at_period_end, updated_at = excluded.updated_at`,
    o.orgId, o.planId, o.status, o.customer ?? null, o.subscription ?? null, o.periodEnd ?? null, o.cancelAtPeriodEnd ? 1 : 0, now());
  ctx.db.run('UPDATE orgs SET plan_id = ? WHERE id = ?', o.planId, o.orgId);
}
