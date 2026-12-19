/** What the generators know about a project, assembled from the earlier stages. */
export interface GenContext {
  product: { name: string; category: string | null; keywords: string[]; attributes: string[]; notes: string | null };
  supplier: {
    title: string;
    variants: { name: string; options: string[] }[];
    deliveryDays: { min: number; max: number } | null;
    returns: string | null;
    shipsFrom: string | null;
  } | null;
  priceCents: number | null;
  currency: string;
  market: string;
  referenceAds: { id: string; platform: string; headline: string | null; body: string | null; cta: string | null; format: string; durationS: number | null; advertiser: string | null }[];
  images: string[];
  brand?: { name: string; palette: { primary: string; accent: string; background: string; surface: string; text: string }; voice: string; tagline: string } | null;
  storeUrl: string | null;
  style?: 'clean' | 'bold' | 'soft';
  seed: number;
}

/** Deterministic PRNG so template output is reproducible per seed. */
export function rng(seed: number) {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}

export function pick<T>(r: () => number, xs: T[]): T { return xs[Math.floor(r() * xs.length) % xs.length]; }

export function money(cents: number | null, currency: string): string {
  if (cents === null) return '';
  try { return new Intl.NumberFormat('en', { style: 'currency', currency }).format(cents / 100); } catch { return `${(cents / 100).toFixed(2)} ${currency}`; }
}
