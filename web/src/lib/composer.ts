/**
 * Built-in video composer, browser side: loads images, draws with the shared
 * drawing code and records MP4 (or WebM) with MediaRecorder. The server renders
 * the same frames to MP4 for agents (server/src/services/render.ts).
 */
import { drawFrame, totalDuration, SIZES, type CreativeLike } from '../../../server/src/shared/composerDraw';
export { drawFrame, totalDuration, SIZES };
export type { Scene, CreativeLike, BrandLike } from '../../../server/src/shared/composerDraw';
type BrandLike = import('../../../server/src/shared/composerDraw').BrandLike;

const cache = new Map<string, Promise<HTMLImageElement | null>>();
export function loadImage(url: string): Promise<HTMLImageElement | null> {
  if (!cache.has(url)) {
    cache.set(url, new Promise(resolve => {
      const img = new Image();
      // Same-origin images draw cleanly; cross-origin ones must allow CORS or they are skipped (a tainted canvas cannot be recorded).
      if (!url.startsWith('/')) img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    }));
  }
  return cache.get(url)!;
}

export async function preload(c: CreativeLike) {
  const out = new Map<string, HTMLImageElement | null>();
  await Promise.all(c.scenes.filter(s => s.image).map(async s => out.set(s.image!, await loadImage(s.image!))));
  return out;
}


/** MP4 (H.264) first: ad platforms and editors take it everywhere. WebM only when the browser cannot record MP4. */
const MIME_PREFERENCE = ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
export function recordingMime(): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  return MIME_PREFERENCE.find(t => MediaRecorder.isTypeSupported(t)) ?? null;
}
export function supportsRecording() {
  return typeof HTMLCanvasElement !== 'undefined' && typeof HTMLCanvasElement.prototype.captureStream === 'function' && recordingMime() !== null;
}

/** Record the creative to an MP4 (or, where MP4 recording is missing, WebM) blob in real time. */
export async function render(c: CreativeLike, brand: BrandLike | null, aspect: string, onProgress: (p: number) => void, signal?: AbortSignal): Promise<Blob> {
  const [W, H] = SIZES[aspect] ?? SIZES['9:16'];
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const images = await preload(c);
  const total = totalDuration(c);
  const mime = recordingMime()!;
  const container = mime.startsWith('video/mp4') ? 'video/mp4' : 'video/webm';
  const stream = canvas.captureStream(30);
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 4_000_000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = e => e.data.size && chunks.push(e.data);
  const done = new Promise<Blob>((resolve, reject) => { rec.onstop = () => resolve(new Blob(chunks, { type: container })); rec.onerror = e => reject(e); });
  drawFrame(ctx, c, brand, images, 0);
  rec.start(250);
  const start = performance.now();
  await new Promise<void>((resolve, reject) => {
    const tick = () => {
      if (signal?.aborted) { rec.stop(); reject(new DOMException('Cancelled', 'AbortError')); return; }
      const t = (performance.now() - start) / 1000;
      drawFrame(ctx, c, brand, images, Math.min(t, total));
      onProgress(Math.min(1, t / total));
      if (t >= total + 0.15) { resolve(); return; }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  rec.stop();
  stream.getTracks().forEach(tr => tr.stop());
  return done;
}
