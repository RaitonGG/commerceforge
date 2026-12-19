/**
 * Product trends from ad launch dates. Pure functions, no I/O.
 *
 * Everything here is counted from dates the ad libraries report (or, when a
 * library gives no start date, the day CommerceForge first saw the ad). It
 * never estimates sales, orders or revenue: a rising product is one that more
 * advertisers are launching ads for, nothing more.
 */

export const TREND_WEEKS = 12;
const DAY = 86_400_000;

export type Momentum = 'new' | 'rising' | 'steady' | 'cooling';
export type Competition = 'low' | 'medium' | 'high';

export interface TrendAd {
  platformStart: string | null;
  firstObserved: string;
  active: boolean | null;
  advertiser: string | null;
}

export interface Trend {
  /** Ads started in each of the last TREND_WEEKS weeks, oldest first. Null when no ad has a date. */
  weekly: number[] | null;
  /** Start of each week (YYYY-MM-DD), oldest first. */
  weekStarts: string[];
  /** Ads started in the last 14 days, and in the 14 days before. */
  recent: number;
  prior: number;
  /** 'platform' when every ad has a library start date, 'mixed' when some have none (those are left out). */
  basis: 'platform' | 'mixed' | null;
  firstStart: string | null;
  latestStart: string | null;
  datedAds: number;
  activeAds: number | null;
  momentum: Momentum | null;
  /** Why the tag was given, in plain words. */
  reason: string | null;
  competition: Competition | null;
  advertisers: number;
}

/** Only the library's own start date counts. The day we first saw an ad is when the user searched, not when it launched. */
function startOf(a: TrendAd): { t: number; from: 'platform' } | null {
  const p = a.platformStart ? Date.parse(a.platformStart) : NaN;
  return Number.isFinite(p) ? { t: p, from: 'platform' } : null;
}

export const normAdvertiser = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

export function competitionLevel(advertisers: number): Competition | null {
  if (advertisers <= 0) return null;
  if (advertisers <= 2) return 'low';
  if (advertisers <= 5) return 'medium';
  return 'high';
}

export function computeTrend(ads: TrendAd[], now: Date): Trend {
  const end = now.getTime();
  const windowStart = end - TREND_WEEKS * 7 * DAY;
  const weekStarts = Array.from({ length: TREND_WEEKS }, (_, i) => new Date(windowStart + i * 7 * DAY).toISOString().slice(0, 10));
  const advertisers = new Set(ads.map(a => normAdvertiser(a.advertiser)).filter(Boolean)).size;
  const known = ads.filter(a => a.active !== null);
  const activeAds = known.length ? known.filter(a => a.active === true).length : null;

  const starts = ads.map(startOf).filter((s): s is NonNullable<typeof s> => s !== null && s.t <= end);
  if (!starts.length) {
    return { weekly: null, weekStarts, recent: 0, prior: 0, basis: null, firstStart: null, latestStart: null, datedAds: 0, activeAds, momentum: null, reason: null, competition: competitionLevel(advertisers), advertisers };
  }
  const weekly = new Array(TREND_WEEKS).fill(0);
  for (const s of starts) {
    if (s.t < windowStart) continue;
    const i = Math.min(TREND_WEEKS - 1, Math.floor((s.t - windowStart) / (7 * DAY)));
    weekly[i]++;
  }
  const age = (t: number) => (end - t) / DAY;
  const recent = starts.filter(s => age(s.t) < 14).length;
  const prior = starts.filter(s => age(s.t) >= 14 && age(s.t) < 28).length;
  const first = Math.min(...starts.map(s => s.t));
  const latest = Math.max(...starts.map(s => s.t));
  const basis = starts.length === ads.length ? 'platform' : 'mixed';

  let momentum: Momentum;
  let reason: string;
  if (age(first) < 14) {
    momentum = 'new';
    reason = `First ad started ${Math.max(0, Math.floor(age(first)))} days ago.`;
  } else if (recent >= 2 && recent > prior) {
    momentum = 'rising';
    reason = `${recent} ads started in the last 14 days, ${prior} in the 14 days before.`;
  } else if (recent === 0 && (activeAds === 0 || age(latest) >= 28)) {
    momentum = 'cooling';
    reason = activeAds === 0 ? 'No ad is still running and none started in the last 14 days.' : `No new ad in ${Math.floor(age(latest))} days.`;
  } else {
    momentum = 'steady';
    reason = `${recent} ads started in the last 14 days, ${prior} in the 14 days before.`;
  }
  return {
    weekly, weekStarts, recent, prior, basis,
    firstStart: new Date(first).toISOString(), latestStart: new Date(latest).toISOString(),
    datedAds: starts.length, activeAds, momentum, reason, competition: competitionLevel(advertisers), advertisers,
  };
}

/** Sort key for the Trending board: products with no dates go last. */
export function trendRank(t: Trend): number {
  if (!t.weekly) return -1;
  const tag = { new: 2, rising: 3, steady: 1, cooling: 0 }[t.momentum!];
  return tag * 100000 + Math.min(t.recent, 999) * 100 + Math.min(99, Math.max(0, t.recent - t.prior));
}
