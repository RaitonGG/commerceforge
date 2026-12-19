import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { loadConfig, type Config } from '../src/config.js';
import { Db } from '../src/db/db.js';
import { JobQueue } from '../src/jobs/queue.js';
import type { AppCtx, FetchImpl } from '../src/context.js';
import { buildApp } from '../src/app.js';

export const noNetwork: FetchImpl = async (url) => { throw new Error(`Network disabled in tests: ${url}`); };

export async function makeApp(o: { fetch?: FetchImpl; cfg?: Partial<Config>; dbPath?: string; dataDir?: string } = {}) {
  const dataDir = o.dataDir ?? mkdtempSync(join(tmpdir(), 'cf-test-'));
  process.env.COMMERCEFORGE_DATA_DIR = dataDir;
  const cfg = loadConfig({ secretKey: randomBytes(32), dbPath: o.dbPath ?? join(dataDir, 'test.sqlite3'), dataDir, allowSignup: true, sampleMode: true, ...o.cfg });
  const db = new Db(cfg.dbPath);
  db.migrate();
  const jobs = new JobQueue(db);
  const ctx: AppCtx = { cfg, db, jobs, fetch: o.fetch ?? noNetwork, fetchPrivate: o.fetch ?? noNetwork, now: () => new Date() };
  const app = await buildApp(ctx);
  jobs.start(20);
  return { app, ctx, dataDir, close: async () => { await jobs.stop(); await app.close(); db.raw.close(); } };
}

export class Client {
  cookie = ''; csrf = '';
  constructor(private app: FastifyInstance) {}
  async req(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, body?: unknown, headers: Record<string, string> = {}): Promise<LightMyRequestResponse & { body: string; data: any }> {
    const res = await this.app.inject({ method, url, payload: body === undefined ? undefined : JSON.stringify(body), headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(this.cookie ? { cookie: this.cookie } : {}), ...(this.csrf ? { 'x-csrf-token': this.csrf } : {}), ...headers } });
    const set = res.headers['set-cookie'];
    if (set) this.cookie = (Array.isArray(set) ? set : [set]).map(c => c.split(';')[0]).join('; ');
    let data: any = null;
    try { data = JSON.parse(res.body); } catch { data = res.body; }
    if (data && typeof data === 'object' && typeof data.csrf === 'string') this.csrf = data.csrf;
    return Object.assign(res, { data });
  }
  get(u: string) { return this.req('GET', u); }
  post(u: string, b: unknown = {}) { return this.req('POST', u, b); }
  put(u: string, b: unknown = {}) { return this.req('PUT', u, b); }
  del(u: string, b?: unknown) { return this.req('DELETE', u, b); }
  async signup(email = `u${Math.random().toString(36).slice(2, 8)}@example.com`, name = 'Test Owner') {
    const r = await this.post('/api/auth/signup', { email, password: 'correct horse battery', name });
    if (r.statusCode !== 200) throw new Error(`signup failed ${r.statusCode} ${r.body}`);
    return email;
  }
}
