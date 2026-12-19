import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppCtx } from '../context.js';
import { now, json } from '../db/db.js';
import { createProject, exportProject, getProject, projectView, product, touch, type ProjectRow } from '../services/projects.js';
import { activity } from '../services/audit.js';
import { shownStatus } from '../services/connections.js';
import { checkProjectAllowance, orgPlan, usage } from '../services/billing.js';
import { HttpError } from '../http/errors.js';
import { getGroup, groupAdIds, adView, getAd, type AdRow } from '../services/discover.js';
import { tokens } from '../core/grouping.js';

const Create = z.object({ name: z.string().trim().min(1).max(120), market: z.string().regex(/^[A-Z]{2}$/).optional(), currency: z.string().regex(/^[A-Z]{3}$/).optional() });
const Update = z.object({ name: z.string().trim().min(1).max(120).optional(), market: z.string().regex(/^[A-Z]{2}$/).optional(), currency: z.string().regex(/^[A-Z]{3}$/).optional() });
const ProductPatch = z.object({
  name: z.string().trim().min(1).max(120),
  category: z.string().max(80).nullable().optional(),
  keywords: z.array(z.string().max(40)).max(20).optional(),
  attributes: z.array(z.string().max(80)).max(12).optional(),
  notes: z.string().max(2000).nullable().optional(),
});

