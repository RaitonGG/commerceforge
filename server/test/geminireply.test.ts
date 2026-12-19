import { describe, expect, it } from 'vitest';
import { readGeminiReply, geminiMaxTokens, GEMINI_THINKING_HEADROOM } from '../src/providers/ai/geminiReply.js';
import { managedCostUsd } from '../src/providers/ai/managed.js';

const reply = (parts: object[], usage: object, finishReason = 'STOP') => ({ candidates: [{ content: { parts }, finishReason }], usageMetadata: usage });

describe('Gemini replies from thinking models', () => {
  it('bills thinking tokens as output', () => {
    const r = readGeminiReply(reply([{ text: '{"a":1}' }], { promptTokenCount: 18, candidatesTokenCount: 14, thoughtsTokenCount: 220 }), 'X', 'x');
    expect(r.outputTokens).toBe(234);
    // Dropshipper: 18 in, 234 out at $1.50/$7.50 per million.
    expect(managedCostUsd('commerceforge-dropshipper', r.inputTokens, r.outputTokens)).toBeCloseTo((18 * 1.5 + 234 * 7.5) / 1e6, 12);
  });
  it('leaves thought parts and a leading sentence out of the answer', () => {
    const r = readGeminiReply(reply([{ text: 'planning…', thought: true }, { text: 'Here is the JSON requested:\n{"headline":"Hi"}' }], { promptTokenCount: 1, candidatesTokenCount: 1 }), 'X', 'x');
    expect(JSON.parse(r.text)).toEqual({ headline: 'Hi' });
  });
  it('says the answer was cut off instead of returning half of it', () => {
    expect(() => readGeminiReply(reply([{ text: 'Here is the JSON requested:\n' }], { promptTokenCount: 18, candidatesTokenCount: 8, thoughtsTokenCount: 188 }, 'MAX_TOKENS'), 'CommerceForge AI', 'commerceforge')).toThrow(/ran out of room/);
  });
  it('leaves room for thinking on top of the answer budget', () => {
    expect(geminiMaxTokens(200)).toBe(200 + GEMINI_THINKING_HEADROOM);
    expect(geminiMaxTokens(undefined)).toBe(4096 + GEMINI_THINKING_HEADROOM);
  });
});

describe('what hosted customers see and pay when the built-in AI fails', () => {
  it('never shows Google model names or hosts in an error', async () => {
    const { commerceforgeAi } = await import('../src/providers/ai/managed.js');
    const body = JSON.stringify({ error: { code: 400, message: 'models/gemini-4-neon is not found for API version v1beta at generativelanguage.googleapis.com', status: 'INVALID_ARGUMENT' } });
    const ctx: any = { credentials: { apiKey: 'k' }, fetch: async () => ({ status: 400, text: body }) };
    const err = await commerceforgeAi.complete(ctx, 'commerceforge-retailer', { system: 's', prompt: 'p', schemaName: 'x', jsonSchema: {} }).catch(e => e);
    expect(err.message).not.toMatch(/gemini|google/i);
    const net: any = { credentials: { apiKey: 'k' }, fetch: async () => { throw new Error('getaddrinfo ENOTFOUND generativelanguage.googleapis.com'); } };
    const err2 = await commerceforgeAi.complete(net, 'commerceforge-flash', { system: 's', prompt: 'p', schemaName: 'x', jsonSchema: {} }).catch(e => e);
    expect(err2.message).not.toMatch(/gemini|google/i);
  });

  it('an answer cut off for length carries what Google billed, so it can be charged', () => {
    let err: any;
    try { readGeminiReply(reply([{ text: '' }], { promptTokenCount: 100, candidatesTokenCount: 0, thoughtsTokenCount: 17000 }, 'MAX_TOKENS'), 'CommerceForge AI', 'commerceforge'); } catch (e) { err = e; }
    expect(err.usage).toEqual({ inputTokens: 100, outputTokens: 17000 });
  });
});
