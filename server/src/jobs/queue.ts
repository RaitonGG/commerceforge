import type { Db } from '../db/db.js';
import { now, uid, json } from '../db/db.js';

/**
 * Durable job queue in SQLite. Jobs survive restarts: on boot, jobs that were
 * running when the process died are re-queued (or failed after max attempts).
 * Progress is a truthful text status, never an invented percentage.
 */

export type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';

export interface JobRow {
  id: string; org_id: string; project_id: string | null; kind: string; status: JobStatus; progress: string | null;
  payload: string; result: string | null; error: string | null; attempts: number; max_attempts: number;
  idempotency_key: string | null; cancel_requested: number; run_after: string; started_at: string | null;
  heartbeat_at: string | null; finished_at: string | null; created_at: string;
}

export interface JobContext {
  job: JobRow;
  payload: Record<string, unknown>;
  progress(text: string): void;
  /** Throws JobCancelled when the user asked to cancel. Call between steps. */
  checkpoint(): void;
}

export class JobCancelled extends Error { constructor() { super('Cancelled'); } }
export class PermanentJobError extends Error {}

export type Handler = (ctx: JobContext) => Promise<unknown>;

const STALE_MS = 120_000;
const TIMEOUT_MS = 10 * 60_000;

export class JobQueue {
  private handlers = new Map<string, Handler>();
  private running = new Map<string, number>(); // org -> count
  private timer: NodeJS.Timeout | null = null;
  private active = 0;
  private stopped = false;
  concurrencyFor: (orgId: string) => number = () => 2;
  onFinish?: (job: JobRow) => void;

  constructor(private db: Db, private globalConcurrency = 4) {}

  private manualRetryOff = new Set<string>();
  /** `manualRetry: false` for jobs whose re-run could repeat an outside effect (publishing a campaign). */
  register(kind: string, handler: Handler, opts: { manualRetry?: boolean } = {}) {
    this.handlers.set(kind, handler);
    if (opts.manualRetry === false) this.manualRetryOff.add(kind);
  }

  enqueue(o: { orgId: string; projectId?: string | null; kind: string; payload?: Record<string, unknown>; idempotencyKey?: string; maxAttempts?: number }): JobRow {
    if (o.idempotencyKey) {
      const existing = this.db.get<JobRow>('SELECT * FROM jobs WHERE idempotency_key = ?', o.idempotencyKey);
      if (existing && existing.org_id === o.orgId && ['queued', 'running'].includes(existing.status)) return existing;
      if (existing) this.db.run('UPDATE jobs SET idempotency_key = NULL WHERE id = ?', existing.id);
    }
    const id = uid('job');
    const t = now();
    this.db.run(
      `INSERT INTO jobs (id, org_id, project_id, kind, status, payload, attempts, max_attempts, idempotency_key, run_after, created_at, progress)
       VALUES (?, ?, ?, ?, 'queued', ?, 0, ?, ?, ?, ?, 'Waiting to start')`,
      id, o.orgId, o.projectId ?? null, o.kind, JSON.stringify(o.payload ?? {}), o.maxAttempts ?? 3, o.idempotencyKey ?? null, t, t,
    );
    setImmediate(() => this.tick());
    return this.get(id)!;
  }

  get(id: string) { return this.db.get<JobRow>('SELECT * FROM jobs WHERE id = ?', id); }

  cancel(id: string, orgId: string): boolean {
    const r = this.db.run(`UPDATE jobs SET cancel_requested = 1, status = CASE WHEN status = 'queued' THEN 'cancelled' ELSE status END,
      finished_at = CASE WHEN status = 'queued' THEN ? ELSE finished_at END, progress = CASE WHEN status = 'queued' THEN 'Cancelled' ELSE progress END
      WHERE id = ? AND org_id = ? AND status IN ('queued','running')`, now(), id, orgId);
    return Number(r.changes) > 0;
  }

  retry(id: string, orgId: string): JobRow | null {
    const job = this.db.get<JobRow>('SELECT * FROM jobs WHERE id = ? AND org_id = ?', id, orgId);
    if (!job || !['failed', 'cancelled'].includes(job.status) || this.manualRetryOff.has(job.kind)) return null;
    this.db.run(`UPDATE jobs SET status='queued', attempts=0, error=NULL, cancel_requested=0, run_after=?, finished_at=NULL, progress='Waiting to start' WHERE id=?`, now(), id);
    setImmediate(() => this.tick());
    return this.get(id)!;
  }

