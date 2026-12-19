import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';

/**
 * Runtime configuration. Everything an operator may want to change lives here or in
 * `config/plans.json` — never hardcoded in feature code.
 */
export type Mode = 'self-hosted' | 'hosted';

const PlanSchema = z.object({
  id: z.string(),
  name: z.string(),
  priceCents: z.number().int().nonnegative(),
  currency: z.string().length(3),
  interval: z.enum(['month', 'year']),
  activeProjects: z.number().int().positive().nullable(), // null = unlimited
  teamMembers: z.number().int().positive().nullable().default(null), // people in a workspace, owner included; null = unlimited
  monthlyAiCredits: z.number().int().nonnegative().nullable(),
  monthlyMediaRenders: z.number().int().nonnegative().nullable(),
  jobConcurrency: z.number().int().positive(),
  features: z.array(z.string()),
  stripePriceId: z.string().optional(),
  blurb: z.string(),
});
export type Plan = z.infer<typeof PlanSchema>;

const PlansFileSchema = z.object({ plans: z.array(PlanSchema).min(1) });

export interface Config {
  mode: Mode;
  port: number;
  host: string;
  dataDir: string;
  dbPath: string;
  publicUrl: string;
  secretKey: Buffer; // 32 bytes, used for credential encryption
  allowSignup: boolean;
  sampleMode: boolean;
  plans: Plan[];
  stripe: { secretKey?: string; webhookSecret?: string; };
  shopify: { clientId?: string; clientSecret?: string; scopes: string };
  /** When both are set, the server searches AliExpress for every workspace and nobody connects their own (hosted). */
  aliexpress: { appKey?: string; appSecret?: string };
  /** Built-in CommerceForge AI: the operator's Gemini key, and the euro value of one US dollar for pricing credits. */
  managedAi: { geminiKey?: string; eurPerUsd: number };
  devAllowLive: boolean;
  /** host:port pairs on a private network that local AI providers may call. Nothing else private is reachable. */
  aiPrivateHosts: string[];
}

export const SELF_HOSTED_PLAN: Plan = {
  id: 'self-hosted',
  name: 'Self-hosted',
  priceCents: 0,
  currency: 'EUR', // shown next to the euro hosted plans
  interval: 'month',
  activeProjects: null,
  teamMembers: null,
  monthlyAiCredits: null,
  monthlyMediaRenders: null,
  jobConcurrency: 4,
  features: ['All five stages', 'Unlimited products, renders and team members', 'AI agents over MCP', 'Bring your own API keys', 'Your own server'],
  blurb: 'Run it on your own server with your own keys.',
};

function loadPlans(root: string): Plan[] {
  const custom = process.env.COMMERCEFORGE_PLANS_FILE;
  const file = custom ? resolve(custom) : resolve(root, 'config/plans.json');
  const raw = JSON.parse(readFileSync(file, 'utf8'));
  return PlansFileSchema.parse(raw).plans;
}

function loadSecret(dataDir: string): Buffer {
  const env = process.env.COMMERCEFORGE_SECRET_KEY;
  if (env) {
    const buf = Buffer.from(env, 'base64');
    if (buf.length !== 32) throw new Error('COMMERCEFORGE_SECRET_KEY must be 32 bytes, base64 encoded.');
    return buf;
  }
  // Self-hosted convenience: generate once and keep beside the database.
  const keyFile = resolve(dataDir, 'secret.key');
  if (existsSync(keyFile)) return Buffer.from(readFileSync(keyFile, 'utf8').trim(), 'base64');
  const key = randomBytes(32);
  writeFileSync(keyFile, key.toString('base64'), { mode: 0o600 });
  return key;
}

export function findRoot(): string {
  // server/src/config.ts or server/dist/config.js -> repo root
  let dir = dirname(new URL(import.meta.url).pathname);
  for (let i = 0; i < 5; i++) {
    if (existsSync(resolve(dir, 'config/plans.json'))) return dir;
    dir = dirname(dir);
  }
  return process.cwd();
}

export function loadConfig(overrides: Partial<Config> = {}): Config {
  const root = findRoot();
  const dataDir = resolve(process.env.COMMERCEFORGE_DATA_DIR ?? resolve(root, 'data'));
  mkdirSync(dataDir, { recursive: true });
  const mode: Mode = process.env.COMMERCEFORGE_MODE === 'hosted' ? 'hosted' : 'self-hosted';
  const port = Number(process.env.PORT ?? 8787);
  const cfg: Config = {
    mode,
    port,
    host: process.env.HOST ?? '127.0.0.1',
    dataDir,
    dbPath: process.env.COMMERCEFORGE_DB ?? resolve(dataDir, 'commerceforge.sqlite3'),
    publicUrl: (process.env.PUBLIC_URL || `http://localhost:${port}`).replace(/\/$/, ''),
    secretKey: overrides.secretKey ?? loadSecret(dataDir),
    // Self-hosted: only the first account signs up; the owner adds members. Hosted: open unless turned off.
    allowSignup: mode === 'hosted' ? process.env.ALLOW_SIGNUP !== 'false' : process.env.ALLOW_SIGNUP === 'true',
    // Fictional demo data, used to take the README screenshots. Off unless SAMPLE_MODE=true.
    sampleMode: process.env.SAMPLE_MODE === 'true',
    plans: loadPlans(root),
    stripe: { secretKey: process.env.STRIPE_SECRET_KEY, webhookSecret: process.env.STRIPE_WEBHOOK_SECRET },
    shopify: {
      clientId: process.env.SHOPIFY_CLIENT_ID,
      clientSecret: process.env.SHOPIFY_CLIENT_SECRET,
      scopes: process.env.SHOPIFY_SCOPES ?? 'write_products,write_content,read_online_store_pages,write_online_store_pages',
    },
    managedAi: {
      geminiKey: process.env.GEMINI_API_KEY || undefined,
      // Google bills in US dollars; credits are euros. Default 1.0 never undercharges.
      eurPerUsd: Number(process.env.AI_EUR_PER_USD) > 0 ? Number(process.env.AI_EUR_PER_USD) : 1.0,
    },
    aliexpress: {
      appKey: process.env.ALIEXPRESS_APP_KEY || undefined,
      appSecret: process.env.ALIEXPRESS_APP_SECRET || undefined,
    },
    // Live external publication from a dev machine must be switched on deliberately.
    devAllowLive: process.env.ALLOW_LIVE_PUBLISH === 'true',
    aiPrivateHosts: (process.env.AI_PRIVATE_HOSTS ?? 'localhost:11434,127.0.0.1:11434,ollama:11434,host.docker.internal:11434').split(',').map(x => x.trim().toLowerCase()).filter(Boolean),
  };
  return { ...cfg, ...overrides };
}

export function planFor(cfg: Config, planId: string | null | undefined): Plan {
  if (cfg.mode === 'self-hosted') return SELF_HOSTED_PLAN;
  return cfg.plans.find(p => p.id === planId) ?? cfg.plans[0];
}
