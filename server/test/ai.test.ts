import { describe, it, expect } from 'vitest';
import { anthropic, openai } from '../src/providers/ai/index.js';
import { ProviderError } from '../src/providers/types.js';

const req = { system: 'sys', prompt: 'prompt', schemaName: 'out', jsonSchema: { type: 'object' } };
function stub(status: number, body: unknown, seen: { url?: string; body?: any }[]) {
  return async (url: string, init?: { body?: string }) => { seen.push({ url, body: init?.body ? JSON.parse(init.body) : undefined }); return { status, headers: new Headers(), text: JSON.stringify(body) }; };
}
const ctxWith = (fetch: any) => ({ credentials: { apiKey: 'test-key-not-real' }, fetch, now: () => new Date() }) as any;

describe('AI providers (stubbed HTTP)', () => {
  it('Anthropic: forces the schema tool and returns its input as JSON, with token usage', async () => {
    const seen: any[] = [];
    const r = await anthropic.complete(ctxWith(stub(200, { model: 'm', content: [{ type: 'tool_use', input: { a: 1 } }], usage: { input_tokens: 3, output_tokens: 4 } }, seen)), 'm', req);
    expect(JSON.parse(r.text)).toEqual({ a: 1 });
    expect([r.inputTokens, r.outputTokens]).toEqual([3, 4]);
    expect(seen[0].body.tool_choice).toEqual({ type: 'tool', name: 'out' });
  });
  it('OpenAI: asks for the JSON schema and returns the message content', async () => {
    const seen: any[] = [];
    const r = await openai.complete(ctxWith(stub(200, { choices: [{ message: { content: '{"a":2}' } }], usage: { prompt_tokens: 1, completion_tokens: 2 } }, seen)), 'm', req);
    expect(r.text).toBe('{"a":2}');
    expect(seen[0].body.response_format.type).toBe('json_schema');
  });
  it('a rejected key becomes a typed provider error, not a crash', async () => {
    await expect(openai.complete(ctxWith(stub(401, { error: { message: 'bad key' } }, [])), 'm', req)).rejects.toBeInstanceOf(ProviderError);
  });
});
