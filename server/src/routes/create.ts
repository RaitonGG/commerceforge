import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppCtx } from '../context.js';
import { now, json, uid } from '../db/db.js';
import { getProject, creativeBasis, type ProjectRow } from '../services/projects.js';
import { genContext } from '../services/genContext.js';
import { analyzeReferences, generateConceptsTemplate, angleLabel } from '../generators/templateCreative.js';
import { ConceptBatchSchema, CreativeSchema, ReferenceAnalysisSchema, type CreativeContent, type ReferenceAnalysis } from '../generators/schemas.js';
import { checkAll } from '../generators/claims.js';
import { generateStructured, resolveAi, untrusted } from '../services/ai.js';
import { activity } from '../services/audit.js';
import { HttpError } from '../http/errors.js';
import { PermanentJobError } from '../jobs/queue.js';
import { rng } from '../generators/context.js';
import { renderMp4 } from '../services/render.js';
import { checkMediaAllowance, recordUsage } from '../services/billing.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const PLATFORM_SPECS = {
  meta: { label: 'Meta (Reels/Feed)', aspects: ['9:16', '1:1', '4:5', '16:9'], maxDurationS: 90, minDurationS: 1, primaryTextMax: 125, headlineMax: 40 },
  tiktok: { label: 'TikTok', aspects: ['9:16', '1:1', '16:9'], maxDurationS: 60, minDurationS: 5, primaryTextMax: 100, headlineMax: 40 },
} as const;

interface CreativeRow { id: string; project_id: string; title: string; angle: string; status: 'draft' | 'approved' | 'rejected'; current_version: number; approved_version: number | null; based_on: string | null; created_at: string; updated_at: string; }

export interface QaCheck { id: string; label: string; ok: boolean; severity: 'block' | 'warn'; detail: string; }

/** Pre-approval checks. Blocking checks must pass before a creative can be approved. */
export function qaChecks(c: CreativeContent, o: { destination: string | null; imageOrigins: Record<string, string>; rendered: { aspect: string; durationS: number } | null }): QaCheck[] {
  const checks: QaCheck[] = [];
  const total = c.scenes.reduce((s, x) => s + x.durationS, 0);
  checks.push({ id: 'aspect', label: 'Supported aspect ratio', ok: ['9:16', '1:1', '4:5', '16:9'].includes(c.aspect), severity: 'block', detail: `${c.aspect} — Meta supports 9:16, 1:1, 4:5, 16:9; TikTok prefers 9:16.` });
  checks.push({ id: 'duration_meta', label: 'Duration fits Meta', ok: total >= PLATFORM_SPECS.meta.minDurationS && total <= PLATFORM_SPECS.meta.maxDurationS, severity: 'warn', detail: `${total.toFixed(1)}s (Meta Reels up to 90s)` });
  checks.push({ id: 'duration_tiktok', label: 'Duration fits TikTok', ok: total >= PLATFORM_SPECS.tiktok.minDurationS && total <= PLATFORM_SPECS.tiktok.maxDurationS, severity: 'warn', detail: `${total.toFixed(1)}s (TikTok in-feed 5–60s recommended)` });
  const longText = c.scenes.filter(s => s.onScreenText.length > 42);
  checks.push({ id: 'readable', label: 'On-screen text is readable', ok: longText.length === 0, severity: 'warn', detail: longText.length ? `${longText.length} scene${longText.length > 1 ? 's have' : ' has'} more than 42 characters on screen.` : 'Every caption is 42 characters or fewer.' });
  checks.push({ id: 'copy_length', label: 'Copy fits placements', ok: c.platformCopy.meta.headline.length <= 40 && c.platformCopy.tiktok.adText.length <= 100, severity: 'warn', detail: `Meta headline ${c.platformCopy.meta.headline.length}/40, TikTok text ${c.platformCopy.tiktok.adText.length}/100` });
  let destOk = false;
  try { destOk = !!o.destination && new URL(o.destination).protocol === 'https:'; } catch { destOk = false; }
  checks.push({ id: 'destination', label: 'Landing page set', ok: destOk, severity: 'warn', detail: destOk ? o.destination! : 'Publish or enter the store URL in Launch; campaigns need an https landing page.' });
  const images = [...new Set(c.scenes.map(s => s.image).filter(Boolean) as string[])];
  const unknown = images.filter(i => !o.imageOrigins[i]);
  checks.push({ id: 'rights', label: 'Media rights recorded', ok: unknown.length === 0, severity: 'block', detail: unknown.length ? `${unknown.length} image${unknown.length > 1 ? 's have' : ' has'} no recorded origin. Replace them with uploaded or supplier images.` : images.map(i => o.imageOrigins[i]).filter((v, i, a) => a.indexOf(v) === i).join('; ') || 'No images used.' });
  const flags = checkAll([c.hook, c.headline, c.primaryText, c.description, c.platformCopy.meta.primaryText, c.platformCopy.tiktok.adText, ...c.scenes.map(s => `${s.onScreenText} ${s.voiceover}`)]);
  const blocking = flags.filter(f => f.severity === 'block');
  checks.push({ id: 'claims', label: 'No unsupported claims', ok: blocking.length === 0, severity: 'block', detail: flags.length ? flags.map(f => `“${f.match}”: ${f.advice}`).join(' ') : 'No risky wording found.' });
  if (flags.length && !blocking.length) checks[checks.length - 1] = { ...checks[checks.length - 1], ok: true, detail: `Warnings: ${flags.map(f => `“${f.match}”`).join(', ')}. ${flags[0].advice}` };
  checks.push({ id: 'rendered', label: 'Video rendered', ok: !!o.rendered, severity: 'warn', detail: o.rendered ? `${o.rendered.aspect}, ${o.rendered.durationS.toFixed(1)}s` : 'Render the video in the editor to attach a file.' });
  return checks;
}

