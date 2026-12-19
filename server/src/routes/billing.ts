import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppCtx } from '../context.js';
import { now } from '../db/db.js';
import { orgPlan, usage, applySubscription, subscription } from '../services/billing.js';
import { verifyStripeSignature, createCheckout, ensurePlanPrice, createPortal } from '../providers/billing/stripe.js';
import { requireRole } from '../http/auth.js';
import { HttpError } from '../http/errors.js';
import { audit } from '../services/audit.js';
import { addTopup, refillMonthly, endMonthly } from '../services/credits.js';
import { providerErrorToHttp } from '../services/connections.js';
import { SELF_HOSTED_PLAN } from '../config.js';

/** Stripe live keys are refused unless the operator turns live billing on explicitly. */
export function stripeKeyAllowed(key: string | undefined) {
  if (!key) return false;
  if (key.startsWith('sk_live_') || key.startsWith('rk_live_')) return process.env.ALLOW_LIVE_BILLING === 'true';
  return true;
}

export function handleStripeEvent(ctx: AppCtx, event: { id: string; type: string; data: { object: Record<string, unknown> } }) {
  const fresh = ctx.db.tx(() => {
    if (ctx.db.get('SELECT 1 FROM webhook_events WHERE provider = ? AND event_id = ?', 'stripe', event.id)) return false;
    ctx.db.run('INSERT INTO webhook_events (provider, event_id, type, received_at) VALUES (?,?,?,?)', 'stripe', event.id, event.type, now());
    return true;
  });
  if (!fresh) return { duplicate: true };
  try { return applyStripeEvent(ctx, event); }
  catch (e) {
    // Not applied: forget the event so Stripe's retry is processed instead of answered as a duplicate.
    ctx.db.run('DELETE FROM webhook_events WHERE provider = ? AND event_id = ?', 'stripe', event.id);
    throw e;
  }
}

