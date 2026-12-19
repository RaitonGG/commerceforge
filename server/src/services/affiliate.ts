import type { AppCtx } from '../context.js';
import { now, json } from '../db/db.js';
import { DEFAULT_PROGRAMS, type AffiliateProgram } from '../core/affiliate.js';

export function instanceSetting<T>(ctx: AppCtx, key: string, fallback: T): T {
  return json<T>(ctx.db.get<{ value: string }>('SELECT value FROM instance_settings WHERE key = ?', key)?.value, fallback);
}

export function setInstanceSetting(ctx: AppCtx, key: string, value: unknown) {
  ctx.db.run('INSERT INTO instance_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at', key, JSON.stringify(value), now());
}

/**
 * Programs come from instance settings, then environment variables
 * (AFFILIATE_HOSTINGER_URL, AFFILIATE_SHOPIFY_URL), then the disabled defaults. Nothing is enabled unless the
 * operator supplied a real link.
 */
export function affiliatePrograms(ctx: AppCtx): AffiliateProgram[] {
  const stored = instanceSetting<AffiliateProgram[] | null>(ctx, 'affiliate.programs', null);
  if (stored) return stored.filter(p => p.id !== 'aliexpress');
  return DEFAULT_PROGRAMS.map(p => {
    if (p.id === 'hostinger' && process.env.AFFILIATE_HOSTINGER_URL) return { ...p, enabled: true, referralUrl: process.env.AFFILIATE_HOSTINGER_URL };
    if (p.id === 'shopify' && process.env.AFFILIATE_SHOPIFY_URL) return { ...p, enabled: true, referralUrl: process.env.AFFILIATE_SHOPIFY_URL };
    return p;
  });
}
