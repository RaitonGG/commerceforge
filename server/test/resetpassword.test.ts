import { describe, it, expect } from 'vitest';
import { makeApp, Client } from './helpers.js';
import { resetPassword } from '../src/cli/reset-password.js';

describe('reset-password command', () => {
  it('sets a new password, signs out every session, and refuses short passwords or unknown emails', async () => {
    const t = await makeApp();
    const c = new Client(t.app); await c.signup();
    const email = (await c.get('/api/auth/me')).data.user.email as string;
    expect(await resetPassword(t.ctx.db, email, 'short')).toEqual({ ok: false, error: 'Use at least 10 characters.' });
    expect((await resetPassword(t.ctx.db, 'nobody@example.test', 'a-long-enough-one')).ok).toBe(false);
    expect(await resetPassword(t.ctx.db, email, 'brand-new-password-1')).toEqual({ ok: true });
    expect((await c.get('/api/auth/me')).data.user).toBeNull();
    const signin = (pw: string) => t.app.inject({ method: 'POST', url: '/api/auth/signin', headers: { 'content-type': 'application/json' }, payload: JSON.stringify({ email, password: pw }) });
    expect((await signin('brand-new-password-1')).statusCode).toBe(200);
    expect((await signin('wrong-password-xx')).statusCode).toBe(401);
    await t.close();
  });
});
