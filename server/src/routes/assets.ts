import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { mkdirSync, writeFileSync, readFileSync, existsSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import type { AppCtx } from '../context.js';
import { now, uid, json } from '../db/db.js';
import { getProject } from '../services/projects.js';
import { HttpError } from '../http/errors.js';
import { SAMPLE_PRODUCTS } from '../providers/sample/catalog.js';
import { sampleArt } from '../providers/sample/art.js';
import { samplePhoto } from '../providers/sample/photos.js';
import { checkMediaAllowance, recordUsage } from '../services/billing.js';
import { hmacHex, safeEqual } from '../security.js';

const mediaSig = (ctx: AppCtx, id: string) => hmacHex(ctx.cfg.secretKey, `public-media:${id}`).slice(0, 32);
/** A signed, unguessable URL for one file, so an ad platform can fetch a creative. Created only by the publish job. */
export function publicMediaUrl(ctx: AppCtx, assetId: string) { return `${ctx.cfg.publicUrl}/api/public/media/${assetId}/${mediaSig(ctx, assetId)}`; }

/** Accepted uploads, identified by magic bytes rather than the client's claim. SVG is refused (script risk). */
export function sniff(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (buf.toString('ascii', 0, 6) === 'GIF87a' || buf.toString('ascii', 0, 6) === 'GIF89a') return 'image/gif';
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'video/webm';
  if (buf.toString('ascii', 4, 8) === 'ftyp') return 'video/mp4';
  return null;
}

const KINDS = ['product_image', 'brand_asset', 'reference_asset', 'creative_video', 'creative_image', 'other'] as const;
const ORIGINS = ['uploaded_owned', 'uploaded_licensed', 'supplier_provided', 'generated_in_app', 'sample'] as const;
const ORIGIN_LABEL: Record<(typeof ORIGINS)[number], string> = {
  uploaded_owned: 'Uploaded — created by you', uploaded_licensed: 'Uploaded — licensed', supplier_provided: 'Provided by supplier', generated_in_app: 'Rendered in CommerceForge', sample: 'Sample illustration',
};

export function registerAssetRoutes(app: FastifyInstance, ctx: AppCtx) {
  const org = (req: { auth?: { orgId: string } }) => req.auth!.orgId;
  for (const type of ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'video/webm', 'video/mp4', 'application/octet-stream']) {
    app.addContentTypeParser(type, { parseAs: 'buffer', bodyLimit: 80 * 1024 * 1024 }, (_req, body, done) => done(null, body));
  }

  app.get('/api/sample-media/:slug/:variant', async (req, reply) => {
    const { slug, variant } = req.params as { slug: string; variant: string };
    const q = req.query as { w?: string; h?: string };
    const p = SAMPLE_PRODUCTS.find(x => x.slug === slug);
    if (!p) throw new HttpError(404, 'Not found');
    const photo = samplePhoto(slug, variant);
    if (photo) {
      reply.header('content-type', photo.mime).header('cache-control', 'public, max-age=86400');
      return photo.bytes;
    }
    const idx = Number(variant);
    const bg = Number.isInteger(idx) && p.ads[idx] ? p.ads[idx].bg : variant.startsWith('offer-') ? '#F3F1EC' : ['#EEF1F4', '#F4EEE8', '#EEF3EC', '#F1EDF5'][variant.length % 4];
    const w = Math.min(1080, Math.max(100, Number(q.w) || 400)), hgt = Math.min(1920, Math.max(100, Number(q.h) || 400));
    reply.header('content-type', 'image/svg+xml').header('cache-control', 'public, max-age=86400').header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'");
    return sampleArt(p.art, bg, { w, h: hgt });
  });

  app.get('/api/public/media/:id/:sig', async (req, reply) => {
    const { id, sig } = req.params as { id: string; sig: string };
    if (!safeEqual(sig, mediaSig(ctx, id))) throw new HttpError(404, 'Not found');
    const a = ctx.db.get<{ path: string; mime: string }>('SELECT path, mime FROM assets WHERE id = ?', id);
    if (!a || !existsSync(a.path)) throw new HttpError(404, 'Not found');
    reply.header('content-type', a.mime).header('x-content-type-options', 'nosniff').header('cache-control', 'public, max-age=3600');
    return readFileSync(a.path);
  });

  app.post('/api/assets', async (req) => {
    const q = z.object({
      projectId: z.string().optional(), kind: z.enum(KINDS), name: z.string().trim().min(1).max(160),
      origin: z.enum(ORIGINS), license: z.string().trim().min(2).max(300),
      creativeId: z.string().optional(), version: z.coerce.number().int().optional(), aspect: z.string().max(10).optional(), durationS: z.coerce.number().optional(),
    }).parse(req.query);
    const body = req.body as Buffer;
    if (!Buffer.isBuffer(body) || !body.length) throw new HttpError(400, 'Send the file as the request body.');
    const mime = sniff(body);
    if (!mime) throw new HttpError(415, 'Upload PNG, JPEG, WebP, GIF, WebM or MP4 files.');
    if (q.kind === 'creative_video' && !mime.startsWith('video/')) throw new HttpError(400, 'Creative videos must be WebM or MP4.');
    const o = org(req);
    if (q.projectId) getProject(ctx, o, q.projectId);
    if (q.kind === 'creative_video') { checkMediaAllowance(ctx, o); recordUsage(ctx, o, 'media_render', 1); }
    const id = uid('ast');
    const dir = resolve(ctx.cfg.dataDir, 'assets', o);
    mkdirSync(dir, { recursive: true });
    const path = resolve(dir, id);
    writeFileSync(path, body, { mode: 0o600 });
    const meta = q.kind === 'creative_video' ? { creativeId: q.creativeId, version: q.version, aspect: q.aspect, durationS: q.durationS } : {};
    ctx.db.run('INSERT INTO assets (id, org_id, project_id, kind, name, mime, bytes, path, origin, license, meta, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
      id, o, q.projectId ?? null, q.kind, q.name, mime, body.length, path, q.origin, q.license, JSON.stringify(meta), now());
    return { id, url: `/api/assets/${id}/file`, mime, bytes: body.length };
  });

  app.get('/api/assets', async (req) => {
    const q = req.query as { projectId?: string; kind?: string };
    const o = org(req);
    const rows = ctx.db.all<{ id: string; project_id: string | null; kind: string; name: string; mime: string; bytes: number; origin: string; license: string; meta: string; created_at: string; pname: string | null }>(
      `SELECT a.*, p.name pname FROM assets a LEFT JOIN projects p ON p.id = a.project_id WHERE a.org_id = ? ${q.projectId ? 'AND a.project_id = ?' : ''} ${q.kind ? 'AND a.kind = ?' : ''} ORDER BY a.created_at DESC LIMIT 500`,
      ...[o, ...(q.projectId ? [q.projectId] : []), ...(q.kind ? [q.kind] : [])]);
    const files = rows.map(r => ({ id: r.id, projectId: r.project_id, projectName: r.pname, kind: r.kind, name: r.name, mime: r.mime, bytes: r.bytes, origin: r.origin, originLabel: ORIGIN_LABEL[r.origin as keyof typeof ORIGIN_LABEL] ?? r.origin, license: r.license, meta: json(r.meta, {}), createdAt: r.created_at, url: `/api/assets/${r.id}/file` }));
    // Generated store/creative imagery referenced by projects (supplier and sample images) is listed with its origin too.
    const offers = ctx.db.all<{ data: string; is_sample: number; project_id: string; pname: string }>(`SELECT o.data, o.is_sample, o.project_id, p.name pname FROM supplier_offers o JOIN supplier_selection s ON s.primary_offer_id = o.id JOIN projects p ON p.id = o.project_id WHERE o.org_id = ? ${q.projectId ? 'AND o.project_id = ?' : ''}`, ...[o, ...(q.projectId ? [q.projectId] : [])]);
    const linked = offers.map(r => { const d = json<{ imageUrl?: string; supplierName?: string; title?: string }>(r.data, {}); return d.imageUrl ? { id: `offer:${r.project_id}`, projectId: r.project_id, projectName: r.pname, kind: 'product_image', name: d.title ?? 'Supplier image', mime: 'image/*', bytes: null, origin: r.is_sample ? 'sample' : 'supplier_provided', originLabel: r.is_sample ? 'Sample illustration' : `Supplier listing — ${d.supplierName ?? 'supplier'}`, license: r.is_sample ? 'Fictional sample art' : 'Confirm reuse rights with the supplier', meta: {}, createdAt: null, url: d.imageUrl } : null; }).filter(Boolean);
    return { files, linked };
  });

  app.get('/api/assets/:id/file', async (req, reply) => {
    const a = ctx.db.get<{ path: string; mime: string; name: string }>('SELECT path, mime, name FROM assets WHERE id = ? AND org_id = ?', (req.params as { id: string }).id, org(req));
    if (!a || !existsSync(a.path)) throw new HttpError(404, 'File not found.');
    const download = (req.query as { download?: string }).download === '1';
    reply.header('content-type', a.mime).header('x-content-type-options', 'nosniff').header('content-security-policy', "default-src 'none'; sandbox")
      .header('cache-control', 'private, max-age=3600')
      .header('content-disposition', `${download ? 'attachment' : 'inline'}; filename="${a.name.replace(/[^a-z0-9._-]+/gi, '_')}"`);
    return readFileSync(a.path);
  });

  app.delete('/api/assets/:id', async (req) => {
    const a = ctx.db.get<{ id: string; path: string }>('SELECT id, path FROM assets WHERE id = ? AND org_id = ?', (req.params as { id: string }).id, org(req));
    if (!a) throw new HttpError(404, 'File not found.');
    ctx.db.run('DELETE FROM assets WHERE id = ?', a.id);
    try { unlinkSync(a.path); } catch { /* already gone */ }
    return { ok: true };
  });
}