export function registerProjectRoutes(app: FastifyInstance, ctx: AppCtx) {
  const org = (req: { auth?: { orgId: string } }) => req.auth!.orgId;

  app.get('/api/projects', async (req) => {
    const q = z.object({ status: z.enum(['active', 'archived', 'all']).default('active'), q: z.string().optional() }).parse(req.query);
    const rows = ctx.db.all<ProjectRow>(`SELECT * FROM projects WHERE org_id = ? ${q.status === 'all' ? '' : 'AND status = ?'} ORDER BY updated_at DESC`, ...(q.status === 'all' ? [org(req)] : [org(req), q.status]));
    return rows.filter(r => !q.q || r.name.toLowerCase().includes(q.q.toLowerCase())).map(r => projectView(ctx, r));
  });

  app.post('/api/projects', async (req) => {
    const body = Create.parse(req.body);
    const p = createProject(ctx, { orgId: org(req), userId: req.auth!.userId, ...body });
    return projectView(ctx, p);
  });

  app.get('/api/projects/:id', async (req) => {
    const { id } = req.params as { id: string };
    return projectView(ctx, getProject(ctx, org(req), id));
  });

  app.patch('/api/projects/:id', async (req) => {
    const { id } = req.params as { id: string };
    const p = getProject(ctx, org(req), id);
    const body = Update.parse(req.body);
    ctx.db.run('UPDATE projects SET name = COALESCE(?, name), market = COALESCE(?, market), currency = COALESCE(?, currency), updated_at = ? WHERE id = ?', body.name ?? null, body.market ?? null, body.currency ?? null, now(), p.id);
    activity(ctx, { orgId: p.org_id, projectId: p.id, userId: req.auth!.userId, action: 'project.updated', detail: body });
    return projectView(ctx, getProject(ctx, p.org_id, p.id));
  });

  app.post('/api/projects/:id/archive', async (req) => {
    const p = getProject(ctx, org(req), (req.params as { id: string }).id);
    ctx.db.run(`UPDATE projects SET status = 'archived', updated_at = ? WHERE id = ?`, now(), p.id);
    activity(ctx, { orgId: p.org_id, projectId: p.id, userId: req.auth!.userId, action: 'project.archived' });
    return projectView(ctx, getProject(ctx, p.org_id, p.id));
  });

  app.post('/api/projects/:id/unarchive', async (req) => {
    const p = getProject(ctx, org(req), (req.params as { id: string }).id);
    if (p.status === 'active') return projectView(ctx, p);
    if (!p.is_sample) checkProjectAllowance(ctx, p.org_id);
    ctx.db.run(`UPDATE projects SET status = 'active', updated_at = ? WHERE id = ?`, now(), p.id);
    activity(ctx, { orgId: p.org_id, projectId: p.id, userId: req.auth!.userId, action: 'project.restored' });
    return projectView(ctx, getProject(ctx, p.org_id, p.id));
  });

  /** Duplicate the configuration (product, references, supplier choice, economics) without generated outputs or campaigns. */
  app.post('/api/projects/:id/duplicate', async (req) => {
    const src = getProject(ctx, org(req), (req.params as { id: string }).id);
    const copy = createProject(ctx, { orgId: src.org_id, userId: req.auth!.userId, name: `${src.name} (copy)`.slice(0, 120), market: src.market, currency: src.currency, isSample: !!src.is_sample, product: product(src) });
    ctx.db.tx(() => {
      ctx.db.run(`INSERT INTO project_ads (project_id, ad_id, role, added_at) SELECT ?, ad_id, role, ? FROM project_ads WHERE project_id = ?`, copy.id, now(), src.id);
      const econ = ctx.db.get<{ inputs: string }>('SELECT inputs FROM economics WHERE project_id = ?', src.id);
      if (econ) ctx.db.run('INSERT INTO economics (project_id, inputs, based_on, updated_at) VALUES (?, ?, NULL, ?)', copy.id, econ.inputs, now());
    });
    touch(ctx, copy);
    activity(ctx, { orgId: src.org_id, projectId: copy.id, userId: req.auth!.userId, action: 'project.duplicated', detail: { from: src.id } });
    return projectView(ctx, getProject(ctx, src.org_id, copy.id));
  });

  app.delete('/api/projects/:id', async (req) => {
    const p = getProject(ctx, org(req), (req.params as { id: string }).id);
    if (req.auth!.role === 'member') throw new HttpError(403, 'Only owners and admins can delete projects.');
    const { confirm } = z.object({ confirm: z.string() }).parse(req.body ?? {});
    if (confirm !== p.name) throw new HttpError(400, 'Type the project name to confirm deletion.');
    const live = ctx.db.get<{ n: number }>(`SELECT COUNT(*) n FROM campaigns WHERE project_id = ? AND json_extract(state, '$.status') IN ('published','publishing','paused')`, p.id)!.n;
    if (live) throw new HttpError(409, 'Pause live campaigns before deleting this project.');
    ctx.db.run('DELETE FROM projects WHERE id = ?', p.id);
    activity(ctx, { orgId: p.org_id, userId: req.auth!.userId, action: 'project.deleted', detail: { name: p.name } });
    return { ok: true };
  });

  app.get('/api/projects/:id/export', async (req, reply) => {
    const p = getProject(ctx, org(req), (req.params as { id: string }).id);
    reply.header('content-disposition', `attachment; filename="${p.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.commerceforge.json"`);
    return exportProject(ctx, p);
  });

  app.get('/api/projects/:id/activity', async (req) => {
    const p = getProject(ctx, org(req), (req.params as { id: string }).id);
    return ctx.db.all<{ action: string; detail: string; at: string; name: string | null }>('SELECT a.action, a.detail, a.at, u.name FROM activity a LEFT JOIN users u ON u.id = a.user_id WHERE a.project_id = ? ORDER BY a.id DESC LIMIT 200', p.id)
      .map(r => ({ ...r, detail: json(r.detail, {}) }));
  });

  // ---- Stage 1 outputs held on the project -------------------------------------------------

  app.get('/api/projects/:id/references', async (req) => {
    const p = getProject(ctx, org(req), (req.params as { id: string }).id);
    return ctx.db.all<AdRow & { role: string }>('SELECT a.*, pa.role FROM ads a JOIN project_ads pa ON pa.ad_id = a.id WHERE pa.project_id = ? ORDER BY pa.added_at', p.id).map(r => ({ ...adView(ctx, r), role: r.role }));
  });

  app.put('/api/projects/:id/product', async (req) => {
    const p = getProject(ctx, org(req), (req.params as { id: string }).id);
    const body = ProductPatch.parse(req.body);
    const prev = product(p);
    const next = { ...(prev ?? { groupId: null, imageUrls: [], landingUrls: [] }), ...body, category: body.category ?? prev?.category ?? null, keywords: body.keywords ?? prev?.keywords ?? tokens(body.name), attributes: body.attributes ?? prev?.attributes ?? [], notes: body.notes ?? prev?.notes ?? null };
    ctx.db.run('UPDATE projects SET product = ?, updated_at = ? WHERE id = ?', JSON.stringify(next), now(), p.id);
    touch(ctx, p);
    activity(ctx, { orgId: p.org_id, projectId: p.id, userId: req.auth!.userId, action: 'discover.product_edited', detail: { name: body.name } });
    return projectView(ctx, getProject(ctx, p.org_id, p.id));
  });

  /** The moment: choose a product group; its identity and reference ads flow into the project. */
  app.post('/api/projects/:id/select-group', async (req) => {
    const p = getProject(ctx, org(req), (req.params as { id: string }).id);
    const { groupId, referenceAdIds } = z.object({ groupId: z.string(), referenceAdIds: z.array(z.string()).max(30).optional() }).parse(req.body);
    const g = getGroup(ctx, p.org_id, groupId);
    const ids = groupAdIds(ctx, g.id);
    const rows = ids.map(id => getAd(ctx, p.org_id, id));
    if (!p.is_sample && rows.some(r => r.is_sample)) throw new HttpError(400, 'Sample ads can only be used in the sample project.');
    const group = ctx.db.get<{ name: string }>('SELECT name FROM product_groups WHERE id = ?', g.id)!;
    const refs = (referenceAdIds ?? ids).filter(id => ids.includes(id));
    const images = rows.flatMap(r => json<{ url: string; type: string }[]>(r.media, []).filter(m => m.type === 'image').map(m => m.url));
    const words = tokens(group.name);
    const prev = product(p);
    const identity = {
      name: group.name, category: prev?.category ?? null, keywords: words, attributes: prev?.attributes ?? [], notes: prev?.notes ?? null,
      groupId: g.id, imageUrls: [...new Set(images)].slice(0, 12), landingUrls: [...new Set(rows.map(r => r.landing_url).filter(Boolean) as string[])].slice(0, 10),
    };
    ctx.db.tx(() => {
      ctx.db.run('UPDATE projects SET product = ?, updated_at = ? WHERE id = ?', JSON.stringify(identity), now(), p.id);
      ctx.db.run(`DELETE FROM project_ads WHERE project_id = ?`, p.id);
      for (const id of refs) ctx.db.run(`INSERT INTO project_ads (project_id, ad_id, role, added_at) VALUES (?, ?, 'reference', ?)`, p.id, id, now());
      for (const id of ids.filter(x => !refs.includes(x))) ctx.db.run(`INSERT INTO project_ads (project_id, ad_id, role, added_at) VALUES (?, ?, 'evidence', ?)`, p.id, id, now());
    });
    touch(ctx, p);
    activity(ctx, { orgId: p.org_id, projectId: p.id, userId: req.auth!.userId, action: 'discover.product_selected', detail: { group: group.name, references: refs.length } });
    return projectView(ctx, getProject(ctx, p.org_id, p.id));
  });

  app.put('/api/projects/:id/references', async (req) => {
    const p = getProject(ctx, org(req), (req.params as { id: string }).id);
    const { adIds } = z.object({ adIds: z.array(z.string()).max(30) }).parse(req.body);
    const rows = adIds.map(id => getAd(ctx, p.org_id, id));
    if (!p.is_sample && rows.some(r => r.is_sample)) throw new HttpError(400, 'Sample ads can only be used in the sample project.');
    ctx.db.tx(() => {
      ctx.db.run(`UPDATE project_ads SET role = 'evidence' WHERE project_id = ?`, p.id);
      for (const id of adIds) ctx.db.run(`INSERT INTO project_ads (project_id, ad_id, role, added_at) VALUES (?, ?, 'reference', ?) ON CONFLICT(project_id, ad_id) DO UPDATE SET role = 'reference'`, p.id, id, now());
    });
    touch(ctx, p);
    activity(ctx, { orgId: p.org_id, projectId: p.id, userId: req.auth!.userId, action: 'discover.references_updated', detail: { count: adIds.length } });
    return projectView(ctx, getProject(ctx, p.org_id, p.id));
  });

  app.get('/api/dashboard', async (req) => {
    const o = org(req);
    const projects = ctx.db.all<ProjectRow>(`SELECT * FROM projects WHERE org_id = ? AND status = 'active' ORDER BY updated_at DESC LIMIT 50`, o).map(r => projectView(ctx, r));
    const recent = ctx.db.all<{ action: string; detail: string; at: string; project_id: string | null; pname: string | null; uname: string | null }>(
      'SELECT a.action, a.detail, a.at, a.project_id, p.name pname, u.name uname FROM activity a LEFT JOIN projects p ON p.id = a.project_id LEFT JOIN users u ON u.id = a.user_id WHERE a.org_id = ? ORDER BY a.id DESC LIMIT 12', o);
    const pending = projects.flatMap(p => p.stages.filter(s => s.status === 'review' || s.stale.length).map(s => ({ projectId: p.id, projectName: p.name, stage: s.id, label: s.label, summary: s.stale[0] ?? s.summary, isSample: p.isSample })));
    const connections = ctx.db.all<{ provider: string; status: string; last_ok_at: string | null; last_error: string | null }>('SELECT provider, status, last_ok_at, last_error FROM connections WHERE org_id = ?', o).map(c => ({ ...c, status: shownStatus(c.status, c.last_error) }));
    const jobs = ctx.db.all<{ id: string; kind: string; status: string; progress: string | null; project_id: string | null; created_at: string; error: string | null }>(`SELECT id, kind, status, progress, project_id, created_at, error FROM jobs WHERE org_id = ? ORDER BY created_at DESC LIMIT 8`, o);
    const { plan, status } = orgPlan(ctx, o);
    return { projects, recent: recent.map(r => ({ ...r, detail: json(r.detail, {}) })), pending, connections, jobs, plan: { id: plan.id, name: plan.name, activeProjects: plan.activeProjects, status }, usage: usage(ctx, o), mode: ctx.cfg.mode };
  });
}
