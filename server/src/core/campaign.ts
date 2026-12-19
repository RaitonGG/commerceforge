import { createHash } from 'node:crypto';

/**
 * Campaign lifecycle and the spend-authorization gate.
 *
 * Pure: every transition takes a state and returns a new one, or throws a
 * CampaignError and leaves the input untouched. Nothing here talks to a
 * provider; the publish job calls `beginPublish`, then the provider, then
 * `publishSucceeded` or `publishFailed`.
 *
 * The rules that must never break:
 *  - money can only move (publish, resume, budget increase) under an
 *    authorization whose configHash equals the current config and whose
 *    maxSpendCents covers the config's maximum spend;
 *  - any edit to a not-yet-live campaign drops the authorization;
 *  - a repeated publish with the same idempotency key creates nothing new;
 *  - at most one publication is pending or live at a time;
 *  - sample campaigns can never publish.
 */

export type Platform = 'meta' | 'tiktok';
export type CampaignStatus =
  | 'draft' | 'ready' | 'authorized' | 'publishing' | 'published' | 'paused' | 'failed';

export interface CampaignConfig {
  name: string;
  platform: Platform;
  objective: string;
  destinationUrl: string;
  creativeIds: string[];
  primaryText: string;
  headline: string;
  cta: string;
  countries: string[];
  ageMin: number;
  ageMax: number;
  placements: 'automatic' | 'feeds' | 'stories_reels';
  dailyBudgetCents: number;
  currency: string;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD, inclusive; required so maximum spend is bounded
  pixelId?: string;
}

export interface Authorization {
  configHash: string;
  maxSpendCents: number;
  dailyBudgetCents: number;
  currency: string;
  approvedBy: string;
  approvedAt: string;
  statement: string;
}

export interface Publication {
  key: string;
  configHash: string;
  status: 'pending' | 'published' | 'failed';
  error?: string;
}

export interface CampaignState {
  status: CampaignStatus;
  config: CampaignConfig;
  configHash: string;
  authorization: Authorization | null;
  publications: Publication[];
  isSample: boolean;
}

export class CampaignError extends Error {
  constructor(public code: string, message: string) { super(message); }
}

export const OBJECTIVES: Record<Platform, { id: string; label: string }[]> = {
  // Meta Marketing API ODAX objectives (outcome-based). Verify against the current API version before release.
  meta: [
    { id: 'OUTCOME_SALES', label: 'Sales' },
    { id: 'OUTCOME_TRAFFIC', label: 'Traffic' },
    { id: 'OUTCOME_ENGAGEMENT', label: 'Engagement' },
    { id: 'OUTCOME_AWARENESS', label: 'Awareness' },
  ],
  // TikTok Business API objective_type values.
  tiktok: [
    { id: 'WEB_CONVERSIONS', label: 'Website conversions' },
    { id: 'TRAFFIC', label: 'Traffic' },
    { id: 'REACH', label: 'Reach' },
    { id: 'VIDEO_VIEWS', label: 'Video views' },
  ],
};

