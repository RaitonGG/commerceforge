import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { makeApp, Client } from './helpers.js';
import { ffmpegAvailable, canvas } from '../src/services/render.js';

const wait = async (c: Client, jobId: string, ms = 60_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const j = await c.get(`/api/jobs/${jobId}`);
    if (['succeeded', 'failed', 'cancelled'].includes(j.data.status)) return j.data;
    await new Promise(r => setTimeout(r, 50));
  }
  throw new Error('job timeout');
};

const hasFfmpeg = await ffmpegAvailable();

describe('server-side text', () => {
  it('draws real letters in Inter, not missing-glyph boxes', async () => {
    const { createCanvas } = await canvas();
    const ink = (font: string, text: string) => {
      const c = createCanvas(400, 80); const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, 400, 80); g.fillStyle = '#000'; g.font = font; g.fillText(text, 10, 60);
      const d = g.getImageData(0, 0, 400, 80).data; let dark = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] < 128) dark++;
      return { dark, width: g.measureText(text).width };
    };
    const word = ink('800 40px Inter, system-ui, sans-serif', 'Hello world');
    const box = ink('800 40px Inter, system-ui, sans-serif', '\u{E000}\u{E000}\u{E000}\u{E000}\u{E000}');
    expect(word.width).toBeGreaterThan(150);
    // Missing-glyph boxes are solid; real words leave most of their box empty.
    expect(word.dark / (word.width * 40)).toBeLessThan(0.45);
    expect(box.dark).toBeGreaterThan(0);
  });
});

describe.skipIf(!hasFfmpeg)('server-side render', () => {
  it('renders a sample concept to an MP4 that counts as the rendered video', async () => {
    const t = await makeApp();
    const owner = new Client(t.app);
    await owner.signup();
    const sample = (await owner.post('/api/onboarding/sample')).data;
    const groups = (await owner.get('/api/discover/groups')).data.groups;
    await owner.post(`/api/projects/${sample.id}/select-group`, { groupId: groups[0].id });
    const cj = await owner.post(`/api/projects/${sample.id}/create/concepts`, { count: 1 });
    expect((await wait(owner, cj.data.jobId)).status).toBe('succeeded');
    const cr = (await owner.get(`/api/projects/${sample.id}/create`)).data.creatives[0];
    expect(cr.rendered).toBeNull();

    const r = await owner.post(`/api/projects/${sample.id}/create/${cr.id}/render`, { aspect: '1:1' });
    expect(r.statusCode, r.body).toBe(200);
    const job = await wait(owner, r.data.jobId);
    expect(job.status, job.error).toBe('succeeded');

    const after = (await owner.get(`/api/projects/${sample.id}/create`)).data.creatives[0];
    expect(after.rendered?.aspect).toBe('1:1');
    expect(after.qa.find((q: any) => q.id === 'rendered').ok).toBe(true);
    const row = t.ctx.db.get<{ path: string; mime: string }>('SELECT path, mime FROM assets WHERE id = ?', after.rendered.assetId)!;
    expect(row.mime).toBe('video/mp4');
    const head = readFileSync(row.path).subarray(4, 8).toString('latin1');
    expect(head).toBe('ftyp');
    await t.close();
  }, 120_000);
});
