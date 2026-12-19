import { createHash } from 'node:crypto';
import type { AppCtx } from '../context.js';
import { now, uid, json } from '../db/db.js';
import { HttpError } from '../http/errors.js';
import { derivePipeline, nextStage, type PipelineSnapshot, type StageId } from '../core/pipeline.js';
import { canonical, type CampaignState } from '../core/campaign.js';
import { computeEconomics, type EconomicsInputs } from '../core/economics.js';
import { activity } from './audit.js';
import { checkProjectAllowance } from './billing.js';

export interface ProductIdentity {
  name: string;
  category: string | null;
  keywords: string[];
  attributes: string[];
  notes: string | null;
  groupId: string | null;
  imageUrls: string[];
  landingUrls: string[];
}

export interface ProjectRow {
  id: string; org_id: string; name: string; status: 'active' | 'archived'; is_sample: number; product: string; product_hash: string | null;
  market: string; currency: string; stage_meta: string; created_by: string | null; created_at: string; updated_at: string;
}

export const h = (v: unknown) => createHash('sha256').update(canonical(v)).digest('hex').slice(0, 24);

/** Every project read goes through here, so another tenant's id is always a 404. */
export function getProject(ctx: AppCtx, orgId: string, id: string): ProjectRow {
  const p = ctx.db.get<ProjectRow>('SELECT * FROM projects WHERE id = ? AND org_id = ?', id, orgId);
  if (!p) throw new HttpError(404, 'Project not found.');
  return p;
}

export function product(p: ProjectRow): ProductIdentity | null {
  const v = json<Partial<ProductIdentity>>(p.product, {});
  return v.name ? { category: null, keywords: [], attributes: [], notes: null, groupId: null, imageUrls: [], landingUrls: [], ...v } as ProductIdentity : null;
}

export function referenceAdIds(ctx: AppCtx, projectId: string): string[] {
  return ctx.db.all<{ ad_id: string }>(`SELECT ad_id FROM project_ads WHERE project_id = ? AND role = 'reference' ORDER BY ad_id`, projectId).map(r => r.ad_id);
}

export function computeProductHash(ctx: AppCtx, p: ProjectRow): string | null {
  const prod = product(p);
  return prod ? h({ prod: { name: prod.name, keywords: prod.keywords, attributes: prod.attributes, category: prod.category }, refs: referenceAdIds(ctx, p.id) }) : null;
}

export function touch(ctx: AppCtx, p: ProjectRow) {
  const ph = computeProductHash(ctx, getProject(ctx, p.org_id, p.id));
  ctx.db.run('UPDATE projects SET product_hash = ?, updated_at = ? WHERE id = ?', ph, now(), p.id);
}

export function selection(ctx: AppCtx, projectId: string) {
  return ctx.db.get<{ project_id: string; primary_offer_id: string | null; backup_offer_id: string | null; variant: string | null; destination: string | null; selection_hash: string | null }>('SELECT * FROM supplier_selection WHERE project_id = ?', projectId);
}

export function economicsInputs(ctx: AppCtx, projectId: string): { inputs: EconomicsInputs; basedOn: string | null } | null {
  const r = ctx.db.get<{ inputs: string; based_on: string | null }>('SELECT inputs, based_on FROM economics WHERE project_id = ?', projectId);
  return r ? { inputs: json<EconomicsInputs>(r.inputs, {} as EconomicsInputs), basedOn: r.based_on } : null;
}

/** What a store draft should be based on right now. */
export function storeBasis(ctx: AppCtx, p: ProjectRow): string | null {
  const sel = selection(ctx, p.id);
  const econ = economicsInputs(ctx, p.id);
  if (!p.product_hash || !sel?.selection_hash) return null;
  return h({ product: p.product_hash, supplier: sel.selection_hash, price: econ?.inputs.priceCents ?? null });
}

/** What a creative should be based on: product plus the brand of the current store draft. */
export function creativeBasis(ctx: AppCtx, p: ProjectRow): string | null {
  if (!p.product_hash) return null;
  const store = ctx.db.get<{ content: string }>('SELECT v.content FROM stores s JOIN store_versions v ON v.project_id = s.project_id AND v.version = COALESCE(s.approved_version, s.current_version) WHERE s.project_id = ?', p.id);
  const brand = store ? json<{ brand?: { name?: string; palette?: unknown } }>(store.content, {}).brand : null;
  return h({ product: p.product_hash, brand: brand ? { name: brand.name, palette: brand.palette } : null });
}

