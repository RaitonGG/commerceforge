import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { makeApp, Client } from './helpers.js';
import type { FetchImpl } from '../src/context.js';

describe('OpenRouter sign-in (OAuth PKCE)', () => {
  it('sends the person to OpenRouter with S256 PKCE and exchanges the code for a key on their account', async () => {
    const calls: { url: string; body?: string }[] = [];
    let verifierSeen = '';
    const fetch: FetchImpl = async (url, init) => {
      calls.push({ url, body: init?.body });
      if (url === 'https://openrouter.ai/api/v1/auth/keys') { verifierSeen = JSON.parse(init!.body!).code_verifier; return { status: 200, text: JSON.stringify({ key: 'sk-or-test-not-real' }) }; }
      if (url.startsWith('https://openrouter.ai/api/v1/models')) return { status: 200, text: JSON.stringify({ data: [{ id: 'openrouter/auto' }] }) };
      throw new Error(`unexpected ${url}`);
    };
    const t = await makeApp({ fetch });
    const owner = new Client(t.app); await owner.signup();
    const start = await owner.post('/api/integrations/openrouter/oauth/start');
    expect(start.statusCode, start.body).toBe(200);
    const u = new URL(start.data.url);
    expect(u.origin + u.pathname).toBe('https://openrouter.ai/auth');
    expect(u.searchParams.get('code_challenge_method')).toBe('S256');
    expect(u.searchParams.get('callback_url')).toMatch(/\/settings\/ai\?connect=openrouter$/);
    const state = u.searchParams.get('state')!;

    expect((await owner.post('/api/integrations/openrouter/oauth/exchange', { code: 'c', state: 'forged-state' })).statusCode).toBe(400);
    const other = new Client(t.app); // another person cannot finish someone else's sign-in
    await owner.post('/api/members', { email: 'admin2@example.com', name: 'A2', role: 'admin', tempPassword: 'admin2-temp-pass' });
    await other.post('/api/auth/signin', { email: 'admin2@example.com', password: 'admin2-temp-pass' });
    expect((await other.post('/api/integrations/openrouter/oauth/exchange', { code: 'c', state })).statusCode).toBe(400);

    const ex = await owner.post('/api/integrations/openrouter/oauth/exchange', { code: 'code-from-callback', state });
    expect(ex.statusCode, ex.body).toBe(200);
    expect(createHash('sha256').update(verifierSeen).digest('base64url')).toBe(u.searchParams.get('code_challenge'));
    const conn = (await owner.get('/api/integrations')).data.connections.find((c: any) => c.info.id === 'openrouter');
    expect(conn.status).toBe('connected');
    expect(JSON.stringify(conn)).not.toContain('sk-or-test-not-real');
    expect((await owner.get('/api/settings')).data.ai.defaultProvider).toBe('openrouter');
    // a state works once
    expect((await owner.post('/api/integrations/openrouter/oauth/exchange', { code: 'again', state })).statusCode).toBe(400);
    await t.close();
  });
});
