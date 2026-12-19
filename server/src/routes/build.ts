import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppCtx } from '../context.js';
import { now, json, uid } from '../db/db.js';
import { getProject, storeBasis, projectView, h, type ProjectRow } from '../services/projects.js';
import { genContext } from '../services/genContext.js';
import { generateStoreTemplate, regenerateSection, STORE_SECTIONS, type StoreSection } from '../generators/templateStore.js';
import { StoreSchema, type StoreContent } from '../generators/schemas.js';
import { checkAll } from '../generators/claims.js';
import { generateStructured, resolveAi, untrusted } from '../services/ai.js';
import { activity, audit } from '../services/audit.js';
import { HttpError } from '../http/errors.js';
import { PermanentJobError } from '../jobs/queue.js';
import { providerCtx, saveCredentials, isConnected, recordResult, providerErrorToHttp } from '../services/connections.js';
import { authorizeUrl, verifyCallbackHmac, exchangeCode, pushDraft, shopifyCsv, testShopify, SHOP_RE } from '../providers/store/shopify.js';
import { affiliatePrograms } from '../services/affiliate.js';
import { referralFor } from '../core/affiliate.js';
import { token } from '../security.js';
import { setInstanceSetting, instanceSetting } from '../services/affiliate.js';

interface StoreRow { project_id: string; current_version: number | null; approved_version: number | null; based_on: string | null; shopify_shop: string | null; published: string | null; updated_at: string; }

function storeRow(ctx: AppCtx, projectId: string) { return ctx.db.get<StoreRow>('SELECT * FROM stores WHERE project_id = ?', projectId); }

export function saveVersion(ctx: AppCtx, p: ProjectRow, content: StoreContent, note: string, generator: string, userId: string | null, basedOn: string | null) {
  const parsed = StoreSchema.parse(content);
  return ctx.db.tx(() => {
    const cur = storeRow(ctx, p.id);
    const version = (ctx.db.get<{ v: number | null }>('SELECT MAX(version) v FROM store_versions WHERE project_id = ?', p.id)!.v ?? 0) + 1;
    ctx.db.run('INSERT INTO store_versions (project_id, version, content, note, generator, based_on, created_by, created_at) VALUES (?,?,?,?,?,?,?,?)', p.id, version, JSON.stringify(parsed), note, generator, basedOn, userId, now());
    if (cur) ctx.db.run('UPDATE stores SET current_version = ?, based_on = ?, updated_at = ? WHERE project_id = ?', version, basedOn, now(), p.id);
    else ctx.db.run('INSERT INTO stores (project_id, current_version, based_on, updated_at) VALUES (?, ?, ?, ?)', p.id, version, basedOn, now());
    return version;
  });
}

export async function generateStore(ctx: AppCtx, p: ProjectRow, opts: { style?: 'clean' | 'bold' | 'soft'; seed?: number; userId?: string | null }) {
  const gctx = { ...genContext(ctx, p, opts.seed), style: opts.style };
  const basis = storeBasis(ctx, p);
  const ai = resolveAi(ctx, p.org_id, 'store');
  if (!ai) {
    const content = generateStoreTemplate(gctx);
    return saveVersion(ctx, p, content, `Generated store draft (${content.style} style)`, 'template', opts.userId ?? null, basis);
  }
  const draft = generateStoreTemplate(gctx); // structure and safe defaults the model refines
  const { value, provider, model } = await generateStructured(ctx, {
    orgId: p.org_id, projectId: p.id, feature: 'store', schema: StoreSchema, schemaName: 'store_draft',
    prompt: `Write a complete store draft for one product. Keep the JSON structure of the starting draft, improve the copy, keep every policy page marked as a DRAFT with placeholders, and keep the notices.
Product facts: ${untrusted('project', gctx.product)}
Supplier facts: ${untrusted('supplier listing', gctx.supplier)}
Price: ${gctx.priceCents ?? 'unknown'} cents ${gctx.currency}. Market: ${gctx.market}. Style: ${draft.style}.
Reference ad copy (patterns only, do not copy): ${untrusted('reference ads', gctx.referenceAds.map(a => ({ headline: a.headline, body: a.body })))}
Starting draft: ${JSON.stringify(draft)}`,
    maxTokens: 8000,
  });
  const content: StoreContent = { ...value, images: draft.images, product: { ...value.product, priceCents: gctx.priceCents, currency: gctx.currency, variants: draft.product.variants } };
  return saveVersion(ctx, p, content, `Generated store draft with ${provider} (${model})`, `${provider}:${model}`, opts.userId ?? null, basis);
}

