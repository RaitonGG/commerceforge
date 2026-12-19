import type { FastifyInstance } from 'fastify';
import type { AppCtx } from '../context.js';
import { json, now } from '../db/db.js';
import { HttpError } from '../http/errors.js';
import { allProviderInfo } from '../providers/registry.js';
import { createProject, getProject, projectView } from '../services/projects.js';
import { searchProvider } from '../services/discover.js';
import { activity } from '../services/audit.js';
import { affiliatePrograms } from '../services/affiliate.js';
import { referralFor } from '../core/affiliate.js';

export function registerMiscRoutes(app: FastifyInstance, ctx: AppCtx) {
  const org = (req: { auth?: { orgId: string } }) => req.auth!.orgId;

  app.get('/api/health', async () => ({ ok: true, at: now() }));

  app.get('/api/providers', async () => {
    const all = allProviderInfo();
    // The fictional demo providers are listed only when demo data is on.
    return ctx.cfg.sampleMode ? all : all.filter(p => p.id !== 'sample');
  });

  /** Referral links for setup screens (self-hosting, Shopify), only when an operator configured a real link. */
  app.get('/api/referrals', async () => {
    const programs = affiliatePrograms(ctx);
    return { hosting: referralFor(programs, 'hostinger', 'self_hosting'), shopify: referralFor(programs, 'shopify', 'setup') };
  });

  app.get('/api/jobs/:id', async (req) => {
    const j = ctx.jobs.get((req.params as { id: string }).id);
    if (!j || j.org_id !== org(req)) throw new HttpError(404, 'Job not found.');
    return { id: j.id, kind: j.kind, status: j.status, progress: j.progress, error: j.error, result: json(j.result, null), attempts: j.attempts, projectId: j.project_id, createdAt: j.created_at, finishedAt: j.finished_at };
  });

  app.get('/api/jobs', async (req) => ({
    jobs: ctx.db.all<{ id: string; kind: string; status: string; progress: string | null; error: string | null; project_id: string | null; created_at: string; finished_at: string | null }>(
      'SELECT id, kind, status, progress, error, project_id, created_at, finished_at FROM jobs WHERE org_id = ? ORDER BY created_at DESC LIMIT 30', org(req)),
  }));

  app.post('/api/jobs/:id/cancel', async (req) => ({ ok: ctx.jobs.cancel((req.params as { id: string }).id, org(req)) }));
  app.post('/api/jobs/:id/retry', async (req) => {
    const j = ctx.jobs.retry((req.params as { id: string }).id, org(req));
    if (!j) throw new HttpError(409, 'Only failed or cancelled jobs can be retried.');
    return { id: j.id };
  });

  /**
   * The guided sample: one clearly labelled project with fictional ads already
   * loaded in Discover. It never touches real projects and can never publish.
   */
  app.post('/api/onboarding/sample', async (req) => {
    if (!ctx.cfg.sampleMode) throw new HttpError(403, 'Sample data is disabled on this instance.');
    const o = org(req);
    let p = ctx.db.get<{ id: string }>('SELECT id FROM projects WHERE org_id = ? AND is_sample = 1 ORDER BY created_at LIMIT 1', o);
    if (!p) {
      const created = createProject(ctx, { orgId: o, userId: req.auth!.userId, name: 'Sample: portable cooling product', isSample: true, market: 'US', currency: 'USD' });
      p = { id: created.id };
      activity(ctx, { orgId: o, projectId: p.id, userId: req.auth!.userId, action: 'onboarding.sample_created' });
    }
    if (!ctx.db.get('SELECT 1 FROM ads WHERE org_id = ? AND is_sample = 1', o)) await searchProvider(ctx, o, req.auth!.userId, 'sample', { q: '', countries: [] });
    return projectView(ctx, getProject(ctx, o, p.id));
  });

  /** Remove the sample project and sample ads. Real projects are untouched. */
  app.delete('/api/onboarding/sample', async (req) => {
    const o = org(req);
    ctx.db.tx(() => {
      ctx.db.run('DELETE FROM projects WHERE org_id = ? AND is_sample = 1', o);
      ctx.db.run('DELETE FROM ads WHERE org_id = ? AND is_sample = 1', o);
    });
    return { ok: true };
  });
}
