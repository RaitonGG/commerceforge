import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { AppCtx } from '../context.js';
import { now, uid } from '../db/db.js';
import { requireRole } from '../http/auth.js';
import { HttpError } from '../http/errors.js';
import { balance, dismissZeroAlert, recentLedger, requireCredits, chargeUsage, managedAiAvailable, creditsEnforced } from '../services/credits.js';
import { validTopup } from '../core/credits.js';
import { createTopupCheckout } from '../providers/billing/stripe.js';
import { stripeKeyAllowed } from './billing.js';
import { subscription } from '../services/billing.js';
import { providerCtx, providerErrorToHttp } from '../services/connections.js';
import { generateManagedImage, MANAGED_IMAGE } from '../providers/ai/managed.js';
import { getProject } from '../services/projects.js';
import { aiSettings } from '../services/ai.js';
import { sniff } from './assets.js';

export function registerCreditRoutes(app: FastifyInstance, ctx: AppCtx) {
  const org = (req: { auth?: { orgId: string } }) => req.auth!.orgId;

  app.get('/api/credits', async (req) => {
    const o = org(req);
    return {
      ...balance(ctx, o),
      checkoutAvailable: creditsEnforced(ctx) && stripeKeyAllowed(ctx.cfg.stripe.secretKey),
      ledger: recentLedger(ctx, o),
    };
  });

  /** Opens Stripe Checkout for a one-off top-up in euros. */
  app.post('/api/credits/topup', async (req) => {
    requireRole(req, ['owner', 'admin']);
    if (!creditsEnforced(ctx)) throw new HttpError(400, 'This server has no AI credits to buy.');
    const key = ctx.cfg.stripe.secretKey;
    if (!stripeKeyAllowed(key)) throw new HttpError(503, 'Payments are not set up on this server yet.');
    const { amountCents } = z.object({ amountCents: z.number().int() }).parse(req.body);
    if (!validTopup(amountCents)) throw new HttpError(400, 'Choose an amount between €5 and €500.');
    try {
      const s = await createTopupCheckout({ credentials: null, fetch: ctx.fetch, now: ctx.now }, key!, {
        orgId: org(req), amountCents, customerEmail: req.auth!.email,
        successUrl: `${ctx.cfg.publicUrl}/settings/credits?topup=success`, cancelUrl: `${ctx.cfg.publicUrl}/settings/credits?topup=cancel`,
        customer: subscription(ctx, org(req))?.customer_ref ?? null,
      });
      return { url: s.url };
    } catch (e) { providerErrorToHttp(e); }
  });

  app.post('/api/credits/alert/dismiss', async (req) => { dismissZeroAlert(ctx, org(req)); return { ok: true }; });

  /** A product image from a description, saved to the asset library. Uses credits on hosted servers. */
  app.post('/api/assets/generate-image', async (req) => {
    if (!managedAiAvailable(ctx)) throw new HttpError(400, 'Image generation is not available on this server.');
    const o = org(req);
    const b = z.object({ prompt: z.string().trim().min(8).max(2000), projectId: z.string().optional(), name: z.string().trim().max(160).optional() }).parse(req.body);
    if (b.projectId) getProject(ctx, o, b.projectId);
    if (!aiSettings(ctx, o).sendProjectData) throw new HttpError(412, 'Turn on “Let AI write drafts with your project data” in Settings → AI models first.', 'ai_consent');
    requireCredits(ctx, o);
    let img;
    try { img = await generateManagedImage(providerCtx(ctx, o, 'commerceforge'), b.prompt); }
    catch (e) { providerErrorToHttp(e); }
    const mime = sniff(img!.bytes);
    if (!mime?.startsWith('image/')) throw new HttpError(502, 'CommerceForge AI returned something that is not an image. Try again.');
    chargeUsage(ctx, o, img!.costUsd, `image · ${MANAGED_IMAGE.name}`);
    const id = uid('ast');
    const dir = resolve(ctx.cfg.dataDir, 'assets', o);
    mkdirSync(dir, { recursive: true });
    const path = resolve(dir, id);
    writeFileSync(path, img!.bytes, { mode: 0o600 });
    const name = b.name || b.prompt.slice(0, 60);
    ctx.db.run('INSERT INTO assets (id, org_id, project_id, kind, name, mime, bytes, path, origin, license, meta, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
      id, o, b.projectId ?? null, 'product_image', name, mime, img!.bytes.length, path, 'generated_in_app', 'Generated with CommerceForge AI for your store', JSON.stringify({ prompt: b.prompt, model: MANAGED_IMAGE.id }), now());
    return { id, url: `/api/assets/${id}/file`, mime, bytes: img!.bytes.length };
  });
}