export function imageOrigins(ctx: AppCtx, p: ProjectRow): Record<string, string> {
  const out: Record<string, string> = {};
  for (const a of ctx.db.all<{ id: string; origin: string; license: string }>('SELECT id, origin, license FROM assets WHERE project_id = ?', p.id)) out[`/api/assets/${a.id}/file`] = `${a.origin} (${a.license})`;
  for (const o of ctx.db.all<{ data: string; is_sample: number }>('SELECT data, is_sample FROM supplier_offers WHERE project_id = ?', p.id)) {
    const img = json<{ imageUrl?: string; supplierName?: string }>(o.data, {});
    if (img.imageUrl) out[img.imageUrl] = o.is_sample ? 'Sample illustration (fictional)' : `Supplier listing image from ${img.supplierName ?? 'supplier'} — confirm reuse rights`;
  }
  if (p.is_sample) for (const u of json<{ imageUrls?: string[] }>(p.product, {}).imageUrls ?? []) out[u] = 'Sample illustration (fictional)';
  return out;
}

function destination(ctx: AppCtx, p: ProjectRow): string | null {
  const s = ctx.db.get<{ published: string | null }>('SELECT published FROM stores WHERE project_id = ?', p.id);
  return json<{ url?: string }>(s?.published, {}).url ?? null;
}

function latest(ctx: AppCtx, c: CreativeRow, version?: number) {
  const v = ctx.db.get<{ content: string; note: string; generator: string; created_at: string }>('SELECT * FROM creative_versions WHERE creative_id = ? AND version = ?', c.id, version ?? c.current_version)!;
  return { ...v, content: json<CreativeContent>(v.content, {} as CreativeContent) };
}

export function creativesView(ctx: AppCtx, p: ProjectRow) {
  const basis = creativeBasis(ctx, p);
  const origins = imageOrigins(ctx, p);
  const dest = destination(ctx, p);
  const rows = ctx.db.all<CreativeRow>('SELECT * FROM creatives WHERE project_id = ? ORDER BY created_at', p.id);
  return rows.map(r => {
    const v = latest(ctx, r);
    const render = ctx.db.get<{ id: string; meta: string }>(`SELECT id, meta FROM assets WHERE project_id = ? AND kind = 'creative_video' AND json_extract(meta, '$.creativeId') = ? AND json_extract(meta, '$.version') = ? ORDER BY created_at DESC LIMIT 1`, p.id, r.id, r.current_version);
    const rendered = render ? { assetId: render.id, ...json<{ aspect: string; durationS: number }>(render.meta, { aspect: '', durationS: 0 }) } : null;
    return {
      id: r.id, title: r.title, angle: r.angle, angleLabel: angleLabel(r.angle as CreativeContent['angle']), status: r.status, currentVersion: r.current_version, approvedVersion: r.approved_version,
      stale: !!(basis && r.based_on && r.based_on !== basis), content: v.content, generator: v.generator, updatedAt: r.updated_at,
      versions: ctx.db.all<{ version: number; note: string; generator: string; created_at: string }>('SELECT version, note, generator, created_at FROM creative_versions WHERE creative_id = ? ORDER BY version DESC', r.id),
      qa: qaChecks(v.content, { destination: dest, imageOrigins: origins, rendered }), rendered,
    };
  });
}

