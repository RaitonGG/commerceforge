import type { Config } from './config.js';
import type { Db } from './db/db.js';
import type { ProviderContext } from './providers/types.js';
import { safeFetch } from './security.js';
import type { JobQueue } from './jobs/queue.js';

export type FetchImpl = ProviderContext['fetch'];

export interface AppCtx {
  cfg: Config;
  db: Db;
  jobs: JobQueue;
  /** Outbound HTTP for provider adapters. Tests replace it with a stub; nothing in tests reaches the network. */
  fetch: FetchImpl;
  /** Private-network fetch, only for endpoints an operator configured explicitly (local Ollama). */
  fetchPrivate: FetchImpl;
  now: () => Date;
}

export const defaultFetch: FetchImpl = async (url, init) => {
  const r = await safeFetch(url, { method: init?.method, headers: init?.headers, body: init?.body, timeoutMs: init?.timeoutMs });
  return { status: r.status, text: r.text };
};

export const privateFetch: FetchImpl = async (url, init) => {
  const r = await safeFetch(url, { method: init?.method, headers: init?.headers, body: init?.body, timeoutMs: init?.timeoutMs, allowPrivate: true, allowHttp: true });
  return { status: r.status, text: r.text };
};
