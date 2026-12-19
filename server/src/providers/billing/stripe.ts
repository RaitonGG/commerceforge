import { hmacHex, safeEqual } from '../../security.js';
import type { ProviderContext } from '../types.js';
import { classifyHttp } from '../types.js';

/**
 * Stripe billing for the hosted edition only. Facts in docs/PROVIDER_RESEARCH.md §8.
 * Use test-mode keys (sk_test_…) during development; the server refuses a
 * live key unless ALLOW_LIVE_BILLING=true is set by the operator.
 */

export function verifyStripeSignature(rawBody: string, header: string | undefined, secret: string, nowS: number, toleranceS = 300): boolean {
  if (!header || !secret) return false;
  const parts = header.split(',').map(p => p.trim().split('='));
  const t = parts.find(([k]) => k === 't')?.[1];
  const sigs = parts.filter(([k]) => k === 'v1').map(([, v]) => v);
  if (!t || !/^\d+$/.test(t) || !sigs.length) return false;
  if (Math.abs(nowS - Number(t)) > toleranceS) return false;
  const expected = hmacHex(secret, `${t}.${rawBody}`);
  return sigs.some(s => safeEqual(s, expected));
}

export function signStripePayload(rawBody: string, secret: string, t: number): string {
  return `t=${t},v1=${hmacHex(secret, `${t}.${rawBody}`)}`;
}

async function stripePost(ctx: ProviderContext, secretKey: string, path: string, params: Record<string, string>) {
  const res = await ctx.fetch(`https://api.stripe.com/v1/${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${secretKey}`, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params).toString(),
  });
  if (res.status !== 200) throw classifyHttp('Stripe', res.status, res.text);
  return JSON.parse(res.text);
}

async function stripeGet(ctx: ProviderContext, secretKey: string, path: string) {
  const res = await ctx.fetch(`https://api.stripe.com/v1/${path}`, { method: 'GET', headers: { authorization: `Bearer ${secretKey}` } });
  if (res.status !== 200) throw classifyHttp('Stripe', res.status, res.text);
  return JSON.parse(res.text);
}

export interface PlanPriceSpec { id: string; name: string; priceCents: number; currency: string; interval: 'month' | 'year' }

/** One lookup key per plan, price, currency and interval: changing a price in config/plans.json makes a new Stripe price. */
export const planLookupKey = (p: PlanPriceSpec) => `commerceforge_${p.id}_${p.currency.toLowerCase()}_${p.priceCents}_${p.interval}`;

/**
 * The Stripe price for a plan, created on first use so the operator never
 * copies price IDs by hand. Found again by its lookup key, so a restart or a
 * second server reuses the same price. Works the same in test and live mode.
 */
export async function ensurePlanPrice(ctx: ProviderContext, secretKey: string, p: PlanPriceSpec): Promise<string> {
  const key = planLookupKey(p);
  const found = await stripeGet(ctx, secretKey, `prices?active=true&limit=1&lookup_keys[]=${encodeURIComponent(key)}`);
  if (found?.data?.[0]?.id) return found.data[0].id as string;
  const product = await stripePost(ctx, secretKey, 'products', {
    name: `CommerceForge ${p.name}`, 'metadata[plan_id]': p.id, 'metadata[source]': 'commerceforge',
  });
  const price = await stripePost(ctx, secretKey, 'prices', {
    product: product.id, currency: p.currency.toLowerCase(), unit_amount: String(p.priceCents),
    'recurring[interval]': p.interval, lookup_key: key, 'metadata[plan_id]': p.id,
    // Lookup keys are unique across archived prices too: take the key over instead of failing.
    transfer_lookup_key: 'true',
  });
  return price.id as string;
}

export async function createCheckout(ctx: ProviderContext, secretKey: string, o: { priceId: string; orgId: string; planId: string; customerEmail: string; successUrl: string; cancelUrl: string; customer?: string | null }) {
  const params: Record<string, string> = {
    mode: 'subscription', 'line_items[0][price]': o.priceId, 'line_items[0][quantity]': '1',
    success_url: o.successUrl, cancel_url: o.cancelUrl, client_reference_id: o.orgId,
    'metadata[org_id]': o.orgId, 'metadata[plan_id]': o.planId,
    'subscription_data[metadata][org_id]': o.orgId, 'subscription_data[metadata][plan_id]': o.planId,
  };
  if (o.customer) params.customer = o.customer; else params.customer_email = o.customerEmail;
  const s = await stripePost(ctx, secretKey, 'checkout/sessions', params);
  return { id: s.id as string, url: s.url as string };
}

/** One-off payment in euros for AI credits. The webhook adds the credit once the payment is confirmed. */
export async function createTopupCheckout(ctx: ProviderContext, secretKey: string, o: { orgId: string; amountCents: number; customerEmail: string; successUrl: string; cancelUrl: string; customer?: string | null }) {
  const params: Record<string, string> = {
    mode: 'payment', 'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': 'eur',
    'line_items[0][price_data][unit_amount]': String(o.amountCents),
    'line_items[0][price_data][product_data][name]': 'CommerceForge AI credits',
    'line_items[0][price_data][product_data][description]': `€${(o.amountCents / 100).toFixed(2)} of AI credits. They never expire.`,
    success_url: o.successUrl, cancel_url: o.cancelUrl, client_reference_id: o.orgId,
    'metadata[org_id]': o.orgId, 'metadata[type]': 'credit_topup', 'metadata[amount_cents]': String(o.amountCents),
    'payment_intent_data[metadata][org_id]': o.orgId, 'payment_intent_data[metadata][type]': 'credit_topup',
  };
  if (o.customer) params.customer = o.customer; else { params.customer_email = o.customerEmail; params.customer_creation = 'always'; }
  const s = await stripePost(ctx, secretKey, 'checkout/sessions', params);
  return { id: s.id as string, url: s.url as string };
}

export async function createPortal(ctx: ProviderContext, secretKey: string, customer: string, returnUrl: string) {
  const s = await stripePost(ctx, secretKey, 'billing_portal/sessions', { customer, return_url: returnUrl });
  return { url: s.url as string };
}
