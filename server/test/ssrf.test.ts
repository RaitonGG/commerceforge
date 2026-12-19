import { describe, it, expect } from 'vitest';
import { isPrivateAddress, assertPublicUrl } from '../src/security.js';
import { privateHostAllowed } from '../src/services/connections.js';

const ctxWith = (hosts: string[]) => ({ cfg: { aiPrivateHosts: hosts } }) as any;

describe('outbound requests cannot reach the server’s own network', () => {
  it('private, loopback, link-local and mapped IPv6 forms are all private', () => {
    for (const ip of ['127.0.0.1', '10.0.0.5', '192.168.1.1', '172.16.0.1', '169.254.169.254', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:a9fe:a9fe', '64:ff9b::7f00:1'])
      expect(isPrivateAddress(ip), ip).toBe(true);
    for (const ip of ['8.8.8.8', '2606:4700:4700::1111']) expect(isPrivateAddress(ip), ip).toBe(false);
  });
  it('URLs that the parser rewrites to a mapped loopback are refused', async () => {
    await expect(assertPublicUrl('https://[::ffff:127.0.0.1]/')).rejects.toThrow();
    await expect(assertPublicUrl('http://127.0.0.1:8787/api/health', { allowHttp: true })).rejects.toThrow();
  });
  it('a local AI provider may use only the operator’s allowlisted host:port', () => {
    const ctx = ctxWith(['localhost:11434', 'ollama:11434']);
    expect(privateHostAllowed(ctx, 'http://localhost:11434/v1/models')).toBe(true);
    expect(privateHostAllowed(ctx, 'http://ollama:11434/v1/chat/completions')).toBe(true);
    expect(privateHostAllowed(ctx, 'http://127.0.0.1:52177/api/health#/models')).toBe(false);
    expect(privateHostAllowed(ctx, 'http://localhost:8787/api/projects')).toBe(false);
    expect(privateHostAllowed(ctx, 'http://169.254.169.254/latest/meta-data')).toBe(false);
    expect(privateHostAllowed(ctxWith([]), 'http://localhost:11434/v1')).toBe(false);
  });
});

import { checkClaims } from '../src/generators/claims.js';
describe('no invented testimonials', () => {
  it('first-person experience is blocked by the claims check', () => {
    for (const t of ['I tried the neck fan for a week', 'Okay, honest first impressions', 'The small thing that changed my mornings', "I've been using it daily"])
      expect(checkClaims(t).some(f => f.rule === 'personal_experience'), t).toBe(true);
    expect(checkClaims('What comes in the box').length).toBe(0);
  });
});