export function campaignBasis(ctx: AppCtx, p: ProjectRow): string {
  // Each approved creative with the exact video file that would be sent: a re-render changes the basis too.
  const approved = ctx.db.all<{ id: string; approved_version: number; video: string | null }>(`SELECT c.id, c.approved_version,
    (SELECT a.id FROM assets a WHERE a.project_id = c.project_id AND a.kind = 'creative_video' AND json_extract(a.meta, '$.creativeId') = c.id AND json_extract(a.meta, '$.version') = c.approved_version ORDER BY a.created_at DESC LIMIT 1) AS video
    FROM creatives c WHERE c.project_id = ? AND c.status = 'approved' ORDER BY c.id`, p.id);
  const econ = economicsInputs(ctx, p.id);
  const store = ctx.db.get<{ published: string | null }>('SELECT published FROM stores WHERE project_id = ?', p.id);
  const sel = selection(ctx, p.id);
  // Approved creative versions, supplier, price and store: if any of these changes, an authorized campaign must be reviewed again.
  return h({ creatives: approved, supplier: sel?.selection_hash ?? null, price: econ?.inputs.priceCents ?? null, store: json<{ url?: string }>(store?.published, {}).url ?? null });
}

export function snapshot(ctx: AppCtx, p: ProjectRow): PipelineSnapshot {
  const prod = product(p);
  const refs = referenceAdIds(ctx, p.id);
  const sel = selection(ctx, p.id);
  const econ = economicsInputs(ctx, p.id);
  const econR = econ ? computeEconomics(econ.inputs) : null;
  const econDone = econR ? econR.contributionCents !== null : false;
  const store = ctx.db.get<{ current_version: number | null; approved_version: number | null; based_on: string | null; published: string | null }>('SELECT * FROM stores WHERE project_id = ?', p.id);
  const cb = creativeBasis(ctx, p);
  const creatives = ctx.db.all<{ status: string; based_on: string | null }>('SELECT status, based_on FROM creatives WHERE project_id = ?', p.id);
  const camps = ctx.db.all<{ state: string; based_on: string | null }>('SELECT state, based_on FROM campaigns WHERE project_id = ?', p.id).map(c => ({ s: json<CampaignState>(c.state, {} as CampaignState), based: c.based_on }));
  const cbasis = campaignBasis(ctx, p);
  const jobs = ctx.db.all<{ kind: string; status: string }>(`SELECT kind, status FROM jobs j WHERE project_id = ? AND created_at = (SELECT MAX(created_at) FROM jobs WHERE project_id = j.project_id AND kind = j.kind)`, p.id);
  const stageOf: Record<string, StageId> = { 'source.search': 'source', 'build.generate': 'build', 'build.publish': 'build', 'create.analyze': 'create', 'create.concepts': 'create', 'campaign.publish': 'launch', 'discover.search': 'discover' };
  const jobState: PipelineSnapshot['jobs'] = {};
  for (const j of jobs) {
    const st = stageOf[j.kind];
    if (!st) continue;
    if (j.status === 'running' || j.status === 'queued') jobState[st] = 'running';
    else if (j.status === 'failed' && !jobState[st]) jobState[st] = 'failed';
  }
  return {
    hasProduct: !!prod, productName: prod?.name ?? null, referenceAds: refs.length, productHash: p.product_hash,
    source: { offers: ctx.db.get<{ n: number }>('SELECT COUNT(*) n FROM supplier_offers WHERE project_id = ?', p.id)!.n, primary: !!sel?.primary_offer_id, selectionHash: sel?.selection_hash ?? null, economicsComplete: econDone, economicsBasedOn: econ?.basedOn ?? null, priceCents: econ?.inputs.priceCents ?? null, currency: econ?.inputs.currency ?? null, breakEvenRoas: econR?.breakEvenRoas ?? null, assumed: !!econ && ['priceCents', 'paymentFeeBps', 'refundAllowanceBps', 'dutiesBps', 'packagingCents', 'platformFeeBps'].some(k => !econ.inputs.confirmed?.[k as keyof typeof econ.inputs.confirmed]) },
    build: { versions: store?.current_version ?? 0, approved: !!store?.approved_version, basedOn: store?.based_on ?? null, expectedBasis: storeBasis(ctx, p), published: !!store?.published },
    create: { concepts: creatives.length, approved: creatives.filter(c => c.status === 'approved').length, staleConcepts: creatives.filter(c => c.status !== 'rejected' && cb && c.based_on && c.based_on !== cb).length },
    launch: {
      campaigns: camps.length,
      ready: camps.filter(c => c.s.status === 'ready').length,
      authorized: camps.filter(c => c.s.status === 'authorized').length,
      live: camps.filter(c => ['published', 'paused', 'publishing'].includes(c.s.status)).length,
      failed: camps.filter(c => c.s.status === 'failed').length,
      staleCampaigns: camps.filter(c => !['published', 'paused', 'publishing'].includes(c.s.status) && c.based && c.based !== cbasis).length,
    },
    jobs: jobState,
  };
}