/** Conservative platform minimum daily budgets in USD cents; providers can reject higher minimums. */
export const MIN_DAILY_CENTS: Record<Platform, number> = { meta: 100, tiktok: 2000 };
export const MAX_DAYS = 90;
/** Currencies with two decimals that ad budgets may use. Others are refused rather than mis-scaled. */
export const TWO_DECIMAL_CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'NZD', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'MXN', 'BRL', 'SGD', 'HKD', 'ZAR', 'AED', 'INR'];
export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj).sort().filter(k => obj[k] !== undefined).map(k => `${JSON.stringify(k)}:${canonical(obj[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function hashConfig(config: CampaignConfig): string {
  return createHash('sha256').update(canonical(config)).digest('hex').slice(0, 32);
}

function dayNumber(iso: string): number {
  return Math.floor(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);
}

export function scheduledDays(config: CampaignConfig): number | null {
  if (!ISO_DATE.test(config.startDate) || !ISO_DATE.test(config.endDate)) return null;
  const a = dayNumber(config.startDate), b = dayNumber(config.endDate);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return null;
  return b - a + 1;
}

/** The most this configuration can spend: daily budget × scheduled days. */
export function maxSpendCents(config: CampaignConfig): number | null {
  const days = scheduledDays(config);
  if (days === null || !Number.isInteger(config.dailyBudgetCents) || config.dailyBudgetCents <= 0) return null;
  return config.dailyBudgetCents * days;
}

export interface ValidationIssue { field: keyof CampaignConfig | 'general'; message: string; }

export function validateConfig(c: CampaignConfig, opts: { today?: string } = {}): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const add = (field: ValidationIssue['field'], message: string) => issues.push({ field, message });
  if (!c.name.trim()) add('name', 'Give the campaign a name.');
  if (c.name.length > 200) add('name', 'Keep the name under 200 characters.');
  if (!OBJECTIVES[c.platform]?.some(o => o.id === c.objective)) add('objective', 'Choose an objective this platform supports.');
  try {
    const u = new URL(c.destinationUrl);
    if (u.protocol !== 'https:') add('destinationUrl', 'The destination must use https.');
  } catch { add('destinationUrl', 'Enter a valid destination URL.'); }
  if (c.creativeIds.length === 0) add('creativeIds', 'Select at least one approved creative.');
  if (c.creativeIds.length > 10) add('creativeIds', 'Use at most 10 creatives per campaign.');
  if (!c.primaryText.trim()) add('primaryText', 'Add primary text.');
  if (c.primaryText.length > 2200) add('primaryText', 'Primary text is too long.');
  if (!c.headline.trim()) add('headline', 'Add a headline.');
  if (c.headline.length > 100) add('headline', 'Headline is too long.');
  if (c.countries.length === 0) add('countries', 'Choose at least one country.');
  if (c.countries.some(x => !/^[A-Z]{2}$/.test(x))) add('countries', 'Countries must be ISO codes.');
  if (!Number.isInteger(c.ageMin) || !Number.isInteger(c.ageMax) || c.ageMin < 18 || c.ageMax > 65 || c.ageMin > c.ageMax) add('ageMin', 'Ages must be between 18 and 65.');
  if (!Number.isInteger(c.dailyBudgetCents) || c.dailyBudgetCents <= 0) add('dailyBudgetCents', 'Enter a daily budget above zero.');
  else if (c.dailyBudgetCents < (MIN_DAILY_CENTS[c.platform] ?? 100)) add('dailyBudgetCents', `This platform's minimum daily budget is ${(MIN_DAILY_CENTS[c.platform] / 100).toFixed(2)}.`);
  if (!/^[A-Z]{3}$/.test(c.currency)) add('currency', 'Choose a currency.');
  else if (!TWO_DECIMAL_CURRENCIES.includes(c.currency)) add('currency', `${c.currency} is not supported for ads yet: budgets are kept in cents, and currencies without cents would be off by 100×.`);
  const days = scheduledDays(c);
  if (days === null) add('endDate', 'Set a start and an end date; the end must not be before the start.');
  else if (days > MAX_DAYS) add('endDate', `Keep the schedule within ${MAX_DAYS} days so the maximum spend stays bounded.`);
  if (opts.today && ISO_DATE.test(c.startDate) && c.startDate < opts.today) add('startDate', 'The start date is in the past.');
  return issues;
}

export function createCampaign(config: CampaignConfig, isSample: boolean): CampaignState {
  return { status: 'draft', config, configHash: hashConfig(config), authorization: null, publications: [], isSample };
}

const LIVE: CampaignStatus[] = ['publishing', 'published', 'paused'];

function authorizationCovers(s: CampaignState): boolean {
  const a = s.authorization;
  const max = maxSpendCents(s.config);
  return !!a && a.configHash === s.configHash && max !== null && a.maxSpendCents >= max
    && s.config.dailyBudgetCents <= a.dailyBudgetCents && a.currency === s.config.currency;
}

/** Edit a campaign that is not live. Any edit drops the authorization. */
export function edit(s: CampaignState, patch: Partial<CampaignConfig>): CampaignState {
  if (LIVE.includes(s.status)) throw new CampaignError('live', 'This campaign is live. Pause it and use a budget change, or duplicate it.');
  // Keys present but undefined mean "not changed", never "erase".
  const defined = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as Partial<CampaignConfig>;
  const config = { ...s.config, ...defined, platform: s.config.platform };
  const configHash = hashConfig(config);
  if (configHash === s.configHash) return s;
  return { ...s, config, configHash, status: 'draft', authorization: null };
}

