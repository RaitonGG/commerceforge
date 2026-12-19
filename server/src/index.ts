import { mkdirSync, existsSync } from 'node:fs';
import { loadConfig } from './config.js';
import { Db } from './db/db.js';
import { JobQueue } from './jobs/queue.js';
import { defaultFetch, privateFetch, type AppCtx } from './context.js';
import { buildApp } from './app.js';

// Files this process creates (database, uploads, secret key) are readable by its own user only.
process.umask(0o077);
// Settings from .env in the folder the server starts in. Variables already set in the environment win.
if (existsSync('.env')) process.loadEnvFile('.env');
const cfg = loadConfig();
mkdirSync(cfg.dataDir, { recursive: true });
mkdirSync(`${cfg.dataDir}/assets`, { recursive: true }); // always present, so backups can include it
const db = new Db(cfg.dbPath);
const applied = db.migrate(); // additive migrations only; existing data is never reset
const jobs = new JobQueue(db);
const ctx: AppCtx = { cfg, db, jobs, fetch: defaultFetch, fetchPrivate: privateFetch, now: () => new Date() };
const app = await buildApp(ctx, { logger: true });
jobs.start();
await app.listen({ port: cfg.port, host: cfg.host });
app.log.info(`CommerceForge (${cfg.mode}) on ${cfg.publicUrl}${applied.length ? ` — applied migrations ${applied.join(', ')}` : ''}`);

let closing = false;
for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, async () => {
    if (closing) return;
    closing = true;
    await jobs.stop();
    await app.close();
    db.raw.close();
    process.exit(0);
  });
}
