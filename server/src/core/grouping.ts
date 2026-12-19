/**
 * Deterministic product grouping. Ads that promote the same product are joined
 * by evidence that can be shown to the user: the same normalized landing page,
 * the same product slug, or strongly overlapping product words. No AI needed.
 * Manual overrides always win over the algorithm.
 */

export interface GroupableAd {
  id: string;
  advertiser: string | null;
  landingUrl: string | null;
  headline: string | null;
  body: string | null;
  platform: string;
}

export interface Evidence { kind: 'landing_page' | 'product_slug' | 'title_tokens' | 'manual'; detail: string; weight: number; }

export interface ProductGroup {
  key: string;
  name: string;
  adIds: string[];
  confidence: number; // 0..1, how strongly the evidence ties the members together
  evidence: Evidence[];
  conflicts: string[];
  advertisers: string[];
  platforms: string[];
}

const TRACKING = /^(utm_|fbclid$|gclid$|ttclid$|ref$|variant$|_pos$|_sid$|_ss$|mc_|sc_)/i;
const STOP = new Set(('the a an and or for with to of in on your you our my is it this that new now free get buy shop best ' +
  'sale off today only just more most one all from by at as be are was it\'s up out how what why who will can do').split(' '));

/** Normalize a landing URL: lowercase host without www, no tracking params, no trailing slash. */
export function normalizeUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const params = [...u.searchParams.entries()].filter(([k]) => !TRACKING.test(k)).sort(([a], [b]) => a.localeCompare(b));
    const path = decodeURIComponent(u.pathname).toLowerCase().replace(/\/+$/, '') || '/';
    const q = params.length ? '?' + params.map(([k, v]) => `${k}=${v}`).join('&') : '';
    return `${host}${path}${q}`;
  } catch {
    return null;
  }
}

/** Shopify-style product handle (/products/<slug>) or the last path segment. */
export function productSlug(raw: string | null | undefined): string | null {
  const n = normalizeUrl(raw);
  if (!n) return null;
  const path = n.split('?')[0].slice(n.indexOf('/'));
  const m = path.match(/\/products\/([^/]+)/);
  const seg = m ? m[1] : path.split('/').filter(Boolean).pop();
  if (!seg || seg.length < 4 || /^(index|home|shop|collections?|pages?)$/.test(seg)) return null;
  return seg.replace(/[-_]+/g, ' ').replace(/\b\d{6,}\b/g, '').trim() || null;
}

export function tokens(text: string | null | undefined): string[] {
  if (!text) return [];
  return [...new Set(text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(t => t.length > 2 && !STOP.has(t) && !/^\d+$/.test(t)))];
}

export function jaccard(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const A = new Set(a), B = new Set(b);
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}

const TITLE_THRESHOLD = 0.5;

