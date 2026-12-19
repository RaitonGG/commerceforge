import { z } from 'zod';

/** Shared output schemas. Template and AI generators both return these shapes. */

export const BrandSchema = z.object({
  name: z.string().min(1).max(60),
  nameOptions: z.array(z.string().max(60)).max(8),
  tagline: z.string().max(140),
  positioning: z.string().max(400),
  audience: z.string().max(400),
  voice: z.string().max(200),
  palette: z.object({ primary: z.string(), accent: z.string(), background: z.string(), surface: z.string(), text: z.string() }),
  typography: z.object({ display: z.string(), body: z.string() }),
  visualDirection: z.string().max(400),
  domainIdeas: z.array(z.string().max(80)).max(8),
});

export const StoreSchema = z.object({
  brand: BrandSchema,
  style: z.enum(['clean', 'bold', 'soft']),
  product: z.object({
    title: z.string().max(120),
    subtitle: z.string().max(200),
    description: z.string().max(2000),
    benefits: z.array(z.object({ title: z.string().max(80), body: z.string().max(300) })).max(6),
    specs: z.array(z.object({ label: z.string().max(60), value: z.string().max(120) })).max(12),
    variants: z.array(z.object({ name: z.string(), options: z.array(z.string()) })).max(4),
    priceCents: z.number().int().nullable(),
    currency: z.string(),
  }),
  home: z.object({ headline: z.string().max(120), subhead: z.string().max(240), cta: z.string().max(40) }),
  howItWorks: z.array(z.object({ title: z.string().max(60), body: z.string().max(200) })).max(4),
  faq: z.array(z.object({ q: z.string().max(160), a: z.string().max(600) })).max(10),
  pages: z.object({
    about: z.string().max(1500),
    contact: z.string().max(600),
    shipping: z.string().max(2000),
    returns: z.string().max(2000),
    privacy: z.string().max(4000),
    terms: z.string().max(4000),
  }),
  seo: z.object({ title: z.string().max(70), description: z.string().max(160), handle: z.string().max(80) }),
  images: z.object({ hero: z.string().nullable(), gallery: z.array(z.string()).max(8) }),
  notices: z.array(z.string()),
});
export type StoreContent = z.infer<typeof StoreSchema>;

export const SceneSchema = z.object({
  durationS: z.number().min(0.5).max(20),
  visual: z.string().max(300),
  onScreenText: z.string().max(90),
  voiceover: z.string().max(300),
  image: z.string().nullable(),
  motion: z.enum(['zoom_in', 'zoom_out', 'pan_left', 'pan_right', 'still']),
});

export const CreativeSchema = z.object({
  title: z.string().max(80),
  angle: z.enum(['demonstration', 'problem_solution', 'lifestyle', 'educational', 'feature', 'ugc_style']),
  hook: z.string().max(120),
  script: z.string().max(2000),
  scenes: z.array(SceneSchema).min(2).max(8),
  headline: z.string().max(60),
  primaryText: z.string().max(500),
  description: z.string().max(120),
  cta: z.string().max(30),
  platformCopy: z.object({ meta: z.object({ primaryText: z.string().max(500), headline: z.string().max(40) }), tiktok: z.object({ adText: z.string().max(100) }) }),
  durationS: z.number(),
  aspect: z.enum(['9:16', '1:1', '4:5', '16:9']),
  captionStyle: z.enum(['bold_center', 'lower_third', 'karaoke']),
  rationale: z.string().max(400),
});
export type CreativeContent = z.infer<typeof CreativeSchema>;

export const ConceptBatchSchema = z.object({ concepts: z.array(CreativeSchema).min(1).max(6) });

export const ReferencePatternSchema = z.object({
  adId: z.string(),
  hookType: z.string(),
  hook: z.string(),
  format: z.string(),
  structure: z.string(),
  framing: z.string(),
  emotion: z.string(),
  cta: z.string(),
  durationS: z.number().nullable(),
  notes: z.string(),
});
export const ReferenceAnalysisSchema = z.object({
  patterns: z.array(ReferencePatternSchema),
  summary: z.object({ dominantFormat: z.string(), medianDurationS: z.number().nullable(), commonHooks: z.array(z.string()), angles: z.array(z.string()), ctas: z.array(z.string()), takeaways: z.array(z.string()) }),
});
export type ReferenceAnalysis = z.infer<typeof ReferenceAnalysisSchema>;

export const jsonSchema = (s: z.ZodType) => z.toJSONSchema(s, { target: 'draft-7' }) as Record<string, unknown>;
