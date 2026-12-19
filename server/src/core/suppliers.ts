import { tokens, jaccard } from './grouping.js';

/**
 * Supplier matching and ranking. Deterministic; affiliate status is not an input.
 */

export interface SupplierOffer {
  provider: string;
  externalId: string;
  title: string;
  url: string;
  imageUrl: string | null;
  priceCents: number | null;
  currency: string | null;
  shippingCents: number | null;
  shipsTo: string[] | null;
  deliveryDays: { min: number; max: number } | null;
  rating: number | null;          // product rating 0..5
  reviews: number | null;
  orders: number | null;          // provider-reported order count, when supplied
  supplierName: string | null;
  supplierRating: number | null;  // store/supplier score as reported (provider scale)
  moq: number | null;
  variants: { name: string; options: string[] }[] | null;
  inventory: number | null;
  returns: string | null;
  updatedAt: string;
  isSample?: boolean;
}

export interface MatchResult {
  confidence: number;      // 0..1
  kind: 'exact' | 'likely' | 'similar' | 'weak';
  evidence: string[];
  conflicts: string[];
}

export function matchOffer(product: { name: string; keywords?: string[]; attributes?: string[] }, offer: SupplierOffer): MatchResult {
  const want = tokens(`${product.name} ${(product.keywords ?? []).join(' ')}`);
  const have = tokens(offer.title);
  const overlap = want.filter(t => have.includes(t));
  const sim = jaccard(want, have);
  const coverage = want.length ? overlap.length / want.length : 0;
  const evidence: string[] = [];
  const conflicts: string[] = [];
  if (overlap.length) evidence.push(`Title shares ${overlap.length} of ${want.length} product words: ${overlap.slice(0, 8).join(', ')}`);
  for (const attr of product.attributes ?? []) {
    const t = tokens(attr);
    if (t.length && t.every(x => have.includes(x))) evidence.push(`Mentions attribute “${attr}”`);
  }
  const confidence = Math.round(Math.min(1, coverage * 0.7 + sim * 0.3 + Math.min(0.1, (evidence.length - 1) * 0.05)) * 100) / 100;
  if (coverage < 0.5) conflicts.push('Fewer than half of the product words appear in the listing title.');
  if (offer.priceCents === null) conflicts.push('Price unavailable from provider.');
  const kind = confidence >= 0.85 ? 'exact' : confidence >= 0.65 ? 'likely' : confidence >= 0.4 ? 'similar' : 'weak';
  return { confidence, kind, evidence, conflicts };
}

export interface RankWeights { match: number; landedCost: number; delivery: number; rating: number; }
export const DEFAULT_RANK: RankWeights = { match: 40, landedCost: 30, delivery: 15, rating: 15 };

/**
 * Rank by match, landed cost (price + shipping), delivery and rating.
 * Missing values score neutral (0.5) instead of best or worst, and are listed.
 */
export function rankOffers<T extends { offer: SupplierOffer; match: MatchResult }>(items: T[], w: RankWeights = DEFAULT_RANK): (T & { rankScore: number })[] {
  const landed = items.map(i => i.offer.priceCents !== null ? i.offer.priceCents + (i.offer.shippingCents ?? 0) : null);
  const known = landed.filter((x): x is number => x !== null);
  const lo = Math.min(...known), hi = Math.max(...known);
  const total = w.match + w.landedCost + w.delivery + w.rating || 1;
  return items.map((item, idx) => {
    const l = landed[idx];
    const costScore = l === null || !known.length ? 0.5 : hi === lo ? 1 : 1 - (l - lo) / (hi - lo);
    const d = item.offer.deliveryDays;
    const deliveryScore = d ? Math.max(0, Math.min(1, 1 - (d.max - 5) / 30)) : 0.5;
    const ratingScore = item.offer.rating !== null ? item.offer.rating / 5 : 0.5;
    const s = (item.match.confidence * w.match + costScore * w.landedCost + deliveryScore * w.delivery + ratingScore * w.rating) / total;
    return { ...item, rankScore: Math.round(s * 1000) / 10 };
  }).sort((a, b) => b.rankScore - a.rankScore || a.offer.externalId.localeCompare(b.offer.externalId));
}
