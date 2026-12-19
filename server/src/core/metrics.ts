/**
 * Metric provenance. Every metric shown anywhere carries where it came from.
 * A metric that the provider did not supply is `unavailable` with value null —
 * never zero.
 */
export type Provenance = 'provider' | 'observed' | 'estimated' | 'derived' | 'unavailable';

export interface Metric<T = number | string | { lower: number; upper: number | null }> {
  value: T | null;
  provenance: Provenance;
  source?: string;       // provider id or description
  asOf?: string;         // ISO time the value refers to or was fetched
  method?: string;       // required for estimated/derived
  note?: string;
}

export const unavailable = (note?: string): Metric => ({ value: null, provenance: 'unavailable', note });

export function provider<T extends Metric['value']>(value: T | null | undefined, source: string, asOf: string, note?: string): Metric {
  if (value === null || value === undefined || (typeof value === 'number' && !Number.isFinite(value))) return { value: null, provenance: 'unavailable', source, note: note ?? `Not supplied by ${source}` };
  return { value, provenance: 'provider', source, asOf, note };
}

export function derived(value: number | null, method: string, asOf?: string): Metric {
  if (value === null || !Number.isFinite(value)) return { value: null, provenance: 'unavailable', method, note: 'An input is unavailable' };
  return { value, provenance: 'derived', method, asOf };
}

export function estimated(value: number | null, method: string, asOf?: string): Metric {
  if (!method) throw new Error('An estimated metric must state its method.');
  if (value === null || !Number.isFinite(value)) return { value: null, provenance: 'unavailable', method };
  return { value, provenance: 'estimated', method, asOf };
}

/** Rejects metrics that claim a value without a known source or that hide missing data. */
export function assertHonest(m: Metric): void {
  if (m.provenance === 'unavailable' && m.value !== null) throw new Error('Unavailable metric carries a value');
  if (m.provenance !== 'unavailable' && (m.value === null || m.value === undefined)) throw new Error('Available metric without a value');
  if ((m.provenance === 'estimated' || m.provenance === 'derived') && !m.method) throw new Error('Estimate without method');
  if (m.provenance === 'provider' && !m.source) throw new Error('Provider metric without source');
}

/** Ad-level metric keys this product understands. Sales, revenue, ROAS and profit are deliberately absent. */
export const AD_METRIC_KEYS = ['impressions', 'spend', 'reach', 'likes', 'comments', 'shares', 'views'] as const;
export type AdMetricKey = (typeof AD_METRIC_KEYS)[number];

export function observedDays(firstObserved: string, lastObserved: string): number {
  const a = Date.parse(firstObserved), b = Date.parse(lastObserved);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return 0;
  return Math.floor((b - a) / 86_400_000) + 1;
}

/** Days the platform reports the ad ran (delivery start to stop or to now). */
export function platformRunDays(start: string | null, end: string | null, nowIso: string): number | null {
  if (!start) return null;
  const a = Date.parse(start);
  const b = Date.parse(end ?? nowIso);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return null;
  return Math.floor((b - a) / 86_400_000) + 1;
}