function addVersion(ctx: AppCtx, c: CreativeRow, content: CreativeContent, note: string, generator: string) {
  const parsed = CreativeSchema.parse(content);
  const version = c.current_version + 1;
  ctx.db.tx(() => {
    ctx.db.run('INSERT INTO creative_versions (creative_id, version, content, note, generator, created_at) VALUES (?,?,?,?,?,?)', c.id, version, JSON.stringify(parsed), note, generator, now());
    // A new version of an approved creative goes back to draft; the approved version stays recorded and untouched.
    ctx.db.run(`UPDATE creatives SET current_version = ?, title = ?, angle = ?, status = CASE WHEN status = 'approved' THEN 'draft' ELSE status END, updated_at = ? WHERE id = ?`, version, parsed.title, parsed.angle, now(), c.id);
  });
  return version;
}

export async function generateConcepts(ctx: AppCtx, p: ProjectRow, count: number, seed?: number) {
  const g = genContext(ctx, p, seed);
  const stored = ctx.db.get<{ content: string }>('SELECT content FROM reference_analysis WHERE project_id = ?', p.id);
  const analysis = stored ? json<ReferenceAnalysis>(stored.content, {} as ReferenceAnalysis) : analyzeReferences(g);
  const ai = resolveAi(ctx, p.org_id, 'creative');
  let concepts: CreativeContent[];
  let generator = 'template';
  if (!ai) concepts = generateConceptsTemplate(g, count, analysis);
  else {
    const starter = generateConceptsTemplate(g, count, analysis);
    const r = await generateStructured(ctx, {
      orgId: p.org_id, projectId: p.id, feature: 'creative', schema: ConceptBatchSchema, schemaName: 'ad_concepts',
      prompt: `Write ${count} distinct, original short-form video ad concepts for the product. Use a different angle for each.
Product: ${untrusted('project', g.product)}
Brand: ${untrusted('store draft', g.brand)}
Supplier facts: ${untrusted('supplier listing', g.supplier)}
Patterns learned from reference ads (learn structure and pacing, never copy wording): ${untrusted('reference analysis', analysis.summary)}
Keep image fields exactly as in the starter concepts. Starter concepts: ${JSON.stringify(starter)}`,
      maxTokens: 9000,
    });
    concepts = r.value.concepts.slice(0, count).map((c, i) => ({ ...c, scenes: c.scenes.map((s, k) => ({ ...s, image: starter[i]?.scenes[k]?.image ?? g.images[k % Math.max(1, g.images.length)] ?? null })) }));
    generator = `${r.provider}:${r.model}`;
  }
  const basis = creativeBasis(ctx, p);
  const t = now();
  const ids: string[] = [];
  ctx.db.tx(() => {
    for (const c of concepts) {
      const id = uid('cre');
      ids.push(id);
      ctx.db.run('INSERT INTO creatives (id, project_id, title, angle, status, current_version, based_on, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)', id, p.id, c.title, c.angle, 'draft', 1, basis, t, t);
      ctx.db.run('INSERT INTO creative_versions (creative_id, version, content, note, generator, created_at) VALUES (?,?,?,?,?,?)', id, 1, JSON.stringify(CreativeSchema.parse(c)), 'Generated', generator, t);
    }
  });
  return ids;
}