export function storeView(ctx: AppCtx, p: ProjectRow) {
  const row = storeRow(ctx, p.id);
  const versions = ctx.db.all<{ version: number; note: string; generator: string; created_at: string; based_on: string | null }>('SELECT version, note, generator, created_at, based_on FROM store_versions WHERE project_id = ? ORDER BY version DESC', p.id);
  const current = row?.current_version ? ctx.db.get<{ content: string }>('SELECT content FROM store_versions WHERE project_id = ? AND version = ?', p.id, row.current_version) : undefined;
  const content = current ? json<StoreContent>(current.content, {} as StoreContent) : null;
  const expected = storeBasis(ctx, p);
  const flags = content ? checkAll([content.home.headline, content.home.subhead, content.product.description, ...content.product.benefits.map(b => `${b.title} ${b.body}`), ...content.faq.map(f => f.a), content.brand.tagline]) : [];
  const job = ctx.db.get<{ id: string; status: string; progress: string | null; error: string | null }>(`SELECT id, status, progress, error FROM jobs WHERE project_id = ? AND kind IN ('build.generate','build.publish') ORDER BY created_at DESC LIMIT 1`, p.id);
  return {
    content, currentVersion: row?.current_version ?? null, approvedVersion: row?.approved_version ?? null, versions,
    stale: !!(row?.based_on && expected && row.based_on !== expected), published: json(row?.published, null), shopifyConnected: isConnected(ctx, p.org_id, 'shopify'),
    shopifyReferral: referralFor(affiliatePrograms(ctx), 'shopify', 'shopify_onboarding'),
    shopifyOAuth: !!(ctx.cfg.shopify.clientId && ctx.cfg.shopify.clientSecret),
    flags, job, isSample: !!p.is_sample,
  };
}

