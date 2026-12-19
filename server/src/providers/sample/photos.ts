import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { findRoot } from '../../config.js';
import { SAMPLE_PRODUCTS } from './catalog.js';

/**
 * Real product photos for the sample project, from assets/sample/<slug>.jpg (product) and
 * <slug>-lifestyle.jpg (in use). When a file is missing, callers fall back to the drawn
 * illustration. See assets/sample/PROMPTS.md.
 */
const MIME: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const cache = new Map<string, { bytes: Buffer; mime: string } | null>();

function load(name: string) {
  if (cache.has(name)) return cache.get(name)!;
  let found: { bytes: Buffer; mime: string } | null = null;
  for (const ext of Object.keys(MIME)) {
    const f = resolve(process.env.COMMERCEFORGE_SAMPLE_PHOTOS ?? resolve(findRoot(), 'assets', 'sample'), `${name}.${ext}`);
    if (existsSync(f)) { found = { bytes: readFileSync(f), mime: MIME[ext] }; break; }
  }
  // Cache hits forever; misses only in production, so a photo dropped in during development shows up at once.
  if (found || process.env.NODE_ENV === 'production') cache.set(name, found);
  return found;
}

/** The photo for a sample media variant: ads alternate between in-use and product shots, video ads prefer in-use; supplier listings use the product shot. */
export function samplePhoto(slug: string, variant: string): { bytes: Buffer; mime: string } | null {
  const p = SAMPLE_PRODUCTS.find(x => x.slug === slug);
  if (!p) return null;
  const product = load(slug);
  const lifestyle = load(`${slug}-lifestyle`);
  const idx = Number(variant);
  if (Number.isInteger(idx) && p.ads[idx]) {
    const preferLifestyle = p.ads[idx].format === 'video' || idx % 2 === 0;
    return (preferLifestyle ? lifestyle ?? product : product ?? lifestyle) ?? null;
  }
  return product ?? lifestyle ?? null;
}