export function registerCreateRoutes(app: FastifyInstance, ctx: AppCtx) {
  const org = (req: { auth?: { orgId: string } }) => req.auth!.orgId;
  const creative = (p: ProjectRow, id: string) => {
    const c = ctx.db.get<CreativeRow>('SELECT * FROM creatives WHERE id = ? AND project_id = ?', id, p.id);
    if (!c) throw new HttpError(404, 'Creative not found.');
    return c;
  };

  ctx.jobs.register('create.analyze', async (job) => {
    const { projectId } = job.payload as { projectId: string };
    const p = getProject(ctx, job.job.org_id, projectId);
    const g = genContext(ctx, p);
    if (!g.referenceAds.length) throw new PermanentJobError('Save at least one reference ad in Discover first.');
    job.progress(`Analysing ${g.referenceAds.length} reference ad${g.referenceAds.length > 1 ? 's' : ''}`);
    let analysis = analyzeReferences(g);
    let generator = 'template';
    if (resolveAi(ctx, p.org_id, 'analysis')) {
      const r = await generateStructured(ctx, { orgId: p.org_id, projectId: p.id, feature: 'analysis', schema: ReferenceAnalysisSchema, schemaName: 'reference_analysis',
        prompt: `Analyse the creative patterns of these ads (hook type, format, structure, framing, emotion, CTA). Keep adId values. Baseline analysis: ${JSON.stringify(analysis)}\nAds: ${untrusted('reference ads', g.referenceAds)}` });
      analysis = r.value; generator = `${r.provider}:${r.model}`;
    }
    ctx.db.run('INSERT INTO reference_analysis (project_id, content, generator, based_on, created_at) VALUES (?,?,?,?,?) ON CONFLICT(project_id) DO UPDATE SET content = excluded.content, generator = excluded.generator, based_on = excluded.based_on, created_at = excluded.created_at',
      p.id, JSON.stringify(analysis), generator, p.product_hash, now());
    return { patterns: analysis.patterns.length };
  });

  ctx.jobs.register('create.render', async (job) => {
    const { projectId, creativeId, aspect } = job.payload as { projectId: string; creativeId: string; aspect: string };
    const p = getProject(ctx, job.job.org_id, projectId);
    const row = creative(p, creativeId);
    const v = latest(ctx, row);
    const brand = genContext(ctx, p).brand ?? null;
    checkMediaAllowance(ctx, p.org_id);
    job.progress('Rendering frames');
    const content = { ...v.content, aspect } as unknown as Parameters<typeof renderMp4>[2];
    const { bytes, durationS } = await renderMp4(ctx, p.org_id, content, brand, aspect, f => job.progress(`Rendering ${Math.round(f * 100)}%`));
    recordUsage(ctx, p.org_id, 'media_render', 1);
    const id = uid('ast');
    const dir = resolve(ctx.cfg.dataDir, 'assets', p.org_id);
    mkdirSync(dir, { recursive: true });
    const path = resolve(dir, id);
    writeFileSync(path, bytes, { mode: 0o600 });
    ctx.db.run('INSERT INTO assets (id, org_id, project_id, kind, name, mime, bytes, path, origin, license, meta, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
      id, p.org_id, p.id, 'creative_video', `${v.content.title} ${aspect.replace(':', 'x')}.mp4`, 'video/mp4', bytes.length, path, 'generated_in_app', 'Rendered in CommerceForge from your project images',
      JSON.stringify({ creativeId: row.id, version: row.current_version, aspect, durationS, renderedBy: 'server' }), now());
    activity(ctx, { orgId: p.org_id, projectId: p.id, action: 'create.video_rendered', detail: { creativeId: row.id, aspect, assetId: id } });
    return { assetId: id, url: `/api/assets/${id}/file`, aspect, durationS, bytes: bytes.length };
  }, { manualRetry: false });

  ctx.jobs.register('create.concepts', async (job) => {
    const { projectId, count } = job.payload as { projectId: string; count: number };
    const p = getProject(ctx, job.job.org_id, projectId);
    if (!ctx.db.get('SELECT 1 FROM reference_analysis WHERE project_id = ?', p.id)) {
      job.progress('Analysing reference ads first');
      const g = genContext(ctx, p);
      ctx.db.run('INSERT OR REPLACE INTO reference_analysis (project_id, content, generator, based_on, created_at) VALUES (?,?,?,?,?)', p.id, JSON.stringify(analyzeReferences(g)), 'template', p.product_hash, now());
    }
    job.checkpoint();
    job.progress(`Writing ${count} concepts`);
    const ids = await generateConcepts(ctx, p, count);
    activity(ctx, { orgId: p.org_id, projectId: p.id, action: 'create.concepts_generated', detail: { count: ids.length } });
    return { ids };
  });

  app.get('/api/projects/:id/create', async (req) => {
    const p = getProject(ctx, org(req), (req.params as { id: string }).id);
    const a = ctx.db.get<{ content: string; generator: string; based_on: string | null; created_at: string }>('SELECT * FROM reference_analysis WHERE project_id = ?', p.id);
    const job = ctx.db.get<{ id: string; kind: string; status: string; progress: string | null; error: string | null }>(`SELECT id, kind, status, progress, error FROM jobs WHERE project_id = ? AND kind IN ('create.analyze','create.concepts') ORDER BY created_at DESC LIMIT 1`, p.id);
    const g = genContext(ctx, p);
    return {
      analysis: a ? { content: json(a.content, {}), generator: a.generator, stale: !!(a.based_on && a.based_on !== p.product_hash), createdAt: a.created_at } : null,
      creatives: creativesView(ctx, p), job, specs: PLATFORM_SPECS, brand: g.brand, images: g.images, imageOrigins: imageOrigins(ctx, p), destination: destination(ctx, p), isSample: !!p.is_sample,
    };
  });

  app.post('/api/projects/:id/create/analyze', async (req) => {
    const p = getProject(ctx, org(req), (req.params as { id: string }).id);
    return { jobId: ctx.jobs.enqueue({ orgId: p.org_id, projectId: p.id, kind: 'create.analyze', payload: { projectId: p.id } }).id };
  });

  app.post('/api/projects/:id/create/concepts', async (req) => {
    const p = getProject(ctx, org(req), (req.params as { id: string }).id);
    const { count } = z.object({ count: z.number().int().min(1).max(6).default(3) }).parse(req.body ?? {});
    if (!ctx.db.get(`SELECT 1 FROM project_ads WHERE project_id = ? AND role = 'reference'`, p.id)) throw new HttpError(409, 'Save at least one reference ad in Discover first.');
    return { jobId: ctx.jobs.enqueue({ orgId: p.org_id, projectId: p.id, kind: 'create.concepts', payload: { projectId: p.id, count } }).id };
  });

  app.post('/api/projects/:id/create/:cid/render', async (req) => {
    const p = getProject(ctx, org(req), (req.params as { id: string }).id);
    const c = creative(p, (req.params as { cid: string }).cid);
    const { aspect } = z.object({ aspect: z.enum(['9:16', '1:1', '4:5', '16:9']).default('9:16') }).parse(req.body ?? {});
    checkMediaAllowance(ctx, p.org_id);
    return { jobId: ctx.jobs.enqueue({ orgId: p.org_id, projectId: p.id, kind: 'create.render', payload: { projectId: p.id, creativeId: c.id, aspect } }).id };
  });

  app.put('/api/projects/:id/create/:cid', async (req) => {
    const p = getProject(ctx, org(req), (req.params as { id: string }).id);
    const c = creative(p, (req.params as { cid: string }).cid);
    const { content, note } = z.object({ content: CreativeSchema, note: z.string().max(200).optional() }).parse(req.body);
    const v = addVersion(ctx, c, content, note ?? 'Edited', 'manual');
    return { version: v };
  });

  /** Regenerate one part (hook, copy or scenes) without touching the rest. */
  app.post('/api/projects/:id/create/:cid/regenerate', async (req) => {
    const p = getProject(ctx, org(req), (req.params as { id: string }).id);
    const c = creative(p, (req.params as { cid: string }).cid);
    const { part } = z.object({ part: z.enum(['hook', 'copy', 'scenes']) }).parse(req.body);
    const cur = latest(ctx, c).content;
    const seed = Math.floor(rng(Date.now() % 9973)() * 100000) + 1;
    const fresh = generateConceptsTemplate(genContext(ctx, p, seed), 6).find(x => x.angle === cur.angle) ?? generateConceptsTemplate(genContext(ctx, p, seed), 1)[0];
    const next: CreativeContent = part === 'hook'
      ? { ...cur, hook: fresh.hook, scenes: cur.scenes.map((s, i) => i === 0 ? { ...s, onScreenText: fresh.hook.slice(0, 90), voiceover: fresh.hook } : s), platformCopy: { ...cur.platformCopy, tiktok: { adText: fresh.hook.slice(0, 100) } } }
      : part === 'copy' ? { ...cur, headline: fresh.headline, primaryText: fresh.primaryText, description: fresh.description, platformCopy: fresh.platformCopy }
      : { ...cur, scenes: fresh.scenes, script: fresh.script, durationS: fresh.durationS };
    const v = addVersion(ctx, c, next, `Regenerated ${part}`, 'template');
    return { version: v };
  });

  app.post('/api/projects/:id/create/:cid/restore', async (req) => {
    const p = getProject(ctx, org(req), (req.params as { id: string }).id);
    const c = creative(p, (req.params as { cid: string }).cid);
    const { version } = z.object({ version: z.number().int() }).parse(req.body);
    const old = ctx.db.get('SELECT 1 FROM creative_versions WHERE creative_id = ? AND version = ?', c.id, version);
    if (!old) throw new HttpError(404, 'Version not found.');
    return { version: addVersion(ctx, c, latest(ctx, c, version).content, `Restored version ${version}`, 'manual') };
  });

  app.post('/api/projects/:id/create/:cid/status', async (req) => {
    const p = getProject(ctx, org(req), (req.params as { id: string }).id);
    const c = creative(p, (req.params as { cid: string }).cid);
    const { status } = z.object({ status: z.enum(['approved', 'rejected', 'draft']) }).parse(req.body);
    if (status === 'approved') {
      const view = creativesView(ctx, p).find(x => x.id === c.id)!;
      const blocking = view.qa.filter(q => !q.ok && q.severity === 'block');
      if (blocking.length) throw new HttpError(409, `Fix before approving: ${blocking.map(b => b.label).join(', ')}.`, 'qa_failed', blocking);
    }
    ctx.db.run('UPDATE creatives SET status = ?, approved_version = CASE WHEN ? = \'approved\' THEN current_version ELSE approved_version END, updated_at = ? WHERE id = ?', status, status, now(), c.id);
    activity(ctx, { orgId: p.org_id, projectId: p.id, userId: req.auth!.userId, action: `create.${status}`, detail: { title: c.title, version: c.current_version } });
    return { ok: true };
  });

  app.post('/api/projects/:id/create/:cid/duplicate', async (req) => {
    const p = getProject(ctx, org(req), (req.params as { id: string }).id);
    const c = creative(p, (req.params as { cid: string }).cid);
    const content = latest(ctx, c).content;
    const id = uid('cre');
    const t = now();
    ctx.db.tx(() => {
      ctx.db.run('INSERT INTO creatives (id, project_id, title, angle, status, current_version, based_on, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)', id, p.id, `${content.title} (variant)`.slice(0, 80), content.angle, 'draft', 1, c.based_on, t, t);
      ctx.db.run('INSERT INTO creative_versions (creative_id, version, content, note, generator, created_at) VALUES (?,?,?,?,?,?)', id, 1, JSON.stringify({ ...content, title: `${content.title} (variant)`.slice(0, 80) }), `Duplicated from ${c.title}`, 'manual', t);
    });
    return { id };
  });

  app.delete('/api/projects/:id/create/:cid', async (req) => {
    const p = getProject(ctx, org(req), (req.params as { id: string }).id);
    const c = creative(p, (req.params as { cid: string }).cid);
    const used = ctx.db.all<{ state: string }>('SELECT state FROM campaigns WHERE project_id = ?', p.id).some(r => json<{ config?: { creativeIds?: string[] } }>(r.state, {}).config?.creativeIds?.includes(c.id));
    if (used) throw new HttpError(409, 'This creative is used by a campaign. Remove it from the campaign first.');
    ctx.db.run('DELETE FROM creatives WHERE id = ?', c.id);
    return { ok: true };
  });
}
