import type { GenContext } from './context.js';
import { rng, pick } from './context.js';
import type { CreativeContent, ReferenceAnalysis } from './schemas.js';

/**
 * Template creative generator and reference analysis. It learns patterns
 * (hook type, format, length, CTA) from the reference ads' text and metadata
 * and writes ORIGINAL concepts; it never copies reference copy or media.
 */

export function hookType(text: string): string {
  const t = text.trim();
  if (/^pov\b/i.test(t)) return 'POV';
  if (/\?\s*$/.test(t) || /^(why|how|what|ever|do you|are you|is your)\b/i.test(t)) return 'Question';
  if (/\b(vs\.?|versus|before\s*\/\s*after|before and after)\b/i.test(t)) return 'Comparison';
  if (/^\d|\b\d+ (seconds|minutes|hours|days)\b/i.test(t)) return 'Number-led';
  if (/^(stop|don'?t|never|quit)\b/i.test(t)) return 'Pattern interrupt';
  if (/\b(my|me|i)\b/i.test(t)) return 'First person';
  return 'Statement';
}

function structureFor(format: string, body: string): string {
  if (/before|after/i.test(body)) return 'Before → after → product → CTA';
  if (format === 'video') return 'Hook → problem → product in use → CTA';
  return 'Single image with headline and benefit';
}

export function analyzeReferences(ctx: GenContext): ReferenceAnalysis {
  const patterns = ctx.referenceAds.map(a => {
    const hook = (a.headline ?? a.body ?? '').slice(0, 120);
    const body = `${a.headline ?? ''} ${a.body ?? ''}`;
    return {
      adId: a.id,
      hookType: hookType(hook),
      hook,
      format: a.format === 'video' ? `Video${a.durationS ? ` · ${Math.round(a.durationS)}s` : ''}` : a.format === 'image' ? 'Static image' : 'Unknown',
      structure: structureFor(a.format, body),
      framing: /cool|calm|easy|simple|hands-free|without/i.test(body) ? 'Problem → relief' : /room|home|desk|gym|commute/i.test(body) ? 'Lifestyle / setting' : 'Feature-led',
      emotion: /pov|vs|before/i.test(body) ? 'Playful, relatable' : /calm|cosy|cozy|golden|soft/i.test(body) ? 'Calm, aspirational' : 'Practical',
      cta: a.cta ?? 'Not stated',
      durationS: a.durationS,
      notes: a.platform === 'tiktok' ? 'Native, creator-style framing typical for TikTok.' : 'Feed-style framing typical for Meta placements.',
    };
  });
  const durations = patterns.map(p => p.durationS).filter((d): d is number => d !== null).sort((a, b) => a - b);
  const count = (xs: string[]) => [...xs.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map<string, number>()).entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const formats = count(patterns.map(p => p.format.startsWith('Video') ? 'Video' : p.format));
  return {
    patterns,
    summary: {
      dominantFormat: formats[0] ?? 'Unknown',
      medianDurationS: durations.length ? durations[Math.floor(durations.length / 2)] : null,
      commonHooks: count(patterns.map(p => p.hookType)).slice(0, 3),
      angles: count(patterns.map(p => p.framing)).slice(0, 3),
      ctas: count(patterns.map(p => p.cta)).slice(0, 3),
      takeaways: [
        durations.length ? `Keep videos near ${durations[Math.floor(durations.length / 2)]} seconds; the references cluster there.` : 'No video durations were available in the references.',
        `Open with a ${count(patterns.map(p => p.hookType))[0] ?? 'clear'} hook in the first second.`,
        'Show the product in use before stating features.',
        'Write new copy and use your own or licensed footage; reference ads are for pattern learning only.',
      ],
    },
  };
}

const ANGLES: CreativeContent['angle'][] = ['problem_solution', 'demonstration', 'lifestyle', 'feature', 'educational', 'ugc_style'];

export function generateConceptsTemplate(ctx: GenContext, count = 3, analysis?: ReferenceAnalysis): CreativeContent[] {
  const r = rng(ctx.seed * 31 + 11);
  const name = ctx.product.name;
  const lower = name.toLowerCase();
  const attrs = ctx.product.attributes;
  const brand = ctx.brand?.name ?? 'our store';
  const img = (i: number) => ctx.images.length ? ctx.images[i % ctx.images.length] : null;
  const med = analysis?.summary.medianDurationS ?? 18;
  const total = Math.max(9, Math.min(30, Math.round(med)));
  const order = [...ANGLES].sort(() => r() - 0.5);
  const preferred = analysis?.summary.commonHooks[0];

  const build = (angle: CreativeContent['angle'], i: number): CreativeContent => {
    const hooks: Record<CreativeContent['angle'], string[]> = {
      problem_solution: [`Still putting up with the old way?`, `This is the fix for your ${lower} problem`, `Stop settling for “it’ll do”`],
      demonstration: [`Watch what the ${lower} does in 10 seconds`, `Here’s the ${lower} in action`, `One ${lower}, three ways to use it`],
      lifestyle: [`My evenings since this arrived`, `POV: your routine, upgraded`, `The small thing that changed my mornings`],
      feature: [`${attrs[0] ? cap(attrs[0]) : 'Built for everyday use'}. That’s the point.`, `Three details that matter`, `Why the ${lower} works`],
      educational: [`How to choose a ${lower}`, `3 things to check before you buy a ${lower}`, `What nobody tells you about ${lower}s`],
      ugc_style: [`Okay, honest first impressions`, `I tried the ${lower} for a week`, `Unboxing the ${lower}`],
    };
    let hook = pick(r, hooks[angle]);
    if (preferred === 'POV' && angle === 'lifestyle') hook = `POV: you finally got a ${lower}`;
    if (preferred === 'Question' && angle === 'problem_solution') hook = `Ever wish your ${lower.split(' ').pop()} just worked?`;
    const featureLine = attrs.length ? attrs.slice(0, 2).join(' · ') : 'Simple to use';
    const sceneSets: Record<CreativeContent['angle'], [string, string, string][]> = {
      problem_solution: [['Close-up of the everyday frustration the product solves', hook, hook], ['Product revealed on a clean surface', name, `Meet the ${lower}.`], ['Product in use, relaxed pacing', featureLine, `${featureLine}.`], ['Product with brand mark and CTA', `Shop ${brand}`, 'Tap to see options.']],
      demonstration: [['Hands pick up the product', hook, hook], ['Step 1: setup in one motion', 'Step 1', 'Set it up in seconds.'], ['Step 2: in use, close-up of the key detail', featureLine, `${featureLine}.`], ['Result shot and CTA', 'See it in action', 'Get yours from the link.']],
      lifestyle: [['Warm, natural-light scene of the setting', hook, hook], ['Product in the scene, slow push-in', name, 'It just fits in.'], ['Detail shot of the product', featureLine, featureLine + '.'], ['Calm end card with brand', brand, 'Find it at the link.']],
      feature: [['Bold title card over product', hook, hook], ['Detail 1 macro shot', attrs[0] ?? 'Thoughtful design', attrs[0] ?? 'Thoughtful design.'], ['Detail 2 macro shot', attrs[1] ?? 'Easy to use', attrs[1] ?? 'Easy to use.'], ['Product hero and CTA', 'Shop now', 'Shop now.']],
      educational: [['Text-led title card', hook, hook], ['Tip 1 with product shot', 'Check the build', 'First, check how it’s built.'], ['Tip 2 with product in use', 'Check daily comfort', 'Then, think about everyday use.'], ['Summary + product', name, `That’s why we picked the ${lower}.`]],
      ugc_style: [['Selfie-style framing, product in hand', hook, hook], ['Unboxing, natural light', 'First look', 'First look — here’s what’s in the box.'], ['Using it, handheld camera', featureLine, `${featureLine}. Pretty handy.`], ['Product held to camera', 'Link below', 'Link’s below if you want one.']],
    };
    const motions: CreativeContent['scenes'][number]['motion'][] = ['zoom_in', 'pan_left', 'zoom_out', 'still'];
    const per = Math.round((total / 4) * 10) / 10;
    const scenes = sceneSets[angle].map(([visual, onScreenText, voiceover], k) => ({ durationS: per, visual, onScreenText: onScreenText.slice(0, 90), voiceover, image: img(i + k), motion: motions[k] }));
    const primary = `${/[.!?]$/.test(hook.trim()) ? hook.trim() : `${hook.trim()}.`} The ${name} from ${brand}: ${featureLine.toLowerCase()}. ${ctx.supplier?.deliveryDays ? `Estimated delivery: ${ctx.supplier.deliveryDays.min}–${ctx.supplier.deliveryDays.max} business days.` : ''}`.replace(/\s+/g, ' ').trim();
    const title = `${angleLabel(angle)} · ${name}`;
    return {
      title: title.slice(0, 80),
      angle,
      hook: hook.slice(0, 120),
      script: scenes.map((s, k) => `Scene ${k + 1} (${s.durationS}s) — ${s.visual}\nVO: ${s.voiceover}\nText: ${s.onScreenText}`).join('\n\n'),
      scenes,
      headline: pick(r, [name, `The ${lower}, simplified`, `Meet the ${lower}`]).slice(0, 60),
      primaryText: primary.slice(0, 500),
      description: featureLine.slice(0, 120),
      cta: 'Shop now',
      platformCopy: { meta: { primaryText: primary.slice(0, 500), headline: name.slice(0, 40) }, tiktok: { adText: `${hook}`.slice(0, 100) } },
      durationS: Math.round(per * 4 * 10) / 10,
      aspect: '9:16',
      captionStyle: angle === 'ugc_style' || angle === 'lifestyle' ? 'karaoke' : angle === 'educational' ? 'lower_third' : 'bold_center',
      rationale: `${angleLabel(angle)} angle${analysis ? `, ${analysis.summary.dominantFormat.toLowerCase()} format and ~${total}s length learned from ${analysis.patterns.length} reference ad${analysis.patterns.length === 1 ? '' : 's'}` : ''}. Copy uses only facts saved in the project.`,
    };
  };
  return order.slice(0, count).map(build);
}

export function angleLabel(a: CreativeContent['angle']): string {
  return { demonstration: 'Demonstration', problem_solution: 'Problem → solution', lifestyle: 'Lifestyle', educational: 'Educational', feature: 'Feature focus', ugc_style: 'Creator style' }[a];
}

function cap(s: string) { return s.charAt(0).toUpperCase() + s.slice(1); }
