/**
 * Opportunity score: a transparent, weighted sum of normalized signals.
 * It ranks products for further research. It is NOT a probability of
 * commercial success and the UI must say so.
 */

export interface OpportunitySignals {
  distinctAdvertisers: number | null;
  creatives: number | null;
  longestRunDays: number | null;     // platform-reported delivery days, or observed days if unavailable
  activeShare: number | null;        // 0..1, share of ads still active
  countries: number | null;
  engagementPerAd: number | null;    // only when a provider reports engagement
  marginBps: number | null;          // contribution margin from Stage 2, if known
}

export type Weights = Record<keyof OpportunitySignals, number>;

export const DEFAULT_WEIGHTS: Weights = {
  distinctAdvertisers: 25,
  creatives: 15,
  longestRunDays: 20,
  activeShare: 15,
  countries: 10,
  engagementPerAd: 0,   // off by default: most ad libraries do not report it
  marginBps: 15,
};

/** Saturation points: a signal at or above this counts as full marks. */
const SATURATE: Record<keyof OpportunitySignals, number> = {
  distinctAdvertisers: 8,
  creatives: 25,
  longestRunDays: 60,
  activeShare: 1,
  countries: 6,
  engagementPerAd: 5000,
  marginBps: 6000,
};

export const SIGNAL_LABELS: Record<keyof OpportunitySignals, string> = {
  distinctAdvertisers: 'Distinct advertisers',
  creatives: 'Creatives observed',
  longestRunDays: 'Longest run (days)',
  activeShare: 'Share still active',
  countries: 'Countries targeted',
  engagementPerAd: 'Engagement per ad',
  marginBps: 'Contribution margin',
};

export interface ScorePart { key: keyof OpportunitySignals; label: string; raw: number | null; normalized: number | null; weight: number; points: number; }
export interface Score { score: number | null; parts: ScorePart[]; usedWeight: number; skipped: string[]; disclaimer: string; }

export function score(signals: OpportunitySignals, weights: Weights = DEFAULT_WEIGHTS): Score {
  const parts: ScorePart[] = [];
  let used = 0, total = 0;
  const skipped: string[] = [];
  for (const key of Object.keys(DEFAULT_WEIGHTS) as (keyof OpportunitySignals)[]) {
    const w = Math.max(0, weights[key] ?? 0);
    const raw = signals[key];
    if (raw === null || raw === undefined || !Number.isFinite(raw)) {
      parts.push({ key, label: SIGNAL_LABELS[key], raw: null, normalized: null, weight: w, points: 0 });
      if (w > 0) skipped.push(SIGNAL_LABELS[key]);
      continue;
    }
    const normalized = Math.max(0, Math.min(1, raw / SATURATE[key]));
    used += w;
    total += normalized * w;
    parts.push({ key, label: SIGNAL_LABELS[key], raw, normalized: Math.round(normalized * 100) / 100, weight: w, points: 0 });
  }
  // Re-scale over the weights that had data so missing signals neither add nor subtract.
  for (const p of parts) if (p.normalized !== null && used > 0) p.points = Math.round((p.normalized * p.weight / used) * 1000) / 10;
  return {
    score: used > 0 ? Math.round((total / used) * 100) : null,
    parts,
    usedWeight: used,
    skipped,
    disclaimer: 'A research ranking from ad-library signals. Not a prediction of sales or profit.',
  };
}