export function markReady(s: CampaignState, today?: string): CampaignState {
  if (s.status !== 'draft' && s.status !== 'ready' && s.status !== 'failed') throw new CampaignError('state', `Cannot validate a ${s.status} campaign.`);
  const issues = validateConfig(s.config, { today });
  if (issues.length) throw new CampaignError('invalid', issues.map(i => i.message).join(' '));
  return { ...s, status: 'ready', authorization: null };
}

/**
 * The user confirms the exact maximum spend they saw on the review screen.
 * The figure must equal the computed maximum, so an approval can never be
 * stretched over a bigger budget.
 */
export function authorize(s: CampaignState, a: { maxSpendCents: number; approvedBy: string; approvedAt: string }): CampaignState {
  if (s.isSample) throw new CampaignError('sample', 'Sample campaigns cannot be authorized for spend.');
  if (s.status !== 'ready') throw new CampaignError('state', 'Validate the campaign before authorizing it.');
  const max = maxSpendCents(s.config);
  if (max === null || a.maxSpendCents !== max) throw new CampaignError('mismatch', 'The confirmed maximum spend does not match this configuration. Review it again.');
  if (!a.approvedBy) throw new CampaignError('who', 'Authorization needs a user.');
  const statement = `Authorize up to ${(max / 100).toFixed(2)} ${s.config.currency} total (${(s.config.dailyBudgetCents / 100).toFixed(2)}/day, ${s.config.startDate} to ${s.config.endDate}) on ${s.config.platform}.`;
  return {
    ...s, status: 'authorized',
    authorization: { configHash: s.configHash, maxSpendCents: max, dailyBudgetCents: s.config.dailyBudgetCents, currency: s.config.currency, approvedBy: a.approvedBy, approvedAt: a.approvedAt, statement },
  };
}

export function revokeAuthorization(s: CampaignState): CampaignState {
  if (LIVE.includes(s.status)) throw new CampaignError('live', 'Pause the live campaign instead.');
  if (!s.authorization) return s;
  return { ...s, authorization: null, status: s.status === 'authorized' ? 'ready' : s.status };
}

/** An authorization is good for this long; after that the owner reviews and confirms again. */
export const AUTHORIZATION_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Start a publication. Same key twice returns the state unchanged.
 * With `now`, the config is validated again against today's date (a start
 * date that slipped into the past is refused) and an authorization older
 * than AUTHORIZATION_TTL_MS is refused.
 */
export function beginPublish(s: CampaignState, key: string, opts: { now?: Date } = {}): CampaignState {
  if (!key || key.length < 8) throw new CampaignError('key', 'A publish request needs an idempotency key.');
  if (s.publications.some(p => p.key === key)) return s;
  if (s.isSample) throw new CampaignError('sample', 'Sample campaigns never publish.');
  if (s.status !== 'authorized' && s.status !== 'failed') throw new CampaignError('state', 'Authorize the campaign before publishing.');
  if (!authorizationCovers(s)) throw new CampaignError('unauthorized', 'The campaign changed after it was authorized. Review and authorize it again.');
  if (s.publications.some(p => p.status !== 'failed')) throw new CampaignError('duplicate', 'This campaign has already been published.');
  if (opts.now) {
    const issues = validateConfig(s.config, { today: opts.now.toISOString().slice(0, 10) });
    if (issues.length) throw new CampaignError('invalid', `${issues.map(i => i.message).join(' ')} Edit the campaign and authorize it again.`);
    const age = opts.now.getTime() - Date.parse(s.authorization!.approvedAt);
    if (!(age >= 0 && age <= AUTHORIZATION_TTL_MS)) throw new CampaignError('expired', 'This authorization is more than 24 hours old. Review the campaign and authorize it again.');
  }
  return { ...s, status: 'publishing', publications: [...s.publications, { key, configHash: s.configHash, status: 'pending' }] };
}

export function publishSucceeded(s: CampaignState, key: string): CampaignState {
  const p = s.publications.find(x => x.key === key);
  if (!p || p.status !== 'pending' || s.status !== 'publishing') throw new CampaignError('state', 'No pending publication with this key.');
  return { ...s, status: 'published', publications: s.publications.map(x => x.key === key ? { ...x, status: 'published' } : x) };
}

