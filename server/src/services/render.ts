/**
 * Server-side video rendering: draws a creative with the same code the browser
 * preview uses (shared/composerDraw.ts) and encodes it to MP4 (H.264) with ffmpeg.
 * Used by the API and by agents over MCP, so a video can be made without a browser.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, unlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import type { AppCtx } from '../context.js';
import { drawFrame, totalDuration, SIZES, type BrandLike, type CreativeLike, type ImageLike } from '../shared/composerDraw.js';
import { SAMPLE_PRODUCTS } from '../providers/sample/catalog.js';
import { sampleArt } from '../providers/sample/art.js';
import { samplePhoto } from '../providers/sample/photos.js';
import { safeFetch } from '../security.js';
import { HttpError } from '../http/errors.js';

const FPS = 30;
const require_ = createRequire(import.meta.url);

type CanvasMod = typeof import('@napi-rs/canvas');
let canvasMod: CanvasMod | null = null;
let fontsReady = false;

export async function canvas(): Promise<CanvasMod> {
  if (!canvasMod) {
    try { canvasMod = await import('@napi-rs/canvas'); }
    catch { throw new HttpError(501, 'Server-side rendering is not available on this server: the canvas library failed to load.', 'render_unavailable'); }
  }
  if (!fontsReady) {
    fontsReady = true;
    try {
      const dir = resolve(dirname(require_.resolve('@fontsource-variable/inter/package.json')), 'files');
      // One file only: registering the latin-ext subset under the same name hides the basic Latin glyphs.
      canvasMod.GlobalFonts.registerFromPath(resolve(dir, 'inter-latin-wght-normal.woff2'), 'Inter');
    } catch { /* system sans-serif is used instead */ }
  }
  return canvasMod;
}

export const ffmpegPath = () => process.env.FFMPEG_PATH || 'ffmpeg';

/** True when ffmpeg answers -version. */
export function ffmpegAvailable(): Promise<boolean> {
  return new Promise(res => {
    try {
      const p = spawn(ffmpegPath(), ['-version'], { stdio: 'ignore' });
      p.on('error', () => res(false));
      p.on('exit', code => res(code === 0));
    } catch { res(false); }
  });
}

/** Load a scene image the way the browser would see it: sample art, an uploaded asset of this workspace, or a public https URL. */
async function loadSceneImage(ctx: AppCtx, orgId: string, url: string): Promise<ImageLike | null> {
  const { loadImage } = await canvas();
  try {
    const sample = url.match(/^\/api\/sample-media\/([^/?]+)\/([^/?]+)/);
    if (sample) {
      const p = SAMPLE_PRODUCTS.find(x => x.slug === sample[1]);
      if (!p) return null;
      const photo = samplePhoto(sample[1], sample[2]);
      if (photo) return await loadImage(photo.bytes);
      const idx = Number(sample[2]);
      const bg = Number.isInteger(idx) && p.ads[idx] ? p.ads[idx].bg : sample[2].startsWith('offer-') ? '#F3F1EC' : ['#EEF1F4', '#F4EEE8', '#EEF3EC', '#F1EDF5'][sample[2].length % 4];
      return await loadImage(Buffer.from(sampleArt(p.art, bg, { w: 1080, h: 1080 })));
    }
    const asset = url.match(/^\/api\/assets\/([^/?]+)\/file/);
    if (asset) {
      const row = ctx.db.get<{ path: string }>('SELECT path FROM assets WHERE id = ? AND org_id = ?', asset[1], orgId);
      return row && existsSync(row.path) ? await loadImage(readFileSync(row.path)) : null;
    }
    if (/^https:\/\//.test(url)) {
      const r = await safeFetch(url, { timeoutMs: 15_000, maxBytes: 15 * 1024 * 1024 });
      return r.status === 200 ? await loadImage(r.bytes) : null;
    }
  } catch { /* an image that cannot be loaded is drawn as a brand card, like in the browser */ }
  return null;
}

/** Render the creative to an MP4 file and return its bytes. */
export async function renderMp4(ctx: AppCtx, orgId: string, c: CreativeLike, brand: BrandLike | null, aspect: string, onProgress?: (p: number) => void): Promise<{ bytes: Buffer; durationS: number }> {
  if (!(await ffmpegAvailable())) throw new HttpError(501, 'Server-side rendering needs ffmpeg on the server. Install it (the Docker image includes it) or set FFMPEG_PATH, or render in the browser.', 'render_unavailable');
  const { createCanvas } = await canvas();
  const [W, H] = SIZES[aspect] ?? SIZES['9:16'];
  const cv = createCanvas(W, H);
  const g = cv.getContext('2d');
  const images = new Map<string, ImageLike | null>();
  for (const s of c.scenes) if (s.image && !images.has(s.image)) images.set(s.image, await loadSceneImage(ctx, orgId, s.image));
  const total = totalDuration(c);
  const frames = Math.max(1, Math.round(total * FPS));
  const tmp = resolve(ctx.cfg.dataDir, 'tmp');
  mkdirSync(tmp, { recursive: true });
  const out = resolve(tmp, `render-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.mp4`);
  const ff = spawn(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(FPS), '-i', '-',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], { stdio: ['pipe', 'ignore', 'pipe'] });
  let err = '';
  ff.stderr.on('data', d => { err += String(d); });
  const exited = new Promise<number>((res, rej) => { ff.on('error', rej); ff.on('exit', code => res(code ?? 1)); });
  for (let i = 0; i < frames; i++) {
    drawFrame(g, c, brand, images, Math.min(total, i / FPS));
    const ok = ff.stdin.write(g.getImageData(0, 0, W, H).data);
    if (!ok) await new Promise<void>(r => ff.stdin.once('drain', () => r()));
    if (onProgress && i % FPS === 0) onProgress(i / frames);
  }
  ff.stdin.end();
  const code = await exited;
  if (code !== 0 || !existsSync(out)) throw new Error(`ffmpeg failed: ${err.slice(0, 300)}`);
  const bytes = readFileSync(out);
  try { unlinkSync(out); } catch { /* temp file cleanup is best effort */ }
  return { bytes, durationS: total };
}