/** Union-find with evidence on each join. Deterministic: inputs are sorted by id. */
export function groupAds(ads: GroupableAd[], overrides: Map<string, string | null> = new Map()): ProductGroup[] {
  const sorted = [...ads].sort((a, b) => a.id.localeCompare(b.id));
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r)!;
    let c = x;
    while (parent.get(c) !== r) { const n = parent.get(c)!; parent.set(c, r); c = n; }
    return r;
  };
  const joins: { a: string; b: string; ev: Evidence }[] = [];
  const union = (a: string, b: string, ev: Evidence) => {
    const ra = find(a), rb = find(b);
    joins.push({ a, b, ev });
    if (ra !== rb) parent.set(ra < rb ? rb : ra, ra < rb ? ra : rb);
  };

  const auto = sorted.filter(a => !overrides.has(a.id));
  for (const a of auto) parent.set(a.id, a.id);

  const byUrl = new Map<string, string>();
  const bySlug = new Map<string, string>();
  const tok = new Map<string, string[]>();
  for (const a of auto) {
    const url = normalizeUrl(a.landingUrl);
    if (url) {
      const seen = byUrl.get(url);
      if (seen) union(seen, a.id, { kind: 'landing_page', detail: url, weight: 0.9 }); else byUrl.set(url, a.id);
    }
    const slug = productSlug(a.landingUrl);
    if (slug && slug.split(' ').length >= 2) {
      const seen = bySlug.get(slug);
      if (seen) union(seen, a.id, { kind: 'product_slug', detail: slug, weight: 0.75 }); else bySlug.set(slug, a.id);
    }
    tok.set(a.id, tokens(`${a.headline ?? ''} ${slug ?? ''}`));
  }
  for (let i = 0; i < auto.length; i++) {
    for (let j = i + 1; j < auto.length; j++) {
      const s = jaccard(tok.get(auto[i].id)!, tok.get(auto[j].id)!);
      if (s >= TITLE_THRESHOLD) {
        const shared = tok.get(auto[i].id)!.filter(t => tok.get(auto[j].id)!.includes(t));
        union(auto[i].id, auto[j].id, { kind: 'title_tokens', detail: `${Math.round(s * 100)}% shared words: ${shared.slice(0, 6).join(', ')}`, weight: 0.4 + s * 0.3 });
      }
    }
  }

  const buckets = new Map<string, GroupableAd[]>();
  for (const a of auto) {
    const r = find(a.id);
    buckets.set(r, [...(buckets.get(r) ?? []), a]);
  }
  const groups: ProductGroup[] = [];
  const byId = new Map(sorted.map(a => [a.id, a]));
  for (const [root, members] of buckets) {
    const ids = new Set(members.map(m => m.id));
    const ev = dedupeEvidence(joins.filter(j => ids.has(j.a) && ids.has(j.b)).map(j => j.ev));
    groups.push(build(`auto:${root}`, members, ev));
  }
  // Manual overrides: group_key -> members; null means excluded.
  const manual = new Map<string, GroupableAd[]>();
  for (const [adId, key] of overrides) {
    const ad = byId.get(adId);
    if (!ad || key === null) continue;
    manual.set(key, [...(manual.get(key) ?? []), ad]);
  }
  for (const [key, members] of manual) {
    const existing = groups.find(g => g.key === key);
    if (existing) {
      const merged = [...existing.adIds.map(id => byId.get(id)!), ...members];
      Object.assign(existing, build(key, merged, [...existing.evidence, { kind: 'manual', detail: 'Corrected by a user', weight: 1 }]));
    } else {
      groups.push(build(key, members, [{ kind: 'manual', detail: 'Corrected by a user', weight: 1 }]));
    }
  }
  return groups.sort((a, b) => b.adIds.length - a.adIds.length || a.key.localeCompare(b.key));
}

function dedupeEvidence(ev: Evidence[]): Evidence[] {
  const seen = new Map<string, Evidence>();
  for (const e of ev) {
    const k = `${e.kind}:${e.detail}`;
    if (!seen.has(k) || seen.get(k)!.weight < e.weight) seen.set(k, e);
  }
  return [...seen.values()].sort((a, b) => b.weight - a.weight);
}

function build(key: string, members: GroupableAd[], evidence: Evidence[]): ProductGroup {
  const advertisers = [...new Set(members.map(m => m.advertiser).filter(Boolean) as string[])].sort();
  const platforms = [...new Set(members.map(m => m.platform))].sort();
  const domains = [...new Set(members.map(m => normalizeUrl(m.landingUrl)?.split('/')[0]).filter(Boolean))];
  const conflicts: string[] = [];
  if (members.length > 1 && domains.length > 1 && !evidence.some(e => e.kind === 'landing_page' || e.kind === 'manual')) {
    conflicts.push(`Landing pages on ${domains.length} different domains; confirm it is the same product.`);
  }
  if (members.length > 1 && !evidence.length) conflicts.push('No direct evidence links these ads.');
  const confidence = members.length === 1
    ? 1
    : Math.min(1, Math.max(...evidence.map(e => e.weight), 0) * (conflicts.length ? 0.8 : 1));
  return { key, name: groupName(members), adIds: members.map(m => m.id).sort(), confidence: Math.round(confidence * 100) / 100, evidence, conflicts, advertisers, platforms };
}

/** Name from the most common meaningful headline words, falling back to the slug. */
export function groupName(members: GroupableAd[]): string {
  // Most common landing-page slug wins; ties go to the shorter, then alphabetical, so the name
  // does not depend on the order the ads arrived in.
  const slugCounts = new Map<string, number>();
  for (const m of members) { const s = productSlug(m.landingUrl); if (s) slugCounts.set(s, (slugCounts.get(s) ?? 0) + 1); }
  const slug = [...slugCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length || a[0].localeCompare(b[0]))[0]?.[0];
  if (slug) return titleCase(slug);
  const counts = new Map<string, number>();
  for (const m of members) for (const t of tokens(m.headline)) counts.set(t, (counts.get(t) ?? 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3).map(([t]) => t);
  return top.length ? titleCase(top.join(' ')) : (members[0].headline ?? 'Unnamed product').slice(0, 60);
}

const titleCase = (s: string) => s.replace(/\b\w/g, c => c.toUpperCase());
