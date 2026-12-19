import { describe, it, expect, afterAll } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeApp } from './helpers.js';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const dir = mkdtempSync(join(tmpdir(), 'cf-photos-'));
process.env.COMMERCEFORGE_SAMPLE_PHOTOS = dir;
afterAll(() => { delete process.env.COMMERCEFORGE_SAMPLE_PHOTOS; });

describe('sample product photos', () => {
  it('serves a real photo when the file exists and the illustration when it does not', async () => {
    writeFileSync(join(dir, 'pet-hair-remover-roller.png'), PNG);
    const t = await makeApp();
    const photo = await t.app.inject({ method: 'GET', url: '/api/sample-media/pet-hair-remover-roller/offer-PH-4001' });
    expect(photo.statusCode).toBe(200);
    expect(photo.headers['content-type']).toBe('image/png');
    expect(photo.rawPayload.equals(PNG)).toBe(true);
    const art = await t.app.inject({ method: 'GET', url: '/api/sample-media/bladeless-neck-fan/offer-NF-1001' });
    expect(art.headers['content-type']).toBe('image/svg+xml');
    await t.close();
  });
});
