/**
 * Built-in video composer: draws a creative's scenes onto a canvas (image,
 * motion, captions, end card) and records it to WebM with MediaRecorder.
 * Runs entirely in the browser; no audio, no external service.
 */

export const SIZES: Record<string, [number, number]> = { '9:16': [720, 1280], '1:1': [1080, 1080], '4:5': [864, 1080], '16:9': [1280, 720] };

export interface Scene { durationS: number; visual: string; onScreenText: string; voiceover: string; image: string | null; motion: 'zoom_in' | 'zoom_out' | 'pan_left' | 'pan_right' | 'still'; }
export interface CreativeLike { title: string; hook: string; headline: string; cta: string; scenes: Scene[]; aspect: string; captionStyle: 'bold_center' | 'lower_third' | 'karaoke'; }
export interface BrandLike { name: string; palette: { primary: string; accent: string; background: string; surface: string; text: string } }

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

export const totalDuration = (c: CreativeLike) => c.scenes.reduce((s, x) => s + x.durationS, 0);

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines.slice(0, 4);
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

const ease = (t: number) => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

/** Draw the frame at time t (seconds). */
export function drawFrame(ctx: CanvasRenderingContext2D, c: CreativeLike, brand: BrandLike | null, images: Map<string, HTMLImageElement | null>, t: number) {
  const W = ctx.canvas.width, H = ctx.canvas.height;
  const pal = brand?.palette ?? { primary: '#2e4c8f', accent: '#c2410c', background: '#f6f5f3', surface: '#e9e7e4', text: '#1b1c1e' };
  const total = totalDuration(c);
  let acc = 0, idx = 0;
  for (let i = 0; i < c.scenes.length; i++) { if (t < acc + c.scenes[i].durationS || i === c.scenes.length - 1) { idx = i; break; } acc += c.scenes[i].durationS; }
  const s = c.scenes[idx];
  const local = Math.min(1, Math.max(0, (t - acc) / s.durationS));
  const last = idx === c.scenes.length - 1;
  const unit = Math.min(W, H) / 100;

  ctx.fillStyle = pal.background; ctx.fillRect(0, 0, W, H);
  const img = s.image ? images.get(s.image) : null;
  if (img) {
    const k = s.motion === 'zoom_in' ? 1 + 0.12 * ease(local) : s.motion === 'zoom_out' ? 1.12 - 0.12 * ease(local) : 1.08;
    const dx = s.motion === 'pan_left' ? (0.5 - ease(local)) * W * 0.06 : s.motion === 'pan_right' ? (ease(local) - 0.5) * W * 0.06 : 0;
    const cover = Math.max(W / img.width, H / img.height);
    const mismatch = cover / Math.min(W / img.width, H / img.height); // >1 when the frame and image shapes differ
    if (idx === 0 && mismatch > 1.3) {
      // Opening scene in a frame of another shape (a square product shot in 9:16): show the whole product,
      // over a soft, dimmed fill of the same image, so nothing important is cropped off.
      const cw = img.width * cover, ch = img.height * cover;
      ctx.save(); ctx.filter = 'blur(24px)'; ctx.globalAlpha = 0.45; ctx.drawImage(img, (W - cw) / 2, (H - ch) / 2, cw, ch); ctx.restore();
      const fit = Math.min(W / img.width, H / img.height) * 0.96 * (k / 1.08);
      const w = img.width * fit, h = img.height * fit, x = (W - w) / 2 + dx, y = (H - h) / 2;
      ctx.save(); ctx.beginPath(); ctx.roundRect(x, y, w, h, unit * 3); ctx.clip(); ctx.drawImage(img, x, y, w, h); ctx.restore();
    } else {
      const scale = cover * k;
      const w = img.width * scale, h = img.height * scale;
      ctx.drawImage(img, (W - w) / 2 + dx, (H - h) / 2, w, h);
    }
  } else {
    // No usable image: a clean brand card with the scene's visual note.
    ctx.fillStyle = pal.surface; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = pal.text; ctx.globalAlpha = 0.5; ctx.font = `500 ${unit * 3.2}px Inter, system-ui, sans-serif`; ctx.textAlign = 'center';
    wrap(ctx, s.visual, W * 0.7).forEach((l, i) => ctx.fillText(l, W / 2, H * 0.42 + i * unit * 4.4));
    ctx.globalAlpha = 1;
  }

  // brand tag
  if (brand?.name) {
    ctx.font = `700 ${unit * 3.2}px Inter, system-ui, sans-serif`; ctx.textAlign = 'left';
    const tw = ctx.measureText(brand.name).width;
    ctx.fillStyle = 'rgba(255,255,255,0.9)'; roundRect(ctx, unit * 4, unit * 4, tw + unit * 5, unit * 6.4, unit * 3.2); ctx.fill();
    ctx.fillStyle = '#111'; ctx.fillText(brand.name, unit * 6.5, unit * 8.4);
  }

  // captions
  const text = s.onScreenText || (idx === 0 ? c.hook : '');
  if (text && !last) {
    const appear = Math.min(1, local * 6);
    ctx.globalAlpha = appear;
    const size = c.captionStyle === 'bold_center' ? unit * 6.4 : unit * 4.6;
    ctx.font = `800 ${size}px Inter, system-ui, sans-serif`; ctx.textAlign = 'center';
    const lines = wrap(ctx, text, W * 0.82);
    const lh = size * 1.22;
    const blockH = lines.length * lh;
    const y0 = c.captionStyle === 'bold_center' ? H / 2 - blockH / 2 : H - blockH - unit * 14;
    if (c.captionStyle === 'lower_third') {
      ctx.fillStyle = 'rgba(0,0,0,0.55)'; roundRect(ctx, W * 0.06, y0 - unit * 3, W * 0.88, blockH + unit * 5, unit * 2.4); ctx.fill();
    }
    lines.forEach((l, i) => {
      const y = y0 + i * lh + size * 0.85;
      if (c.captionStyle === 'karaoke') {
        const words = l.split(' ');
        const progress = Math.floor(local * (lines.join(' ').split(' ').length + 1));
        const before = lines.slice(0, i).join(' ').split(' ').filter(Boolean).length;
        let x = W / 2 - ctx.measureText(l).width / 2;
        ctx.textAlign = 'left';
        words.forEach((w, wi) => {
          ctx.lineWidth = unit * 0.55; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = unit * 1.6; ctx.strokeText(w, x, y); ctx.shadowBlur = 0;
          ctx.fillStyle = before + wi < progress ? pal.accent : '#ffffff'; ctx.fillText(w, x, y);
          x += ctx.measureText(`${w} `).width;
        });
        ctx.textAlign = 'center';
      } else {
        if (c.captionStyle === 'bold_center') { ctx.lineWidth = unit * 0.6; ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.lineJoin = 'round'; ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = unit * 1.8; ctx.strokeText(l, W / 2, y); ctx.shadowBlur = 0; }
        ctx.fillStyle = '#ffffff'; ctx.fillText(l, W / 2, y);
      }
    });
    ctx.globalAlpha = 1;
  }

  // end card
  if (last) {
    const a = Math.min(1, local * 4);
    ctx.globalAlpha = 0.92 * a; ctx.fillStyle = pal.background; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = a;
    ctx.fillStyle = pal.text; ctx.textAlign = 'center';
    ctx.font = `800 ${unit * 6}px Inter, system-ui, sans-serif`;
    const lines = wrap(ctx, c.headline || c.title, W * 0.8);
    lines.forEach((l, i) => ctx.fillText(l, W / 2, H * 0.42 + i * unit * 7.4));
    const cta = (c.cta || 'Shop now').toUpperCase();
    ctx.font = `700 ${unit * 3.8}px Inter, system-ui, sans-serif`;
    const bw = ctx.measureText(cta).width + unit * 12, bh = unit * 10;
    const by = H * 0.42 + lines.length * unit * 7.4 + unit * 4;
    ctx.fillStyle = pal.primary; roundRect(ctx, W / 2 - bw / 2, by, bw, bh, bh / 2); ctx.fill();
    ctx.fillStyle = pal.background; ctx.fillText(cta, W / 2, by + bh * 0.63);
    ctx.globalAlpha = 1;
  }

  // progress bar
  ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(0, H - unit * 0.8, W, unit * 0.8);
  ctx.fillStyle = pal.primary; ctx.fillRect(0, H - unit * 0.8, W * Math.min(1, t / total), unit * 0.8);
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
