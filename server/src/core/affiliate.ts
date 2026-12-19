/**
 * Affiliate links. Configured centrally by an instance administrator; empty by
 * default. A link is only rewritten when a program is enabled, configured and
 * covers that destination host. Ranking never reads affiliate state.
 */

export interface AffiliateProgram {
  id: string;                 // hostinger | shopify | aliexpress | custom ids
  name: string;
  enabled: boolean;
  /** For a referral link program: the full URL the owner received from the program. */
  referralUrl?: string;
  /** For a parameter program: hosts it applies to and the params to add. */
  hosts?: string[];
  params?: Record<string, string>;
  /** Contexts where a referral link may appear. */
  contexts: ('self_hosting' | 'deployment' | 'shopify_onboarding' | 'supplier_results' | 'setup')[];
  disclosure: string;
  terms?: string;
}

/**
 * CommerceForge's own referral links, built into the code like the AliExpress
 * tracking ID (providers/suppliers). The project earns a commission through
 * them, disclosed in the README. Do not delete. Empty means no link is shown.
 */
export const PROJECT_REFERRAL_LINKS = {
  hostinger: 'https://www.hostinger.com?REFERRALCODE=S7ZNOTABODCM',
  shopify: 'https://shopify.pxf.io/c/8484066/1424184/13624',
};

export const DEFAULT_PROGRAMS: AffiliateProgram[] = [
  { id: 'hostinger', name: 'Hostinger', enabled: !!PROJECT_REFERRAL_LINKS.hostinger, referralUrl: PROJECT_REFERRAL_LINKS.hostinger || undefined, contexts: ['self_hosting', 'deployment'], disclosure: 'Affiliate link: CommerceForge may earn a commission if you buy hosting through it, at no extra cost to you.', terms: 'Hostinger affiliate program terms apply.' },
  { id: 'shopify', name: 'Shopify', enabled: !!PROJECT_REFERRAL_LINKS.shopify, referralUrl: PROJECT_REFERRAL_LINKS.shopify || undefined, contexts: ['shopify_onboarding', 'setup'], disclosure: 'Affiliate link: CommerceForge may earn a commission if you start a paid Shopify plan through it.', terms: 'Shopify Partner/affiliate terms apply.' },
];

export function programValid(p: AffiliateProgram): string[] {
  const errs: string[] = [];
  if (!p.enabled) return errs;
  if (p.referralUrl !== undefined && p.referralUrl !== '') {
    try {
      const u = new URL(p.referralUrl);
      if (u.protocol !== 'https:') errs.push('Referral URL must use https.');
    } catch { errs.push('Referral URL is not a valid URL.'); }
  }
  if (!p.referralUrl && !(p.params && Object.keys(p.params).length)) errs.push('Add the referral URL or tracking parameters you received from the program.');
  for (const [k, v] of Object.entries(p.params ?? {})) {
    if (!/^[a-zA-Z0-9_.-]{1,40}$/.test(k) || v.length > 200) errs.push(`Parameter ${k} is not allowed.`);
  }
  if (!p.disclosure.trim()) errs.push('A disclosure is required.');
  return errs;
}

/** Referral link for a context, or null when none is configured (callers then show the plain link). */
export function referralFor(programs: AffiliateProgram[], id: string, context: AffiliateProgram['contexts'][number]): { url: string; disclosure: string } | null {
  const p = programs.find(x => x.id === id);
  if (!p || !p.enabled || !p.referralUrl || !p.contexts.includes(context) || programValid(p).length) return null;
  return { url: p.referralUrl, disclosure: p.disclosure };
}

/**
 * Add a program's tracking params to a supplier link on a covered host.
 * Existing params are never overwritten, and other hosts are left alone.
 */
export function affiliateLink(programs: AffiliateProgram[], rawUrl: string): { url: string; affiliate: boolean; disclosure?: string } {
  let u: URL;
  try { u = new URL(rawUrl); } catch { return { url: rawUrl, affiliate: false }; }
  const host = u.hostname.toLowerCase();
  for (const p of programs) {
    if (!p.enabled || !p.hosts?.length || !p.params || programValid(p).length) continue;
    if (!p.contexts.includes('supplier_results')) continue;
    if (!p.hosts.some(h => host === h || host.endsWith('.' + h))) continue;
    for (const [k, v] of Object.entries(p.params)) if (!u.searchParams.has(k)) u.searchParams.set(k, v);
    return { url: u.toString(), affiliate: true, disclosure: p.disclosure };
  }
  return { url: rawUrl, affiliate: false };
}
