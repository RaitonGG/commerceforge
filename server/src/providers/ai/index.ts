import { commerceforgeAi } from './managed.js';
import { classifyHttp, ProviderError, type AiProvider, type ProviderInfo, type ProviderContext, type AiRequest } from '../types.js';

/**
 * AI providers. Each is a thin HTTP adapter over the provider's official API,
 * authenticated with the user's own API key. Consumer subscriptions are not a
 * supported authorization method.
 */

const base = (p: Partial<ProviderInfo> & Pick<ProviderInfo, 'id' | 'name' | 'summary' | 'docsUrl' | 'credentials' | 'costs'>): ProviderInfo => ({
  category: 'ai', status: 'implemented_unverified',
  capabilities: ['Structured JSON output', 'Store copy', 'Creative scripts', 'Reference analysis', 'Product matching assist'],
  unsupported: ['Image generation', 'Video generation'], approvals: [], limitations: [], lastVerified: null, ...p,
});

async function postJson(ctx: ProviderContext, provider: string, url: string, headers: Record<string, string>, body: unknown, timeoutMs = 90_000) {
  let res;
  try {
    res = await ctx.fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), timeoutMs });
  } catch (e) {
    const msg = (e as Error).message;
    throw new ProviderError(/abort/i.test(msg) ? 'timeout' : 'network', `${provider}: ${/abort/i.test(msg) ? 'request timed out' : msg}`, provider, true);
  }
  if (res.status < 200 || res.status >= 300) throw classifyHttp(provider, res.status, res.text);
  try { return JSON.parse(res.text); } catch { throw new ProviderError('provider_error', `${provider} returned invalid JSON.`, provider, true); }
}

function need(ctx: ProviderContext, provider: string, key: string): string {
  const v = ctx.credentials?.[key];
  if (!v) throw new ProviderError('missing_credentials', `${provider} needs ${key}. Add it under Integrations.`, provider);
  return v;
}

/** Current API version per docs/PROVIDER_RESEARCH.md (2026-12). */
export const ANTHROPIC_VERSION = '2026-10-21';

export const anthropic: AiProvider = {
  info: base({ id: 'anthropic', name: 'Anthropic Claude', summary: 'Claude models via the Anthropic Messages API.', docsUrl: 'https://platform.claude.com/docs/en/api/messages', credentials: [{ key: 'apiKey', label: 'API key', secret: true, placeholder: 'sk-ant-…' }, { key: 'model', label: 'Default model', secret: false, optional: true, placeholder: 'claude-sonnet-5-5' }], costs: 'Billed by Anthropic per token on your API account.' }),
  defaultModel: 'claude-sonnet-5-5',
  async complete(ctx, model, req) {
    const key = need(ctx, 'Anthropic', 'apiKey');
    const tool = { name: req.schemaName, description: 'Return the result in this exact structure.', input_schema: req.jsonSchema };
    const data = await postJson(ctx, 'Anthropic', 'https://api.anthropic.com/v1/messages', { authorization: `Bearer ${key}`, 'anthropic-version': ANTHROPIC_VERSION }, {
      // anthropic-version 2026-10-21 rejects temperature/top_p/top_k, so none are sent.
      model, max_tokens: req.maxTokens ?? 4096, system: req.system,
      messages: [{ role: 'user', content: req.prompt }], tools: [tool], tool_choice: { type: 'tool', name: req.schemaName },
    });
    const block = (data.content ?? []).find((b: { type: string }) => b.type === 'tool_use');
    if (!block) throw new ProviderError('provider_error', 'Anthropic returned no structured output.', 'anthropic', true);
    return { text: JSON.stringify(block.input), inputTokens: data.usage?.input_tokens ?? null, outputTokens: data.usage?.output_tokens ?? null, model: data.model ?? model };
  },
  async test(ctx) {
    const key = need(ctx, 'Anthropic', 'apiKey');
    const r = await ctx.fetch('https://api.anthropic.com/v1/models?limit=1', { headers: { authorization: `Bearer ${key}`, 'anthropic-version': ANTHROPIC_VERSION } });
    if (r.status !== 200) throw classifyHttp('Anthropic', r.status, r.text);
    return { ok: true, message: 'Anthropic API key accepted.' };
  },
};

