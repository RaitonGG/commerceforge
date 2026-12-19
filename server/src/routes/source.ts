import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppCtx } from '../context.js';
import { now, uid, json } from '../db/db.js';
import { getProject, product, selection, economicsInputs, h, projectView, type ProjectRow } from '../services/projects.js';
import { SUPPLIER_PROVIDERS, supplierProvider } from '../providers/registry.js';
import { providerCtx, isConnected, recordResult } from '../services/connections.js';
import { matchOffer, rankOffers, DEFAULT_RANK, type SupplierOffer, type MatchResult } from '../core/suppliers.js';
import { computeEconomics, sensitivity, validateInputs, emptyInputs, type EconomicsInputs } from '../core/economics.js';
import { affiliateLink } from '../core/affiliate.js';
import { affiliatePrograms } from '../services/affiliate.js';
import { activity } from '../services/audit.js';
import { HttpError } from '../http/errors.js';
import { PermanentJobError } from '../jobs/queue.js';
import { recordUsage } from '../services/billing.js';

/** Suggested price: landed cost × 3, rounded up to .99. A starting point, labelled as such. */
export function suggestedPrice(landedCents: number): number {
  return Math.max(99, Math.ceil((landedCents * 3) / 100) * 100 - 1);
}

/**
 * Fill the calculator from the chosen offer. Supplier prices are only copied when they are in the
 * project's currency: no exchange rate is guessed. Otherwise cost and shipping stay empty for the
 * user to enter at the rate their card actually charges, and the offer's own figures are shown beside them.
 */
export function prefillEconomics(currency: string, offer: SupplierOffer | null, prev: EconomicsInputs | null): EconomicsInputs {
  const base = prev ?? emptyInputs(currency);
  const sameCurrency = !!offer && offer.currency === currency;
  const cost = sameCurrency ? offer!.priceCents : null;
  const shipping = sameCurrency ? offer!.shippingCents : null;
  const landed = cost !== null ? cost + (shipping ?? 0) : null;
  const price = base.priceCents ?? (landed !== null ? suggestedPrice(landed) : null);
  return {
    ...base,
    currency,
    priceCents: price,
    productCostCents: sameCurrency ? cost : (base.productCostCents ?? null),
    shippingCents: sameCurrency ? shipping : (base.shippingCents ?? null),
    packagingCents: base.packagingCents ?? 0,
    paymentFeeBps: base.paymentFeeBps ?? 290,
    paymentFixedCents: base.paymentFixedCents ?? 30,
    platformFeeBps: base.platformFeeBps ?? 0,
    dutiesBps: base.dutiesBps ?? 0,
    refundAllowanceBps: base.refundAllowanceBps ?? 300,
    otherCents: base.otherCents ?? 0,
    assumedCpaCents: base.assumedCpaCents ?? null, // never guessed: after-ads profit stays unavailable until you enter one
    confirmed: {
      ...(base.confirmed ?? {}),
      productCostCents: cost !== null,
      shippingCents: shipping !== null,
    },
  };
}

interface OfferRow { id: string; provider: string; external_id: string; data: string; match: string; is_sample: number; fetched_at: string; }

export function offersView(ctx: AppCtx, p: ProjectRow) {
  const rows = ctx.db.all<OfferRow>('SELECT * FROM supplier_offers WHERE project_id = ?', p.id);
  const programs = affiliatePrograms(ctx);
  const items = rows.map(r => ({ id: r.id, offer: json<SupplierOffer>(r.data, {} as SupplierOffer), match: json<MatchResult>(r.match, {} as MatchResult), fetchedAt: r.fetched_at, isSample: !!r.is_sample }));
  // Ranking sees only offer data and match — never affiliate status.
  const ranked = rankOffers(items, DEFAULT_RANK);
  const sel = selection(ctx, p.id);
  return ranked.map(i => {
    const promo = (i.offer as SupplierOffer & { promotionLink?: string }).promotionLink;
    const link = promo ? { url: promo, affiliate: true, disclosure: programs.find(x => x.id === 'aliexpress')?.disclosure } : affiliateLink(programs, i.offer.url);
    const landed = i.offer.priceCents !== null ? i.offer.priceCents + (i.offer.shippingCents ?? 0) : null;
    return { ...i, landedCents: i.offer.shippingCents === null ? null : landed, link, role: sel?.primary_offer_id === i.id ? 'primary' : sel?.backup_offer_id === i.id ? 'backup' : null };
  });
}

