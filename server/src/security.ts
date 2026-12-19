import { scrypt as scryptCb, randomBytes, timingSafeEqual, createCipheriv, createDecipheriv, createHash, createHmac } from 'node:crypto';
import { promisify } from 'node:util';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number, opts: object) => Promise<Buffer>;
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password.normalize('NFKC'), salt, 32, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [alg, n, r, p, saltB64, keyB64] = stored.split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(keyB64, 'base64');
  const key = await scrypt(password.normalize('NFKC'), Buffer.from(saltB64, 'base64'), expected.length, { N: Number(n), r: Number(r), p: Number(p), maxmem: SCRYPT.maxmem });
  return key.length === expected.length && timingSafeEqual(key, expected);
}

export const token = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
export const hmacHex = (key: string | Buffer, data: string | Buffer, alg: 'sha256' | 'md5' = 'sha256') => createHmac(alg, key).update(data).digest('hex');

export function safeEqual(a: string, b: string): boolean {
  const A = Buffer.from(a), B = Buffer.from(b);
  return A.length === B.length && timingSafeEqual(A, B);
}

/** AES-256-GCM envelope for provider credentials at rest. */
export function encryptJson(key: Buffer, value: unknown): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return `v1.${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${body.toString('base64url')}`;
}

export function decryptJson<T>(key: Buffer, blob: string): T {
  const [v, iv, tag, body] = blob.split('.');
  if (v !== 'v1') throw new Error('Unknown credential format');
  const d = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(body, 'base64url')), d.final()]).toString('utf8')) as T;
}

/** Show the last four characters of a secret, nothing else. */
export function mask(secret: string | undefined | null): string | null {
  if (!secret) return null;
  return secret.length <= 8 ? '••••' : `••••${secret.slice(-4)}`;
}

const SECRET_KEYS = /(token|secret|password|authorization|api[_-]?key|access[_-]?key|cookie|signature|client[_-]?secret)/i;
/** Deep copy with secret-looking fields replaced. Used before anything is logged. */
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return '[depth]';
  if (Array.isArray(value)) return value.map(v => redact(v, depth + 1));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, SECRET_KEYS.test(k) ? '[redacted]' : redact(v, depth + 1)]));
  }
  if (typeof value === 'string') return value.replace(/(access_token|api_key|key|token)=([^&\s]+)/gi, '$1=[redacted]');
  return value;
}

// ---- SSRF guard ---------------------------------------------------------------

function ipv4Private(ip: string): boolean {
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224 || (a === 198 && (b === 18 || b === 19));
}
function ipv6Private(ip: string): boolean {
  const x = ip.toLowerCase();
  if (x === '::1' || x === '::') return true;
  if (x.startsWith('fc') || x.startsWith('fd') || x.startsWith('fe80') || x.startsWith('ff')) return true;
  const mapped = x.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return ipv4Private(mapped[1]);
  // The URL parser writes IPv4-mapped addresses in hex form: ::ffff:7f00:1 is 127.0.0.1.
  const hex = x.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hex) { const a = parseInt(hex[1], 16), b = parseInt(hex[2], 16); return ipv4Private(`${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`); }
  if (x.startsWith('64:ff9b::') || x.startsWith('2002:') || x.startsWith('::ffff:')) return true; // NAT64, 6to4 and other mapped forms: refuse
  return false;
}
export function isPrivateAddress(ip: string): boolean {
  const v = isIP(ip);
  return v === 4 ? ipv4Private(ip) : v === 6 ? ipv6Private(ip) : true;
}

export class SsrfError extends Error {}

/**
 * Validate a user- or provider-supplied URL before the server fetches it.
 * https only (http allowed for explicitly allowlisted local AI endpoints),
 * no credentials in the URL, and every resolved address must be public.
 */
export async function assertPublicUrl(raw: string, opts: { allowHttp?: boolean; allowPrivate?: boolean } = {}): Promise<URL> {
  let u: URL;
  try { u = new URL(raw); } catch { throw new SsrfError('Invalid URL'); }
  if (u.protocol !== 'https:' && !(opts.allowHttp && u.protocol === 'http:')) throw new SsrfError('Only https URLs are allowed');
  if (u.username || u.password) throw new SsrfError('URLs with credentials are not allowed');
  if (opts.allowPrivate) return u;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (!addrs.length || addrs.some(a => isPrivateAddress(a.address))) throw new SsrfError('That address points to a private network');
  return u;
}

export interface FetchOpts { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number; allowPrivate?: boolean; allowHttp?: boolean; maxBytes?: number; }

/** fetch with SSRF guard, timeout, no redirects to private hosts and a body size cap. */
export async function safeFetch(raw: string, opts: FetchOpts = {}): Promise<{ status: number; headers: Headers; text: string; bytes: Buffer }> {
  let url = await assertPublicUrl(raw, opts);
  for (let hop = 0; hop < 4; hop++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 20_000);
    try {
      const res = await fetch(url, { method: opts.method ?? 'GET', headers: opts.headers, body: opts.body, redirect: 'manual', signal: ctrl.signal });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        url = await assertPublicUrl(new URL(res.headers.get('location')!, url).toString(), opts);
        continue;
      }
      const reader = res.body?.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      const max = opts.maxBytes ?? 5 * 1024 * 1024;
      if (reader) {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.length;
          if (size > max) { ctrl.abort(); throw new Error('Response too large'); }
          chunks.push(value);
        }
      }
      const bytes = Buffer.concat(chunks);
      return { status: res.status, headers: res.headers, text: bytes.toString('utf8'), bytes };
    } finally {
      clearTimeout(timer);
    }
  }
  throw new SsrfError('Too many redirects');
}
