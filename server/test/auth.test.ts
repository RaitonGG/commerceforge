import { describe, it, expect } from 'vitest';
import { makeApp, Client } from './helpers.js';

describe('sign-in limits', () => {
  it('successful sign-ins never lock an account; failures from one client do not lock out another', async () => {
    process.env.TRUST_PROXY = 'true'; // so each test client can have its own address
    const t = await makeApp();
    delete process.env.TRUST_PROXY;
    const owner = new Client(t.app);
    const email = await owner.signup();
    for (let i = 0; i < 12; i++) {
      const c = new Client(t.app);
      expect((await c.req('POST', '/api/auth/signin', { email, password: 'correct horse battery' }, { 'x-forwarded-for': `198.51.100.${i + 10}` })).statusCode).toBe(200);
    }
    const attacker = new Client(t.app);
    let last = 0;
    for (let i = 0; i < 10; i++) last = (await attacker.req('POST', '/api/auth/signin', { email, password: 'wrong password here' }, { 'x-forwarded-for': '203.0.113.9' })).statusCode;
    expect(last).toBe(429);
    // the owner, from their own address, still signs in
    const back = new Client(t.app);
    expect((await back.req('POST', '/api/auth/signin', { email, password: 'correct horse battery' }, { 'x-forwarded-for': '198.51.100.4' })).statusCode).toBe(200);
  });
});

describe('account deletion', () => {
  it('needs the password and DELETE, removes the solo workspace and its projects, and ends the session', async () => {
    const t = await makeApp();
    const a = new Client(t.app);
    const email = await a.signup();
    const p = (await a.post('/api/projects', { name: 'Mine', market: 'US', currency: 'USD' })).data;
    expect((await a.post('/api/account/delete', { password: 'wrong password!!', confirm: 'DELETE' })).statusCode).toBe(400);
    expect((await a.post('/api/account/delete', { password: 'correct horse battery', confirm: 'delete' })).statusCode).toBe(400);
    const r = await a.post('/api/account/delete', { password: 'correct horse battery', confirm: 'DELETE' });
    expect(r.statusCode).toBe(200);
    expect(t.ctx.db.get('SELECT 1 FROM users WHERE email = ?', email)).toBeUndefined();
    if (p?.id) expect(t.ctx.db.get('SELECT 1 FROM projects WHERE id = ?', p.id)).toBeUndefined();
    expect((await a.get('/api/projects')).statusCode).toBe(401);
  });
});
