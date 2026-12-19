import { describe, it, expect } from 'vitest';
import { makeApp, Client } from './helpers.js';
import { ollama } from '../src/providers/ai/index.js';
import { allProviderInfo } from '../src/providers/registry.js';

const models = (ids: string[]) => JSON.stringify({ object: 'list', data: ids.map(id => ({ id, object: 'model' })) });
const ctx = (creds: Record<string, string>, reply: (url: string, body?: string) => { status: number; text: string }) => ({
  credentials: creds, now: () => new Date(), fetch: async (url: string, init?: { body?: string }) => reply(url, init?.body),
});

describe('connecting integrations', () => {
  it('AI settings accept only the features you name (the MCP example body)', async () => {
    const t = await makeApp();
    const c = new Client(t.app); await c.signup();
    const r = await c.put('/api/settings/ai', { defaultProvider: 'ollama', defaultModel: null, sendProjectData: true, features: {} });
    expect(r.statusCode, r.body).toBe(200);
    const r2 = await c.put('/api/settings/ai', { defaultProvider: null, sendProjectData: false, features: { store: { provider: 'ollama' } } });
    expect(r2.statusCode, r2.body).toBe(200);
    await t.close();
  });

  it('Ollama needs no fields: the default address is used and saving is complete', async () => {
    const t = await makeApp();
    const c = new Client(t.app); await c.signup();
    const r = await c.put('/api/integrations/ollama', {});
    expect(r.data.missing).toEqual([]);
    await t.close();
  });

  it('Ollama test names the installed model, skips embedding models, and catches a missing one', async () => {
    const ok = await ollama.test(ctx({}, () => ({ status: 200, text: models(['nomic-embed-text', 'gemma3:4b']) })));
    expect(ok.message).toContain('gemma3:4b');
    const none = await ollama.test(ctx({}, () => ({ status: 200, text: models([]) }))).catch(e => e);
    expect(none.message).toContain('ollama pull');
    const wrong = await ollama.test(ctx({ model: 'llama3.1' }, () => ({ status: 200, text: models(['gemma3:4b']) }))).catch(e => e);
    expect(wrong.message).toMatch(/no model called “llama3.1”.*gemma3:4b/);
    const tagged = await ollama.test(ctx({ model: 'gemma3' }, () => ({ status: 200, text: models(['gemma3:latest']) })));
    expect(tagged.ok).toBe(true);
  });

  it('Ollama uses an installed model when none is chosen, with thinking off', async () => {
    let sent: any;
    const r = await ollama.complete(ctx({}, (url, body) => {
      if (url.endsWith('/models')) return { status: 200, text: models(['gemma3:4b']) };
      sent = JSON.parse(body!);
      return { status: 200, text: JSON.stringify({ model: sent.model, choices: [{ finish_reason: 'stop', message: { content: '{"a":1}' } }] }) };
    }), ollama.defaultModel, { system: 's', prompt: 'p', schemaName: 'x', jsonSchema: { type: 'object' } });
    expect(sent.model).toBe('gemma3:4b');
    expect(sent.reasoning_effort).toBe('none');
    expect(r.text).toBe('{"a":1}');
    let used = '';
    await ollama.complete(ctx({}, (url, body) => url.endsWith('/models') ? { status: 200, text: models(['qwen3:8b', 'llama3.1:latest']) } : (used = JSON.parse(body!).model, { status: 200, text: JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: '{}' } }] }) })), ollama.defaultModel, { system: 's', prompt: 'p', schemaName: 'x', jsonSchema: {} });
    expect(used).toBe('llama3.1');
  });

  it('an empty answer cut off by the token limit says so', async () => {
    const e = await ollama.complete(ctx({ model: 'm' }, () => ({ status: 200, text: JSON.stringify({ choices: [{ finish_reason: 'length', message: { content: '' } }] }) })), 'm', { system: 's', prompt: 'p', schemaName: 'x', jsonSchema: {} }).catch(x => x);
    expect(e.message).toContain('ran out of tokens');
  });

  it('every integration with credentials has steps, and every step link is https', () => {
    for (const i of allProviderInfo()) {
      if (!i.credentials.length || i.status === 'planned' || i.id === 'sample') continue;
      expect(i.getKeys, i.id).toBeTruthy();
      const steps = Array.isArray(i.getKeys!.steps) ? i.getKeys!.steps : [{ text: i.getKeys!.steps, url: i.getKeys!.url }];
      expect(steps.length, i.id).toBeGreaterThan(0);
      for (const s of steps) if (s.url) expect(s.url, i.id).toMatch(/^https:\/\//);
    }
  });
});
