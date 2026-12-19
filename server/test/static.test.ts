import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { makeApp } from './helpers.js';

const dist = resolve(import.meta.dirname, '../../web/dist');
const built = existsSync(resolve(dist, 'index.html'));

describe.skipIf(!built)('serving the built web app', () => {
  let t: Awaited<ReturnType<typeof makeApp>>;
  beforeAll(async () => { t = await makeApp({}); });
  afterAll(async () => { await t.close(); });
  const get = (url: string) => t.app.inject({ method: 'GET', url });

  it('serves the app shell at / and at deep links, with a CSP', async () => {
    for (const url of ['/', '/projects/abc/launch', '/settings/ai']) {
      const r = await get(url);
      expect(r.statusCode, url).toBe(200);
      expect(r.headers['content-type']).toContain('text/html');
      expect(String(r.headers['content-security-policy'])).toContain("script-src 'self'");
    }
  });
  it('serves hashed bundles with long caching, and 404s unknown bundles and API paths', async () => {
    const js = readdirSync(resolve(dist, 'assets')).find(f => f.endsWith('.js'))!;
    const r = await get(`/assets/${js}`);
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toContain('javascript');
    expect(String(r.headers['cache-control'])).toContain('immutable');
    expect((await get('/assets/missing.js')).statusCode).toBe(404);
    expect((await get('/api/nope')).statusCode).toBe(401);
  });
});