function openAiLike(id: string, name: string, defaultBase: string, docsUrl: string, defaultModel: string, opts: { keyOptional?: boolean; summary: string; costs: string }): AiProvider {
  return {
    info: base({
      id, name, summary: opts.summary, docsUrl, costs: opts.costs,
      credentials: [
        { key: 'apiKey', label: 'API key', secret: true, optional: opts.keyOptional },
        // The base URL is only required where there is no real default (the generic OpenAI-compatible endpoint).
        { key: 'baseUrl', label: 'Base URL', secret: false, optional: id !== 'openai_compatible', placeholder: defaultBase },
        { key: 'model', label: 'Default model', secret: false, optional: true, placeholder: defaultModel },
      ],
      limitations: id === 'ollama' ? ['Runs on your own hardware; quality depends on the local model.', 'Structured output depends on model support for JSON mode.'] : [],
    }),
    defaultModel,
    async complete(ctx, model, req: AiRequest) {
      const key = opts.keyOptional ? ctx.credentials?.apiKey : need(ctx, name, 'apiKey');
      const url = cleanBase(ctx.credentials?.baseUrl || defaultBase) + '/chat/completions';
      // Ollama: nobody chose a model and the built-in default isn't pulled, so use one that is installed.
      if (id === 'ollama' && model === defaultModel) {
        const installed = await listModels(ctx, cleanBase(ctx.credentials?.baseUrl || defaultBase), key).catch((): string[] => []);
        if (installed.length && !hasModel(installed, model)) model = installed[0];
      }
      const data = await postJson(ctx, name, url, key ? { authorization: `Bearer ${key}` } : {}, {
        model,
        messages: [{ role: 'system', content: req.system }, { role: 'user', content: req.prompt }],
        temperature: req.temperature ?? 0.7,
        max_completion_tokens: req.maxTokens ?? 4096,
        response_format: { type: 'json_schema', json_schema: { name: req.schemaName, schema: req.jsonSchema, strict: false } },
        // Local thinking models (gemma, qwen, deepseek-r1) otherwise spend the whole token budget reasoning
        // and return no answer. These are structured-output tasks, so thinking adds time, not quality.
        ...(id === 'ollama' ? { reasoning_effort: 'none' } : {}),
      });
      const choice = data.choices?.[0];
      const text = choice?.message?.content;
      if (typeof text !== 'string' || !text.trim()) {
        if (choice?.finish_reason === 'length') throw new ProviderError('provider_error', `${name} ran out of tokens before answering (model ${model}). Try a model without thinking, or a shorter request.`, id, true);
        throw new ProviderError('provider_error', `${name} returned no content.`, id, true);
      }
      return { text, inputTokens: data.usage?.prompt_tokens ?? null, outputTokens: data.usage?.completion_tokens ?? null, model: data.model ?? model };
    },
    async test(ctx) {
      const key = opts.keyOptional ? ctx.credentials?.apiKey : need(ctx, name, 'apiKey');
      const url = cleanBase(ctx.credentials?.baseUrl || defaultBase) + '/models';
      const r = await ctx.fetch(url, { headers: key ? { authorization: `Bearer ${key}` } : {} });
      if (r.status !== 200) throw classifyHttp(name, r.status, r.text);
      if (id === 'ollama') {
        let installed: string[] = [];
        try { installed = ((JSON.parse(r.text)?.data ?? []) as { id: string }[]).map(m => m.id).filter(m => !/embed/i.test(m)); } catch { /* ignore */ }
        if (!installed.length) throw new ProviderError('bad_request', 'Ollama is running but has no models. In a terminal run “ollama pull gemma3” (or any model), then test again.', id);
        const chosen = ctx.credentials?.model;
        if (chosen && !hasModel(installed, chosen)) throw new ProviderError('bad_request', `Ollama has no model called “${chosen}”. Installed: ${installed.slice(0, 5).join(', ')}${installed.length > 5 ? ` and ${installed.length - 5} more` : ''}. Put one of these in Default model, or run “ollama pull ${chosen}”.`, id);
        return { ok: true, message: `Ollama reachable. Using ${chosen || installed[0]}${installed.length > 1 ? ` (${installed.length} installed)` : ''}.` };
      }
      return { ok: true, message: `${name} reachable.` };
    },
  };
}

/** Ollama treats “gemma3” and “gemma3:latest” as the same model. */
const bare = (m: string) => m.replace(/:latest$/, '');
const hasModel = (installed: string[], m: string) => installed.some(i => bare(i) === bare(m));