function applyStripeEvent(ctx: AppCtx, event: { id: string; type: string; data: { object: Record<string, unknown> } }) {
  const o = event.data.object as Record<string, any>;
  if (event.type === 'invoice.paid') return applyPaidInvoice(ctx, o);
  const orgId: string | undefined = o.metadata?.org_id ?? o.client_reference_id;
  const planId: string | undefined = o.metadata?.plan_id;
  if (!orgId || !ctx.db.get('SELECT 1 FROM orgs WHERE id = ?', orgId)) return { ignored: 'no org' };
  // AI credit top-up: credited once, and only when Stripe reports the payment as paid.
  if (o.metadata?.type === 'credit_topup') {
    if ((event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') && o.payment_status === 'paid') {
      const cents = Number(o.amount_total ?? o.metadata?.amount_cents);
      if (!Number.isInteger(cents) || cents <= 0) return { ignored: 'no amount' };
      if (String(o.currency ?? 'eur').toLowerCase() !== 'eur') return { ignored: 'not euros' };
      const added = addTopup(ctx, orgId, cents, String(o.id));
      audit(ctx, { orgId, action: 'billing.credit_topup', meta: { cents, added } });
      return { ok: true, credited: added };
    }
    return { ignored: 'topup not paid' };
  }
  if (event.type === 'checkout.session.completed' && planId) {
    applySubscription(ctx, { orgId, planId, status: 'active', customer: o.customer ?? null, subscription: o.subscription ?? null });
  } else if (event.type === 'customer.subscription.updated' || event.type === 'customer.subscription.created') {
    applySubscription(ctx, {
      orgId, planId: planId ?? subscription(ctx, orgId)?.plan_id ?? 'starter', status: String(o.status),
      customer: o.customer ?? null, subscription: o.id ?? null,
      periodEnd: o.current_period_end ? new Date(Number(o.current_period_end) * 1000).toISOString() : (o.items?.data?.[0]?.current_period_end ? new Date(Number(o.items.data[0].current_period_end) * 1000).toISOString() : null),
      cancelAtPeriodEnd: !!o.cancel_at_period_end,
    });
  } else if (event.type === 'customer.subscription.deleted') {
    const cur = subscription(ctx, orgId);
    // Data is never deleted on cancellation; the org simply has no active plan.
    if (cur) applySubscription(ctx, { orgId, planId: cur.plan_id, status: 'canceled', cancelAtPeriodEnd: false });
    endMonthly(ctx, orgId);
  }
  audit(ctx, { orgId, action: `billing.${event.type}`, meta: { planId } });
  return { ok: true };
}

/**
 * A subscription charge was paid (first payment, renewal or plan change): the
 * monthly AI credit resets now, on the customer's own billing date.
 */
function applyPaidInvoice(ctx: AppCtx, o: Record<string, any>) {
  const subDetails = o.parent?.subscription_details ?? o.subscription_details;
  const subRef: string | undefined = subDetails?.subscription ?? (typeof o.subscription === 'string' ? o.subscription : o.subscription?.id);
  if (!subRef) return { ignored: 'not a subscription invoice' };
  const byRef = ctx.db.get<{ org_id: string }>('SELECT org_id FROM subscriptions WHERE subscription_ref = ?', subRef)
    ?? (o.customer ? ctx.db.get<{ org_id: string }>('SELECT org_id FROM subscriptions WHERE customer_ref = ?', String(o.customer)) : undefined);
  const orgId: string | undefined = subDetails?.metadata?.org_id ?? byRef?.org_id;
  if (!orgId || !ctx.db.get('SELECT 1 FROM orgs WHERE id = ?', orgId)) return { ignored: 'no org' };
  const line = o.lines?.data?.find((l: any) => l.period?.end) ?? o.lines?.data?.[0];
  const periodEnd = line?.period?.end ? new Date(Number(line.period.end) * 1000).toISOString() : null;
  const planId: string | undefined = subDetails?.metadata?.plan_id ?? subscription(ctx, orgId)?.plan_id;
  // The invoice can arrive before the checkout event: it proves the payment, so the plan is active now.
  if (planId && ctx.cfg.plans.some(p => p.id === planId)) {
    const cur = subscription(ctx, orgId);
    applySubscription(ctx, { orgId, planId, status: 'active', customer: o.customer ?? null, subscription: subRef, periodEnd: periodEnd ?? cur?.current_period_end ?? null, cancelAtPeriodEnd: !!cur?.cancel_at_period_end });
  } else {
    // Plan not known yet: fail so Stripe retries once the subscription is recorded.
    throw new Error('Paid invoice for a subscription that is not recorded yet.');
  }
  const refilled = refillMonthly(ctx, orgId, `invoice:${String(o.id)}`);
  audit(ctx, { orgId, action: 'billing.invoice.paid', meta: { planId, refilled } });
  return { ok: true, refilled };
}

export function registerBillingRoutes(app: FastifyInstance, ctx: AppCtx) {
  const org = (req: { auth?: { orgId: string } }) => req.auth!.orgId;

  app.get('/api/billing', async (req) => {
    const o = org(req);
    const plan = orgPlan(ctx, o);
    const active = ctx.db.get<{ n: number }>(`SELECT COUNT(*) n FROM projects WHERE org_id = ? AND status = 'active' AND is_sample = 0`, o)!.n;
    return {
      mode: ctx.cfg.mode, plan, usage: { ...usage(ctx, o), members: ctx.db.get<{ n: number }>('SELECT COUNT(*) n FROM memberships WHERE org_id = ?', o)!.n }, activeProjects: active,
      plans: ctx.cfg.plans, // hosted plans; shown for reference on self-hosted installs
      selfHosted: SELF_HOSTED_PLAN,
      checkoutAvailable: ctx.cfg.mode === 'hosted' && stripeKeyAllowed(ctx.cfg.stripe.secretKey),
      subscription: subscription(ctx, o),
    };
  });

  app.post('/api/billing/checkout', async (req) => {
    requireRole(req, ['owner']);
    if (ctx.cfg.mode !== 'hosted') throw new HttpError(400, 'Self-hosted CommerceForge has no subscription.');
    const key = ctx.cfg.stripe.secretKey;
    if (!stripeKeyAllowed(key)) throw new HttpError(503, 'Billing is not configured on this server.');
    const { planId } = z.object({ planId: z.string() }).parse(req.body);
    const plan = ctx.cfg.plans.find(p => p.id === planId);
    if (!plan) throw new HttpError(404, 'Unknown plan.');
    try {
      const pctx = { credentials: null, fetch: ctx.fetch, now: ctx.now };
      // A price ID set by hand in config/plans.json wins; otherwise the price is made in Stripe on first use.
      const priceId = plan.stripePriceId || await ensurePlanPrice(pctx, key!, { id: plan.id, name: plan.name, priceCents: plan.priceCents, currency: plan.currency, interval: plan.interval === 'year' ? 'year' : 'month' });
      const s = await createCheckout(pctx, key!, {
        priceId, orgId: org(req), planId, customerEmail: req.auth!.email,
        successUrl: `${ctx.cfg.publicUrl}/billing?checkout=success`, cancelUrl: `${ctx.cfg.publicUrl}/billing?checkout=cancel`,
        customer: subscription(ctx, org(req))?.customer_ref ?? null,
      });
      return { url: s.url };
    } catch (e) { providerErrorToHttp(e); }
  });

  app.post('/api/billing/portal', async (req) => {
    requireRole(req, ['owner']);
    const sub = subscription(ctx, org(req));
    if (!sub?.customer_ref || !stripeKeyAllowed(ctx.cfg.stripe.secretKey)) throw new HttpError(400, 'No billing account yet.');
    try { return await createPortal({ credentials: null, fetch: ctx.fetch, now: ctx.now }, ctx.cfg.stripe.secretKey!, sub.customer_ref, `${ctx.cfg.publicUrl}/billing`); }
    catch (e) { providerErrorToHttp(e); }
  });

  /** After a downgrade, the owner chooses which projects stay active. Nothing is deleted. */
  app.post('/api/billing/active-projects', async (req) => {
    requireRole(req, ['owner', 'admin']);
    const { keep } = z.object({ keep: z.array(z.string()).max(1000) }).parse(req.body);
    const plan = orgPlan(ctx, org(req)).plan;
    if (plan.activeProjects !== null && keep.length > plan.activeProjects) throw new HttpError(402, `Your plan allows ${plan.activeProjects} active project${plan.activeProjects === 1 ? '' : 's'}.`);
    ctx.db.tx(() => {
      const all = ctx.db.all<{ id: string }>('SELECT id FROM projects WHERE org_id = ? AND is_sample = 0', org(req));
      for (const p of all) ctx.db.run('UPDATE projects SET status = ?, updated_at = ? WHERE id = ?', keep.includes(p.id) ? 'active' : 'archived', now(), p.id);
    });
    return { ok: true };
  });

  // Webhook: raw body is required for the signature. Registered in app.ts with a raw-body parser scope.
  app.post('/api/billing/webhook', { config: { rawBody: true } }, async (req) => {
    const secret = ctx.cfg.stripe.webhookSecret;
    if (!secret) throw new HttpError(503, 'Webhook secret not configured.');
    const raw = (req as unknown as { rawBody?: string }).rawBody ?? '';
    if (!verifyStripeSignature(raw, req.headers['stripe-signature'] as string | undefined, secret, Math.floor(Date.now() / 1000))) throw new HttpError(400, 'Invalid signature.');
    let event: { id: string; type: string; data: { object: Record<string, unknown> } };
    try { event = JSON.parse(raw); } catch { throw new HttpError(400, 'Invalid payload.'); }
    return handleStripeEvent(ctx, event);
  });
}
