import { describe, it, expect } from 'vitest';
import { metaAdLibrary } from '../src/providers/ads/meta.js';
import { classifyHttp, ProviderError } from '../src/providers/types.js';

const metaCtx = (status: number, body: unknown) => ({
  credentials: { accessToken: 'test-token-not-real' }, now: () => new Date('2026-12-19T00:00:00Z'),
  fetch: async () => ({ status, text: JSON.stringify(body) }),
});

describe('provider errors are readable', () => {
  it('Meta code 10 (no Ad Library API access) says what to do, not raw JSON', async () => {
    const body = { error: { message: 'Application does not have permission for this action', type: 'OAuthException', code: 10, error_subcode: 2332002, error_user_msg: 'Para aceder à API, tens de seguir estes passos' } };
    const e = await metaAdLibrary.search(metaCtx(400, body), { q: 'fan', countries: ['DE'], limit: 1 }).catch(x => x) as ProviderError;
    expect(e.kind).toBe('permission');
    expect(e.message).toContain('facebook.com/ads/library/api');
    expect(e.message).not.toContain('{');
  });

  it('other API errors show the message from the JSON body', () => {
    expect(classifyHttp('X', 400, JSON.stringify({ error: { message: 'Bad thing happened' } })).message).toBe('X rejected the request: Bad thing happened');
    expect(classifyHttp('X', 400, JSON.stringify({ error: 'invalid_grant', error_description: 'Code expired' })).message).toBe('X rejected the request: Code expired');
    expect(classifyHttp('X', 400, 'plain text').message).toBe('X rejected the request: plain text');
  });
});