export function publishFailed(s: CampaignState, key: string, error: string): CampaignState {
  const p = s.publications.find(x => x.key === key);
  if (!p || p.status !== 'pending' || s.status !== 'publishing') throw new CampaignError('state', 'No pending publication with this key.');
  return { ...s, status: 'failed', publications: s.publications.map(x => x.key === key ? { ...x, status: 'failed', error } : x) };
}

export function pause(s: CampaignState): CampaignState {
  if (s.status !== 'published') throw new CampaignError('state', 'Only a live campaign can be paused.');
  return { ...s, status: 'paused' };
}

export function resume(s: CampaignState): CampaignState {
  if (s.status !== 'paused') throw new CampaignError('state', 'Only a paused campaign can be resumed.');
  if (!authorizationCovers(s)) throw new CampaignError('unauthorized', 'Resuming needs an authorization that covers the current budget.');
  return { ...s, status: 'published' };
}

/**
 * Change the daily budget of a live or paused campaign.
 *
 * Lowering applies at once and also lowers the authorized total, so the
 * provider-side hard cap really goes down: the new total is what the old
 * budget could have spent up to today plus the new daily budget for the
 * remaining days (without `today`, the whole schedule at the new rate).
 * Raising the total beyond the authorization needs a fresh approval for the
 * exact new maximum.
 */
export function changeLiveBudget(
  s: CampaignState,
  dailyBudgetCents: number,
  approval?: { maxSpendCents: number; approvedBy: string; approvedAt: string },
  opts: { today?: string } = {},
): CampaignState {
  if (s.status !== 'published' && s.status !== 'paused') throw new CampaignError('state', 'Only live or paused campaigns take budget changes here.');
  if (!Number.isInteger(dailyBudgetCents) || dailyBudgetCents < (MIN_DAILY_CENTS[s.config.platform] ?? 100)) throw new CampaignError('invalid', 'Enter a daily budget at or above the platform minimum.');
  const config = { ...s.config, dailyBudgetCents };
  const configHash = hashConfig(config);
  const max = maxSpendCents(config)!;
  const a = s.authorization!;
  if (max <= a.maxSpendCents && dailyBudgetCents <= a.dailyBudgetCents) {
    const ceiling = Math.min(a.maxSpendCents, loweredCeiling(s.config, a.dailyBudgetCents, dailyBudgetCents, opts.today));
    return { ...s, config, configHash, authorization: { ...a, configHash, maxSpendCents: ceiling, dailyBudgetCents, statement: `Budget lowered; total limited to ${(ceiling / 100).toFixed(2)} ${config.currency}.` } };
  }
  if (!approval) throw new CampaignError('needs_authorization', `This raises the maximum spend to ${(max / 100).toFixed(2)} ${config.currency}. Authorize the increase first.`);
  if (approval.maxSpendCents !== max) throw new CampaignError('mismatch', 'The confirmed maximum spend does not match the new budget.');
  return {
    ...s, config, configHash,
    authorization: { ...a, configHash, maxSpendCents: max, dailyBudgetCents, approvedBy: approval.approvedBy, approvedAt: approval.approvedAt, statement: `Budget increase authorized up to ${(max / 100).toFixed(2)} ${config.currency} total.` },
  };
}

/** Old daily rate for the days already started, new rate for the rest. Never below the new full-schedule maximum. */
export function loweredCeiling(c: CampaignConfig, oldDaily: number, newDaily: number, today?: string): number {
  const days = scheduledDays(c)!;
  let elapsed = 0;
  if (today && ISO_DATE.test(today)) elapsed = Math.max(0, Math.min(days, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${c.startDate}T00:00:00Z`)) / 86_400_000) + 1));
  return elapsed * oldDaily + (days - elapsed) * newDaily;
}

/** Holds in every reachable state. Used by tests and the property checker. */
export function invariantViolations(s: CampaignState): string[] {
  const v: string[] = [];
  if (LIVE.includes(s.status) && !authorizationCovers(s)) v.push('live without a covering authorization');
  if (s.status === 'authorized' && !authorizationCovers(s)) v.push('authorized status without matching authorization');
  if (s.isSample && s.publications.length > 0) v.push('sample campaign has a publication');
  if (s.publications.filter(p => p.status !== 'failed').length > 1) v.push('more than one active publication');
  if (new Set(s.publications.map(p => p.key)).size !== s.publications.length) v.push('duplicate publication key');
  if (s.configHash !== hashConfig(s.config)) v.push('configHash out of date');
  return v;
}