export function projectView(ctx: AppCtx, p: ProjectRow) {
  const stages = derivePipeline(snapshot(ctx, p));
  const prod = product(p);
  const thumb = prod?.imageUrls[0] ?? null;
  return {
    id: p.id, name: p.name, status: p.status, isSample: !!p.is_sample, market: p.market, currency: p.currency,
    product: prod, createdAt: p.created_at, updatedAt: p.updated_at, stages, next: nextStage(stages), thumbnail: thumb,
  };
}

export function createProject(ctx: AppCtx, o: { orgId: string; userId: string; name: string; market?: string; currency?: string; isSample?: boolean; product?: ProductIdentity | null }) {
  if (!o.isSample) checkProjectAllowance(ctx, o.orgId);
  const id = uid('prj');
  const t = now();
  const org = json<{ defaults?: { market?: string; currency?: string } }>(ctx.db.get<{ settings: string }>('SELECT settings FROM orgs WHERE id = ?', o.orgId)?.settings, {});
  ctx.db.run('INSERT INTO projects (id, org_id, name, status, is_sample, product, market, currency, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    id, o.orgId, o.name.slice(0, 120), 'active', o.isSample ? 1 : 0, JSON.stringify(o.product ?? {}), o.market ?? org.defaults?.market ?? 'US', o.currency ?? org.defaults?.currency ?? 'USD', o.userId, t, t);
  activity(ctx, { orgId: o.orgId, projectId: id, userId: o.userId, action: 'project.created', detail: { name: o.name } });
  const p = getProject(ctx, o.orgId, id);
  touch(ctx, p);
  return getProject(ctx, o.orgId, id);
}

export function exportProject(ctx: AppCtx, p: ProjectRow) {
  const q = <T>(sql: string) => ctx.db.all<T>(sql, p.id);
  return {
    format: 'commerceforge.project.v1',
    exportedAt: now(),
    project: { ...p, product: product(p), stage_meta: json(p.stage_meta, {}) },
    referenceAds: q('SELECT a.* FROM ads a JOIN project_ads pa ON pa.ad_id = a.id WHERE pa.project_id = ?'),
    supplierOffers: q('SELECT * FROM supplier_offers WHERE project_id = ?'),
    supplierSelection: q('SELECT * FROM supplier_selection WHERE project_id = ?'),
    economics: q('SELECT * FROM economics WHERE project_id = ?'),
    storeVersions: q('SELECT * FROM store_versions WHERE project_id = ?'),
    creatives: q('SELECT * FROM creatives WHERE project_id = ?'),
    creativeVersions: q('SELECT v.* FROM creative_versions v JOIN creatives c ON c.id = v.creative_id WHERE c.project_id = ?'),
    campaigns: q('SELECT * FROM campaigns WHERE project_id = ?'),
    publications: q('SELECT p.* FROM campaign_publications p JOIN campaigns c ON c.id = p.campaign_id WHERE c.project_id = ?'),
    activity: q('SELECT action, detail, at FROM activity WHERE project_id = ? ORDER BY at'),
  };
}