  /** Re-queue jobs left running by a crash or restart. */
  recover(): number {
    const cutoff = new Date(Date.now() - 1000).toISOString();
    const stale = this.db.all<JobRow>(`SELECT * FROM jobs WHERE status = 'running' AND (heartbeat_at IS NULL OR heartbeat_at < ?)`, cutoff);
    for (const j of stale) {
      if (j.attempts >= j.max_attempts) {
        this.db.run(`UPDATE jobs SET status='failed', error='Interrupted by a restart after the last attempt.', finished_at=? WHERE id=?`, now(), j.id);
      } else {
        this.db.run(`UPDATE jobs SET status='queued', progress='Resuming after a restart', run_after=? WHERE id=?`, now(), j.id);
      }
    }
    return stale.length;
  }

  start(intervalMs = 400) {
    this.stopped = false;
    this.recover();
    this.timer = setInterval(() => this.tick(), intervalMs);
    this.timer.unref?.();
  }

  async stop() {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    const deadline = Date.now() + 5000;
    while (this.active > 0 && Date.now() < deadline) await new Promise(r => setTimeout(r, 50));
  }

  /** Wait until no job for this project is queued or running (tests and the sample flow). */
  async drain(timeoutMs = 15_000) {
    const end = Date.now() + timeoutMs;
    for (;;) {
      this.tick();
      const left = this.db.get<{ n: number }>(`SELECT COUNT(*) n FROM jobs WHERE status IN ('queued','running')`)!.n;
      if (!left && this.active === 0) return;
      if (Date.now() > end) throw new Error('Jobs did not finish in time');
      await new Promise(r => setTimeout(r, 25));
    }
  }

  private tick() {
    if (this.stopped) return;
    while (this.active < this.globalConcurrency) {
      const candidates = this.db.all<JobRow>(`SELECT * FROM jobs WHERE status = 'queued' AND run_after <= ? ORDER BY created_at LIMIT 20`, now());
      const job = candidates.find(j => (this.running.get(j.org_id) ?? 0) < this.concurrencyFor(j.org_id));
      if (!job) return;
      const claimed = this.db.run(`UPDATE jobs SET status='running', attempts=attempts+1, started_at=?, heartbeat_at=?, progress='Started' WHERE id=? AND status='queued'`, now(), now(), job.id);
      if (!Number(claimed.changes)) continue;
      this.active++;
      this.running.set(job.org_id, (this.running.get(job.org_id) ?? 0) + 1);
      void this.execute(this.get(job.id)!).finally(() => {
        this.active--;
        this.running.set(job.org_id, (this.running.get(job.org_id) ?? 1) - 1);
      });
    }
  }

  private async execute(job: JobRow) {
    const handler = this.handlers.get(job.kind);
    const beat = setInterval(() => this.db.run('UPDATE jobs SET heartbeat_at=? WHERE id=?', now(), job.id), Math.min(STALE_MS / 4, 30_000));
    beat.unref?.();
    const ctx: JobContext = {
      job,
      payload: json(job.payload, {}),
      progress: (text: string) => { this.db.run('UPDATE jobs SET progress=?, heartbeat_at=? WHERE id=?', text.slice(0, 200), now(), job.id); },
      checkpoint: () => {
        const r = this.db.get<{ cancel_requested: number }>('SELECT cancel_requested FROM jobs WHERE id=?', job.id);
        if (r?.cancel_requested) throw new JobCancelled();
      },
    };
    try {
      if (!handler) throw new PermanentJobError(`No handler for ${job.kind}`);
      const result = await Promise.race([
        handler(ctx),
        new Promise((_, rej) => setTimeout(() => rej(new Error('Timed out after 10 minutes')), TIMEOUT_MS).unref?.()),
      ]);
      this.db.run(`UPDATE jobs SET status='succeeded', result=?, progress='Done', finished_at=? WHERE id=?`, JSON.stringify(result ?? null), now(), job.id);
    } catch (e) {
      const err = e as Error & { retryable?: boolean; retryAfterS?: number };
      if (err instanceof JobCancelled) {
        this.db.run(`UPDATE jobs SET status='cancelled', progress='Cancelled', finished_at=? WHERE id=?`, now(), job.id);
      } else {
        const permanent = err instanceof PermanentJobError || err.retryable === false || (err.retryable === undefined && job.attempts >= job.max_attempts);
        if (!permanent && job.attempts < job.max_attempts && err.retryable) {
          const delay = (err.retryAfterS ?? 2 ** job.attempts) * 1000;
          this.db.run(`UPDATE jobs SET status='queued', error=?, progress=?, run_after=? WHERE id=?`, err.message, `Retrying after an error (attempt ${job.attempts} of ${job.max_attempts})`, new Date(Date.now() + delay).toISOString(), job.id);
        } else {
          this.db.run(`UPDATE jobs SET status='failed', error=?, progress='Failed', finished_at=? WHERE id=?`, err.message.slice(0, 1000), now(), job.id);
        }
      }
    } finally {
      clearInterval(beat);
      const done = this.get(job.id);
      if (done && this.onFinish) this.onFinish(done);
    }
  }
}