export function registerSourceRoutes(app: FastifyInstance, ctx: AppCtx) {
  const org = (req: { auth?: { orgId: string } }) => req.auth!.orgId;

  ctx.jobs.register('source.search', async (job) => {
    const { projectId, provider: providerId, query, shipTo } = job.payload as { projectId: string; provider: string; query: string; shipTo: string };
    const p = getProject(ctx, job.job.org_id, projectId);
    const prod = product(p);
    if (!prod) throw new PermanentJobError('Choose a product in Discover first.');
    const provider = supplierProvider(providerId);
    if (!provider) throw new PermanentJobError('Unknown supplier provider.');
    job.progress(`Searching ${provider.info.name} for “${query}”`);
    let res;
    try { res = await provider.search(providerCtx(ctx, p.org_id, providerId), { q: query, shipTo, currency: p.currency, limit: 20 }); }
    catch (e) { if (providerId !== 'sample') recordResult(ctx, p.org_id, providerId, false, (e as Error).message); throw e; }
    if (providerId !== 'sample') { recordResult(ctx, p.org_id, providerId, true); recordUsage(ctx, p.org_id, 'data_fetch', 1); }
    job.checkpoint();
    job.progress(`Matching ${res.offers.length} offers against the product`);
    const t = now();
    ctx.db.tx(() => {
      for (const o of res.offers) {
        const m = matchOffer({ name: prod.name, keywords: prod.keywords, attributes: prod.attributes }, o);
        ctx.db.run(`INSERT INTO supplier_offers (id, org_id, project_id, provider, external_id, data, match, is_sample, fetched_at) VALUES (?,?,?,?,?,?,?,?,?)
          ON CONFLICT(project_id, provider, external_id) DO UPDATE SET data = excluded.data, match = excluded.match, fetched_at = excluded.fetched_at`,
          uid('off'), p.org_id, p.id, providerId, o.externalId, JSON.stringify(o), JSON.stringify(m), providerId === 'sample' ? 1 : 0, t);
      }
    });
    activity(ctx, { orgId: p.org_id, projectId: p.id, action: 'source.searched', detail: { provider: provider.info.name, offers: res.offers.length } });
    return { offers: res.offers.length, notes: res.notes };
  });

  app.get('/api/source/providers', async (req) => SUPPLIER_PROVIDERS
    .filter(p => p.info.id !== 'sample' || ctx.cfg.sampleMode)
    .map(p => ({ id: p.info.id, name: p.info.name, status: p.info.status, connected: p.info.id === 'sample' || isConnected(ctx, org(req), p.info.id), limitations: p.info.limitations, unsupported: p.info.unsupported })));

  app.post('/api/projects/:id/source/search', async (req) => {
    const p = getProject(ctx, org(req), (req.params as { id: string }).id);
    const prod = product(p);
    if (!prod) throw new HttpError(409, 'Choose a product in Discover first.');
    const body = z.object({ provider: z.string(), query: z.string().trim().max(200).optional(), shipTo: z.string().regex(/^[A-Z]{2}$/).optional() }).parse(req.body);
    if (body.provider === 'sample' && !p.is_sample) throw new HttpError(400, 'Sample suppliers are only available in the sample project.');
    if (body.provider !== 'sample' && p.is_sample) throw new HttpError(400, 'The sample project uses sample suppliers only.');
    if (body.provider !== 'sample' && !isConnected(ctx, p.org_id, body.provider)) throw new HttpError(412, 'Connect this supplier provider under Integrations first.', 'missing_credentials');
    const job = ctx.jobs.enqueue({ orgId: p.org_id, projectId: p.id, kind: 'source.search', payload: { projectId: p.id, provider: body.provider, query: body.query || prod.name, shipTo: body.shipTo ?? p.market }, idempotencyKey: `source:${p.id}:${body.provider}:${body.query ?? ''}` });
    return { jobId: job.id };
  });

  app.get('/api/projects/:id/source', async (req) => {
    const p = getProject(ctx, org(req), (req.params as { id: string }).id);
    const sel = selection(ctx, p.id);
    const econ = economicsInputs(ctx, p.id);
    const programs = affiliatePrograms(ctx).filter(x => x.enabled && x.contexts.includes('supplier_results'));
    const lastJob = ctx.db.get<{ id: string; status: string; progress: string | null; error: string | null; result: string | null }>(`SELECT id, status, progress, error, result FROM jobs WHERE project_id = ? AND kind = 'source.search' ORDER BY created_at DESC LIMIT 1`, p.id);
    return {
      offers: offersView(ctx, p),
      selection: sel ? { primaryOfferId: sel.primary_offer_id, backupOfferId: sel.backup_offer_id, variant: sel.variant, destination: sel.destination } : null,
      economics: econ ? { inputs: econ.inputs, result: computeEconomics(econ.inputs), sensitivity: sensitivity(econ.inputs), stale: !!(econ.basedOn && sel?.selection_hash && econ.basedOn !== sel.selection_hash) } : null,
      affiliateDisclosures: programs.map(p => p.disclosure),
      rankWeights: DEFAULT_RANK,
      job: lastJob ? { ...lastJob, result: json(lastJob.result, null) } : null,
    };
  });

  app.put('/api/projects/:id/source/selection', async (req) => {
    const p = getProject(ctx, org(req), (req.params as { id: string }).id);
    const body = z.object({ primaryOfferId: z.string().nullable(), backupOfferId: z.string().nullable().optional(), variant: z.string().max(200).nullable().optional(), destination: z.string().regex(/^[A-Z]{2}$/).nullable().optional() }).parse(req.body);
    const offer = (id: string | null | undefined) => {
      if (!id) return null;
      const r = ctx.db.get<OfferRow>('SELECT * FROM supplier_offers WHERE id = ? AND project_id = ?', id, p.id);
      if (!r) throw new HttpError(404, 'Offer not found in this project.');
      return r;
    };
    const primary = offer(body.primaryOfferId);
    offer(body.backupOfferId);
    if (body.backupOfferId && body.backupOfferId === body.primaryOfferId) throw new HttpError(400, 'Pick a different backup supplier.');
    const pdata = primary ? json<SupplierOffer>(primary.data, {} as SupplierOffer) : null;
    const selHash = primary ? h({ id: primary.id, price: pdata!.priceCents, shipping: pdata!.shippingCents, variant: body.variant ?? null, destination: body.destination ?? p.market }) : null;
    const prev = selection(ctx, p.id);
    ctx.db.run(`INSERT INTO supplier_selection (project_id, primary_offer_id, backup_offer_id, variant, destination, selection_hash, updated_at) VALUES (?,?,?,?,?,?,?)
      ON CONFLICT(project_id) DO UPDATE SET primary_offer_id = excluded.primary_offer_id, backup_offer_id = excluded.backup_offer_id, variant = excluded.variant, destination = excluded.destination, selection_hash = excluded.selection_hash, updated_at = excluded.updated_at`,
      p.id, body.primaryOfferId, body.backupOfferId ?? null, body.variant ?? null, body.destination ?? p.market, selHash, now());
    // First choice of a supplier pre-fills the calculator. A later change does NOT overwrite saved economics: they are flagged stale instead.
    const econ = economicsInputs(ctx, p.id);
    if (!econ && pdata) ctx.db.run('INSERT INTO economics (project_id, inputs, based_on, updated_at) VALUES (?, ?, ?, ?)', p.id, JSON.stringify(prefillEconomics(p.currency, pdata, null)), selHash, now());
    activity(ctx, { orgId: p.org_id, projectId: p.id, userId: req.auth!.userId, action: prev?.primary_offer_id && prev.primary_offer_id !== body.primaryOfferId ? 'source.supplier_replaced' : 'source.supplier_selected', detail: { supplier: pdata?.supplierName ?? null, title: pdata?.title ?? null } });
    return projectView(ctx, getProject(ctx, p.org_id, p.id));
  });

  const Inputs = z.object({
    currency: z.string().regex(/^[A-Z]{3}$/),
    priceCents: z.number().int().nullable(), productCostCents: z.number().int().nullable(), shippingCents: z.number().int().nullable(),
    packagingCents: z.number().int().nullable(), paymentFeeBps: z.number().int().nullable(), paymentFixedCents: z.number().int().nullable(),
    platformFeeBps: z.number().int().nullable(), dutiesBps: z.number().int().nullable(), refundAllowanceBps: z.number().int().nullable(),
    otherCents: z.number().int().nullable(), assumedCpaCents: z.number().int().nullable(),
    confirmed: z.record(z.string(), z.boolean()).optional(),
  });

  app.put('/api/projects/:id/source/economics', async (req) => {
    const p = getProject(ctx, org(req), (req.params as { id: string }).id);
    const inputs = Inputs.parse(req.body) as EconomicsInputs;
    const errs = validateInputs(inputs);
    if (errs.length) throw new HttpError(400, errs.join(' '));
    const sel = selection(ctx, p.id);
    ctx.db.run(`INSERT INTO economics (project_id, inputs, based_on, updated_at) VALUES (?,?,?,?) ON CONFLICT(project_id) DO UPDATE SET inputs = excluded.inputs, based_on = excluded.based_on, updated_at = excluded.updated_at`,
      p.id, JSON.stringify(inputs), sel?.selection_hash ?? null, now());
    activity(ctx, { orgId: p.org_id, projectId: p.id, userId: req.auth!.userId, action: 'source.economics_saved', detail: { priceCents: inputs.priceCents } });
    return { inputs, result: computeEconomics(inputs), sensitivity: sensitivity(inputs) };
  });

  /** Re-apply the current primary supplier's cost and shipping to the calculator (explicit user action). */
  app.post('/api/projects/:id/source/economics/refresh', async (req) => {
    const p = getProject(ctx, org(req), (req.params as { id: string }).id);
    const sel = selection(ctx, p.id);
    if (!sel?.primary_offer_id) throw new HttpError(409, 'Choose a primary supplier first.');
    const r = ctx.db.get<OfferRow>('SELECT * FROM supplier_offers WHERE id = ?', sel.primary_offer_id)!;
    const econ = economicsInputs(ctx, p.id);
    const next = prefillEconomics(p.currency, json<SupplierOffer>(r.data, {} as SupplierOffer), econ?.inputs ?? null);
    ctx.db.run(`INSERT INTO economics (project_id, inputs, based_on, updated_at) VALUES (?,?,?,?) ON CONFLICT(project_id) DO UPDATE SET inputs = excluded.inputs, based_on = excluded.based_on, updated_at = excluded.updated_at`, p.id, JSON.stringify(next), sel.selection_hash, now());
    return { inputs: next, result: computeEconomics(next), sensitivity: sensitivity(next) };
  });

  app.post('/api/economics/preview', async (req) => {
    const inputs = Inputs.parse(req.body) as EconomicsInputs;
    return { result: computeEconomics(inputs), sensitivity: sensitivity(inputs), errors: validateInputs(inputs) };
  });
}
