import { classifyHttp, ProviderError, type AiProvider, type ProviderContext } from '../types.js';

/**
 * CommerceForge AI: the built-in models of the hosted edition. They run on the
 * operator's Google Gemini API key (GEMINI_API_KEY) and are paid with AI
 * credits. Customers see only the CommerceForge names below; the processor is
 * named in the privacy notice (docs/PRIVACY.md).
 *
 * Google model codes and list prices were checked on Google's models and
 * pricing pages on 2026-12-19. gemini-3.8-flash is priced at its 2027 rate
 * ($1.50 / $7.50), the higher of the two published.
 */

export interface ManagedModel { id: string; name: string; blurb: string; google: string; inputPerMtok: number; outputPerMtok: number }

export const MANAGED_MODELS: ManagedModel[] = [
  { id: 'commerceforge-flash', name: 'CommerceForge Flash', blurb: 'Fast and light. Good for everyday drafts.', google: 'gemini-3.5-flash-lite', inputPerMtok: 0.30, outputPerMtok: 2.50 },
  { id: 'commerceforge-dropshipper', name: 'CommerceForge Dropshipper', blurb: 'Stronger writing for stores and ad scripts.', google: 'gemini-3.8-flash', inputPerMtok: 1.50, outputPerMtok: 7.50 },
  { id: 'commerceforge-retailer', name: 'CommerceForge Retailer', blurb: 'The most capable model, for your best products.', google: 'gemini-4-neon', inputPerMtok: 3.00, outputPerMtok: 15.00 },
];
export const DEFAULT_MANAGED_MODEL = 'commerceforge-flash';

/** Product images: Google "Nano Banana 2.1", $0.0336 per 1K image (paid tier, 2026-12-19). */
export const MANAGED_IMAGE = { id: 'commerceforge-image', name: 'CommerceForge Image', google: 'gemini-nano-banana-2.1', usdPerImage: 0.0336 };

export const managedModel = (id: string | null | undefined) => MANAGED_MODELS.find(m => m.id === id) ?? MANAGED_MODELS[0];

export function managedCostUsd(modelId: string, inputTokens: number | null, outputTokens: number | null): number | null {
  if (inputTokens === null || outputTokens === null) return null;
  const m = managedModel(modelId);
  return (inputTokens * m.inputPerMtok + outputTokens * m.outputPerMtok) / 1_000_000;
}

export const commerceforgeAi: AiProvider = {
  info: {
    id: 'commerceforge', name: 'CommerceForge AI', category: 'ai', status: 'implemented',
    summary: 'Built-in models, paid with your AI credits. Nothing to set up.',
    capabilities: ['Structured JSON output', 'Store copy', 'Creative scripts', 'Reference analysis', 'Product matching assist', 'Product images'],
    unsupported: ['Video generation'], credentials: [], approvals: [], limitations: [],
    costs: 'Uses AI credits: monthly credits from your plan, then credits you buy.', docsUrl: '', lastVerified: '2026-12-19',
  },
  defaultModel: DEFAULT_MANAGED_MODEL,
  async complete(ctx, model, req) {
    const m = managedModel(model);
    const key = ctx.credentials?.apiKey;
    if (!key) throw new ProviderError('missing_credentials', 'CommerceForge AI is not set up on this server.', 'commerceforge');
    let res;
    try {
      res = await ctx.fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m.google)}:generateContent`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, timeoutMs: 90_000,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: req.system }] },
          contents: [{ role: 'user', parts: [{ text: req.prompt }] }],
          generationConfig: { temperature: req.temperature ?? 0.7, maxOutputTokens: req.maxTokens ?? 4096, responseMimeType: 'application/json', responseJsonSchema: req.jsonSchema },
        }),
      });
    } catch (e) {
      const msg = (e as Error).message;
      throw new ProviderError(/abort/i.test(msg) ? 'timeout' : 'network', `CommerceForge AI: ${/abort/i.test(msg) ? 'request timed out' : msg}`, 'commerceforge', true);
    }
    if (res.status !== 200) throw rebrand(classifyHttp('Gemini', res.status, res.text));
    let data: any;
    try { data = JSON.parse(res.text); } catch { throw new ProviderError('provider_error', 'CommerceForge AI returned an invalid answer.', 'commerceforge', true); }
    const text = data.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? '').join('');
    if (!text) throw new ProviderError('provider_error', 'CommerceForge AI returned no content. Try again.', 'commerceforge', true);
    return { text, inputTokens: data.usageMetadata?.promptTokenCount ?? null, outputTokens: data.usageMetadata?.candidatesTokenCount ?? null, model: m.id };
  },
  async test(ctx) {
    if (!ctx.credentials?.apiKey) throw new ProviderError('missing_credentials', 'CommerceForge AI is not set up on this server.', 'commerceforge');
    return { ok: true, message: 'CommerceForge AI is ready.' };
  },
};

/** Provider errors name the upstream service; customers see CommerceForge AI instead. */
function rebrand(e: unknown): unknown {
  if (e instanceof ProviderError) return new ProviderError(e.kind, e.message.replace(/Gemini|Google/g, 'CommerceForge AI'), 'commerceforge', e.retryable);
  return e;
}

/** One product image as PNG bytes, through Gemini's OpenAI-compatible images endpoint. */
export async function generateManagedImage(ctx: ProviderContext, prompt: string): Promise<{ bytes: Buffer; mime: string; costUsd: number }> {
  const key = ctx.credentials?.apiKey;
  if (!key) throw new ProviderError('missing_credentials', 'CommerceForge AI is not set up on this server.', 'commerceforge');
  let res;
  try {
    res = await ctx.fetch('https://generativelanguage.googleapis.com/v1beta/openai/images/generations', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: MANAGED_IMAGE.google, prompt, n: 1, response_format: 'b64_json' }), timeoutMs: 120_000,
    });
  } catch (e) {
    throw new ProviderError('network', `CommerceForge AI: ${(e as Error).message}`, 'commerceforge', true);
  }
  if (res.status !== 200) throw rebrand(classifyHttp('Gemini', res.status, res.text));
  let b64: string | undefined;
  try { b64 = JSON.parse(res.text)?.data?.[0]?.b64_json; } catch { /* below */ }
  if (!b64) throw new ProviderError('provider_error', 'CommerceForge AI returned no image. Try a different description.', 'commerceforge', true);
  return { bytes: Buffer.from(b64, 'base64'), mime: 'image/png', costUsd: MANAGED_IMAGE.usdPerImage };
}
