/**
 * Copy checks shared by store and creative QA. Flags wording that needs
 * substantiation or is not allowed: health claims, guarantees, invented
 * scarcity, fake discounts, unverifiable superlatives and testimonials.
 */

export interface ClaimFlag { severity: 'block' | 'warn'; rule: string; match: string; advice: string; }

const RULES: { rule: string; severity: 'block' | 'warn'; re: RegExp; advice: string }[] = [
  { rule: 'health_claim', severity: 'block', re: /\b(cure[sd]?|heal(s|ing)?|treat(s|ment)?|pain relief|relieves? pain|clinically (proven|tested)|doctor[- ]recommended|fda[- ]approved|medical[- ]grade|detox|anti[- ]?anxiety|weight loss)\b/i, advice: 'Health and medical claims need regulatory substantiation. Remove or rephrase as a plain description.' },
  { rule: 'guarantee', severity: 'warn', re: /\b(guarantee[sd]?|100% (safe|effective)|risk[- ]free|money[- ]back)\b/i, advice: 'Only promise what your store policy actually offers.' },
  { rule: 'scarcity', severity: 'block', re: /\b(only \d+ left|selling out|almost gone|limited stock|ends (tonight|today|soon)|last chance|while supplies last|\d+ people (are )?(viewing|bought))\b/i, advice: 'Do not invent scarcity, stock levels or deadlines.' },
  { rule: 'fake_discount', severity: 'block', re: /\b(was \$?\d+|originally \$?\d+|\d{2,3}% off|save \d{2,3}%|compare at)\b/i, advice: 'Show a former price only if the product really sold at it.' },
  { rule: 'superlative', severity: 'warn', re: /\b(#1|number one|best[- ]selling|world'?s (best|first)|the best\b|most (powerful|advanced)|unbeatable)\b/i, advice: 'Superlatives need evidence. Prefer a concrete, checkable fact.' },
  { rule: 'comparison', severity: 'warn', re: /\b\d{1,3}% (quieter|faster|stronger|better|longer|more)\b/i, advice: 'Comparative numbers need a documented test.' },
  { rule: 'testimonial', severity: 'block', re: /(★{3,}|\b\d(\.\d)? stars?\b|\b(rated|reviewed) by \d|“[^”]{10,}” ?[-—] ?[A-Z][a-z]+)/, advice: 'Do not invent ratings, reviews or customer quotes.' },
  { rule: 'personal_experience', severity: 'block', re: /\b(I('ve| have)? (tried|used|been using|tested)|honest (first )?(impressions|review)|changed my (life|mornings|evenings|routine)|since (this|it) arrived|my (evenings|mornings) since|game[- ]changer for me)\b/i, advice: 'First-person experience reads as a testimonial. Use it only if a real person who used the product says it on camera with their consent; otherwise describe the product.' },
  { rule: 'free_shipping', severity: 'warn', re: /\bfree (shipping|delivery)\b/i, advice: 'Only claim free shipping if your store settings offer it.' },
];

export function checkClaims(text: string): ClaimFlag[] {
  const flags: ClaimFlag[] = [];
  for (const r of RULES) {
    const m = text.match(r.re);
    if (m) flags.push({ severity: r.severity, rule: r.rule, match: m[0], advice: r.advice });
  }
  return flags;
}

export function checkAll(texts: string[]): ClaimFlag[] {
  const seen = new Set<string>();
  return texts.flatMap(checkClaims).filter(f => { const k = `${f.rule}:${f.match.toLowerCase()}`; if (seen.has(k)) return false; seen.add(k); return true; });
}