export function registerBuildRoutes(app: FastifyInstance, ctx: AppCtx) {
  const org = (req: { auth?: { orgId: string } }) => req.auth!.orgId;

  ctx.jobs.register('build.generate', async (job) => {
    const { projectId, style, userId } = job.payload as { projectId: string; style?: 'clean' | 'bold' | 'soft'; userId: string };
    const p = getProject(ctx, job.job.org_id, projectId);
    job.progress('Writing brand, pages and product copy from the project data');
    const version = await generateStore(ctx, p, { style, userId });
    activity(ctx, { orgId: p.org_id, projectId: p.id, userId, action: 'build.generated', detail: { version } });
    return { version };
  });

  ctx.jobs.register('build.publish', async (job) => {
    const { projectId, version, approvalHash, userId } = job.payload as { projectId: string; version: number; approvalHash: string; userId: string };
    const p = getProject(ctx, job.job.org_id, projectId);
    if (p.is_sample) throw new PermanentJobError('Sample projects never publish.');
    const row = ctx.db.get<{ content: string }>('SELECT content FROM store_versions WHERE project_id = ? AND version = ?', p.id, version);
    if (!row) throw new PermanentJobError('Version not found.');
    if (h(row.content) !== approvalHash) throw new PermanentJobError('The approved version changed. Approve it again.');
    const content = json<StoreContent>(row.content, {} as StoreContent);
    if (content.product.priceCents === null) throw new PermanentJobError('Set a price before publishing.');
    job.progress('Creating the draft product and pages in Shopify');
    const res = await pushDraft(providerCtx(ctx, p.org_id, 'shopify'), content, content.product.priceCents);
    const shop = providerCtx(ctx, p.org_id, 'shopify').credentials?.shop;
    const published = { at: now(), version, shop, productId: res.productId, handle: res.handle, pages: res.pages, url: `https://${shop}/products/${res.handle}`, status: 'draft' };
    ctx.db.run('UPDATE stores SET published = ?, shopify_shop = ? WHERE project_id = ?', JSON.stringify(published), shop ?? null, p.id);
    activity(ctx, { orgId: p.org_id, projectId: p.id, userId, action: 'build.pushed_to_shopify', detail: { version, shop } });
    return published;
  }, { manualRetry: false });

  app.get('/api/projects/:id/build', async (req) => storeView(ctx, getProject(ctx, org(req), (req.params as { id: string }).id)));

  app.post('/api/projects/:id/build/generate', async (req) => {
    const p = getProject(ctx, org(req), (req.params as { id: string }).id);
    const { style } = z.object({ style: z.enum(['clean', 'bold', 'soft']).optional() }).parse(req.body ?? {});
    const sel = ctx.db.get('SELECT 1 FROM supplier_selection WHERE project_id = ? AND primary_offer_id IS NOT NULL', p.id);
    if (!sel) throw new HttpError(409, 'Choose a primary supplier in Source first.');
    const job = ctx.jobs.enqueue({ orgId: p.org_id, projectId: p.id, kind: 'build.generate', payload: { projectId: p.id, style, userId: req.auth!.userId } });
    return { jobId: job.id };
  });

  app.get('/api/projects/:id/build/versions/:v', async (req) => {
    const p = getProject(ctx, org(req), (req.params as { id: string }).id);
    const row = ctx.db.get<{ content: string; note: string; created_at: string }>('SELECT content, note, created_at FROM store_versions WHERE project_id = ? AND version = ?', p.id, Number((req.params as { v: string }).v));
    if (!row) throw new HttpError(404, 'Version not found.');
    return { ...row, content: json(row.content, {}) };
  });

  /** Save edits as a new version. Earlier versions stay untouched. */
  app.put('/api/projects/:id/build/content', async (req) => {
    const p = getProject(ctx, org(req), (req.params as { id: string }).id);
    const { content, note } = z.object({ content: StoreSchema, note: z.string().max(200).optional() }).parse(req.body);
    const row = storeRow(ctx, p.id);
    const version = saveVersion(ctx, p, content, note ?? 'Edited', 'manual', req.auth!.userId, row?.based_on ?? storeBasis(ctx, p));
    return { version, view: storeView(ctx, p) };
  });

  app.post('/api/projects/:id/build/regenerate-section', async (req) => {
    const p = getProject(ctx, org(req), (req.params as { id: string }).id);
    const { section } = z.object({ section: z.enum(STORE_SECTIONS) }).parse(req.body);
    const row = storeRow(ctx, p.id);
    if (!row?.current_version) throw new HttpError(409, 'Generate the store draft first.');
    const cur = json<StoreContent>(ctx.db.get<{ content: string }>('SELECT content FROM store_versions WHERE project_id = ? AND version = ?', p.id, row.current_version)!.content, {} as StoreContent);
    const next = regenerateSection(cur, section as StoreSection, genContext(ctx, p));
    const version = saveVersion(ctx, p, next, `Regenerated ${section}`, 'template', req.auth!.userId, row.based_on);
    return { version, view: storeView(ctx, p) };
  });

  app.post('/api/projects/:id/build/restore', async (req) => {
    const p = getProject(ctx, org(req), (req.params as { id: string }).id);
    const { version } = z.object({ version: z.number().int() }).parse(req.body);
    const row = ctx.db.get<{ content: string; based_on: string | null }>('SELECT content, based_on FROM store_versions WHERE project_id = ? AND version = ?', p.id, version);
    if (!row) throw new HttpError(404, 'Version not found.');
    const v = saveVersion(ctx, p, json<StoreContent>(row.content, {} as StoreContent), `Restored version ${version}`, 'manual', req.auth!.userId, row.based_on);
    return { version: v, view: storeView(ctx, p) };
  });

  app.post('/api/projects/:id/build/approve', async (req) => {
    const p = getProject(ctx, org(req), (req.params as { id: string }).id);
    const { version } = z.object({ version: z.number().int().nullable() }).parse(req.body);
    if (version !== null && !ctx.db.get('SELECT 1 FROM store_versions WHERE project_id = ? AND version = ?', p.id, version)) throw new HttpError(404, 'Version not found.');
    ctx.db.run('UPDATE stores SET approved_version = ?, updated_at = ? WHERE project_id = ?', version, now(), p.id);
    activity(ctx, { orgId: p.org_id, projectId: p.id, userId: req.auth!.userId, action: version === null ? 'build.approval_removed' : 'build.approved', detail: { version } });
    return storeView(ctx, p);
  });

  app.get('/api/projects/:id/build/export.csv', async (req, reply) => {
    const p = getProject(ctx, org(req), (req.params as { id: string }).id);
    const row = storeRow(ctx, p.id);
    const v = row?.approved_version ?? row?.current_version;
    if (!v) throw new HttpError(409, 'Generate the store draft first.');
    const c = json<StoreContent>(ctx.db.get<{ content: string }>('SELECT content FROM store_versions WHERE project_id = ? AND version = ?', p.id, v)!.content, {} as StoreContent);
    reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="${c.seo.handle}-shopify-products.csv"`);
    return shopifyCsv(c, c.product.priceCents);
  });

  /**
   * Push the approved version to Shopify as a DRAFT product with unpublished pages.
   * Requires: not sample, Shopify connected, an approved version, and an explicit
   * confirmation that names the store domain and version.
   */
  app.post('/api/projects/:id/build/publish', async (req) => {
    const p = getProject(ctx, org(req), (req.params as { id: string }).id);
    if (p.is_sample) throw new HttpError(403, 'Sample projects cannot be pushed to a real store.');
    const { confirmShop, version } = z.object({ confirmShop: z.string(), version: z.number().int() }).parse(req.body);
    const row = storeRow(ctx, p.id);
    if (!row?.approved_version || row.approved_version !== version) throw new HttpError(409, 'Approve this version before pushing it to Shopify.');
    const already = JSON.parse((row as { published?: string | null }).published ?? 'null') as { version?: number; shop?: string } | null;
    if (already?.version === version) throw new HttpError(409, `Version ${version} is already in ${already.shop ?? 'your store'} as a draft. Approve a new version to push again.`, 'already_published');
    const creds = providerCtx(ctx, p.org_id, 'shopify').credentials;
    if (!creds?.shop || !creds.accessToken) throw new HttpError(412, 'Connect your Shopify store first.', 'missing_credentials');
    if (confirmShop !== creds.shop) throw new HttpError(400, `Type ${creds.shop} to confirm.`);
    const content = ctx.db.get<{ content: string }>('SELECT content FROM store_versions WHERE project_id = ? AND version = ?', p.id, version)!.content;
    audit(ctx, { orgId: p.org_id, userId: req.auth!.userId, action: 'store.publish_authorized', target: p.id, meta: { shop: creds.shop, version }, ip: req.ip });
    const job = ctx.jobs.enqueue({ orgId: p.org_id, projectId: p.id, kind: 'build.publish', payload: { projectId: p.id, version, approvalHash: h(content), userId: req.auth!.userId }, idempotencyKey: `publish-store:${p.id}:${version}`, maxAttempts: 1 });
    return { jobId: job.id };
  });

  // Shopify connection ------------------------------------------------------------------
  app.post('/api/integrations/shopify/token', async (req) => {
    const { shop, accessToken } = z.object({ shop: z.string().regex(SHOP_RE, 'Use your-store.myshopify.com'), accessToken: z.string().min(10).max(500) }).parse(req.body);
    saveCredentials(ctx, org(req), 'shopify', { shop, accessToken });
    try {
      const r = await testShopify(providerCtx(ctx, org(req), 'shopify'));
      recordResult(ctx, org(req), 'shopify', true);
      return r;
    } catch (e) { recordResult(ctx, org(req), 'shopify', false, (e as Error).message); providerErrorToHttp(e); }
  });

  app.post('/api/integrations/shopify/oauth/start', async (req) => {
    if (!ctx.cfg.shopify.clientId || !ctx.cfg.shopify.clientSecret) throw new HttpError(412, 'The instance operator has not configured a Shopify app. Use a custom-app token instead.');
    const { shop } = z.object({ shop: z.string().regex(SHOP_RE, 'Use your-store.myshopify.com') }).parse(req.body);
    const state = token(16);
    const pending = instanceSetting<Record<string, { org: string; shop: string; exp: number }>>(ctx, 'shopify.oauth_state', {});
    for (const [k, v] of Object.entries(pending)) if (v.exp < Date.now()) delete pending[k];
    pending[state] = { org: org(req), shop, exp: Date.now() + 10 * 60_000 };
    setInstanceSetting(ctx, 'shopify.oauth_state', pending);
    return { url: authorizeUrl(shop, ctx.cfg.shopify.clientId, ctx.cfg.shopify.scopes, `${ctx.cfg.publicUrl}/api/integrations/shopify/oauth/callback`, state) };
  });

  app.get('/api/integrations/shopify/oauth/callback', async (req, reply) => {
    const q = req.query as Record<string, string>;
    const secret = ctx.cfg.shopify.clientSecret;
    if (!secret || !verifyCallbackHmac(q, secret)) throw new HttpError(400, 'Shopify callback signature is invalid.');
    const pending = instanceSetting<Record<string, { org: string; shop: string; exp: number }>>(ctx, 'shopify.oauth_state', {});
    const st = pending[q.state];
    if (!st || st.exp < Date.now() || st.shop !== q.shop || !req.auth || req.auth.orgId !== st.org) throw new HttpError(400, 'This Shopify authorization expired or belongs to another session. Start again.');
    delete pending[q.state];
    setInstanceSetting(ctx, 'shopify.oauth_state', pending);
    const tok = await exchangeCode({ credentials: null, fetch: ctx.fetch, now: ctx.now }, q.shop, ctx.cfg.shopify.clientId!, secret, q.code);
    saveCredentials(ctx, st.org, 'shopify', { shop: q.shop, accessToken: tok.accessToken });
    recordResult(ctx, st.org, 'shopify', true);
    audit(ctx, { orgId: st.org, userId: req.auth.userId, action: 'shopify.connected', target: q.shop });
    return reply.redirect('/integrations?connected=shopify');
  });

  app.post('/api/affiliate/click', async (req) => {
    const { program, context } = z.object({ program: z.string().max(40), context: z.string().max(40) }).parse(req.body);
    // Privacy-conscious: no user id, IP or cookie, just a count per program and context.
    ctx.db.run('INSERT INTO affiliate_clicks (program, context, at) VALUES (?, ?, ?)', program, context, now().slice(0, 10));
    return { ok: true, id: uid('clk') };
  });
}
