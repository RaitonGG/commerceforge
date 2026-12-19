import { ProviderError } from '../types.js';

/**
 * Newer Gemini models think before they answer, and the thinking counts against
 * maxOutputTokens. Without headroom a short answer gets cut to nothing
 * (finishReason MAX_TOKENS, empty or half text), so every request leaves this
 * much room on top of the answer's own budget. Measured 2026-12-19: 190-300
 * thinking tokens for a one-line answer on gemini-3.8-flash and gemini-4-neon.
 */
export const GEMINI_THINKING_HEADROOM = 8192;

export const geminiMaxTokens = (answerTokens: number | undefined) => (answerTokens ?? 4096) + GEMINI_THINKING_HEADROOM;

/**
 * The answer text and the billable token counts of a generateContent reply.
 * Thought parts are left out of the text. Google bills thinking tokens as
 * output, so outputTokens is answer plus thinking.
 */
export function readGeminiReply(data: any, label: string, providerId: string): { text: string; inputTokens: number | null; outputTokens: number | null } {
  const cand = data?.candidates?.[0];
  const parts: { text?: string; thought?: boolean }[] = cand?.content?.parts ?? [];
  const text = parts.filter(p => !p.thought).map(p => p.text ?? '').join('').trim();
  const u = data?.usageMetadata;
  const inputTokens = typeof u?.promptTokenCount === 'number' ? u.promptTokenCount : null;
  const answer = typeof u?.candidatesTokenCount === 'number' ? u.candidatesTokenCount : null;
  const thinking = typeof u?.thoughtsTokenCount === 'number' ? u.thoughtsTokenCount : 0;
  const outputTokens = answer === null && !thinking ? null : (answer ?? 0) + thinking;
  // Google bills a cut-off or refused answer too, so the error carries the usage for the caller to charge.
  const fail = (msg: string, retryable: boolean) => Object.assign(new ProviderError('provider_error', msg, providerId, retryable), { usage: { inputTokens, outputTokens } });
  if (cand?.finishReason === 'MAX_TOKENS') throw fail(`${label} ran out of room before finishing the answer. Try again, or ask for less at once.`, true);
  if (cand?.finishReason === 'SAFETY' || cand?.finishReason === 'PROHIBITED_CONTENT') throw fail(`${label} declined this request. Rephrase it and try again.`, false);
  if (!text) throw fail(`${label} returned no content. Try again.`, true);
  return { text: jsonPart(text), inputTokens, outputTokens };
}

/** Some models put a sentence before the JSON ("Here is the JSON:"). Keep the JSON object. */
function jsonPart(text: string): string {
  if (text.startsWith('{') || text.startsWith('[')) return text;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  if (fenced) return fenced[1].trim();
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  return a >= 0 && b > a ? text.slice(a, b + 1) : text;
}