async function listModels(ctx: ProviderContext, base: string, key?: string): Promise<string[]> {
  const r = await ctx.fetch(base + '/models', { headers: key ? { authorization: `Bearer ${key}` } : {} });
  if (r.status !== 200) return [];
  return ((JSON.parse(r.text)?.data ?? []) as { id: string }[]).map(m => m.id).filter(m => !/embed/i.test(m)); // embedding models can't chat
}

export const openai = openAiLike('openai', 'OpenAI', 'https://api.openai.com/v1', 'https://developers.openai.com/api/reference/resources/chat', 'gpt-5-mini', { summary: 'OpenAI models via Chat Completions with JSON schema output.', costs: 'Billed by OpenAI per token on your API account.' });
export const openaiCompatible = openAiLike('openai_compatible', 'OpenAI-compatible endpoint', 'https://example-endpoint/v1', 'https://developers.openai.com/api/reference/resources/chat', 'your-model', { keyOptional: true, summary: 'Any service exposing an OpenAI-compatible /chat/completions API (OpenRouter, Together, vLLM…).', costs: 'Set by the endpoint you use.' });
/** Base URL without query, fragment or trailing slash, so a path cannot be smuggled past the endpoint suffix. */
function cleanBase(raw: string) {
  try { const u = new URL(raw); u.hash = ''; u.search = ''; return u.toString().replace(/\/$/, ''); } catch { return raw.replace(/[?#].*$/, '').replace(/\/$/, ''); }
}

export const ollama = openAiLike('ollama', 'Ollama (local)', 'http://localhost:11434/v1', 'https://docs.ollama.com/api/openai-compatibility', 'llama3.1', { keyOptional: true, summary: 'Local models through Ollama’s OpenAI-compatible API.', costs: 'Free to call; runs on your hardware.' });

export const gemini: AiProvider = {
  info: base({ id: 'gemini', name: 'Google Gemini', summary: 'Gemini models via the Gemini API generateContent endpoint.', docsUrl: 'https://ai.google.dev/api/generate-content', credentials: [{ key: 'apiKey', label: 'API key', secret: true }, { key: 'model', label: 'Default model', secret: false, optional: true, placeholder: 'gemini-3.5-flash-lite' }], costs: 'Billed by Google per token; free tier limits apply.' }),
  defaultModel: 'gemini-3.5-flash-lite',
  async complete(ctx, model, req) {
    const key = need(ctx, 'Gemini', 'apiKey');
    const data = await postJson(ctx, 'Gemini', `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { 'x-goog-api-key': key }, {
      systemInstruction: { parts: [{ text: req.system }] },
      contents: [{ role: 'user', parts: [{ text: req.prompt }] }],
      generationConfig: { temperature: req.temperature ?? 0.7, maxOutputTokens: req.maxTokens ?? 4096, responseMimeType: 'application/json', responseJsonSchema: req.jsonSchema },
    });
    const text = data.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? '').join('');
    if (!text) throw new ProviderError('provider_error', 'Gemini returned no content.', 'gemini', true);
    return { text, inputTokens: data.usageMetadata?.promptTokenCount ?? null, outputTokens: data.usageMetadata?.candidatesTokenCount ?? null, model };
  },
  async test(ctx) {
    const key = need(ctx, 'Gemini', 'apiKey');
    const r = await ctx.fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', { headers: { 'x-goog-api-key': key } });
    if (r.status !== 200) throw classifyHttp('Gemini', r.status, r.text);
    return { ok: true, message: 'Gemini API key accepted.' };
  },
};

export const openrouter = openAiLike('openrouter', 'OpenRouter', 'https://openrouter.ai/api/v1', 'https://openrouter.ai/docs/quickstart', 'openrouter/auto', { summary: 'Hundreds of models (Claude, GPT, Gemini, Llama and more) through one OpenRouter account. Connect by signing in, no key to copy.', costs: 'Billed by OpenRouter to your own account per token; the price depends on the model you pick.' });

export const AI_PROVIDERS: AiProvider[] = [commerceforgeAi, anthropic, openai, gemini, openrouter, ollama, openaiCompatible];
export const aiProvider = (id: string) => AI_PROVIDERS.find(p => p.info.id === id);

/** Indicative list prices per million tokens in USD, for cost estimates only. Edit as prices change. */
export const PRICE_PER_MTOK: Record<string, { input: number; output: number }> = {
  'claude-sonnet-5-5': { input: 3, output: 15 },
  'claude-haiku-5-5': { input: 1, output: 5 },
  'gpt-5-mini': { input: 0.25, output: 2 },
  'gemini-3.5-flash-lite': { input: 0.3, output: 2.5 },
};
