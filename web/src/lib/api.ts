let csrf = '';
export function setCsrf(t: string) { csrf = t; }

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string, public details?: unknown) { super(message); }
}

export async function api<T = any>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(method !== 'GET' && csrf ? { 'x-csrf-token': csrf } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) throw new ApiError(res.status, data?.error ?? `Request failed (${res.status})`, data?.code, data?.details);
  if (data && typeof data === 'object' && typeof data.csrf === 'string') csrf = data.csrf;
  return data as T;
}
export const get = <T = any>(u: string) => api<T>('GET', u);
export const post = <T = any>(u: string, b: unknown = {}) => api<T>('POST', u, b);
export const put = <T = any>(u: string, b: unknown = {}) => api<T>('PUT', u, b);
export const patch = <T = any>(u: string, b: unknown = {}) => api<T>('PATCH', u, b);
export const del = <T = any>(u: string, b?: unknown) => api<T>('DELETE', u, b);

export async function upload(url: string, file: Blob, type?: string) {
  const res = await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': type || file.type || 'application/octet-stream', 'x-csrf-token': csrf }, body: file });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error ?? 'Upload failed', data?.code);
  return data;
}

export interface Job { id: string; status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'; progress: string | null; error: string | null; result: any; }
export async function waitJob(id: string, onProgress?: (j: Job) => void, timeoutMs = 120_000): Promise<Job> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const j = await get<Job>(`/api/jobs/${id}`);
    onProgress?.(j);
    if (j.status === 'succeeded' || j.status === 'failed' || j.status === 'cancelled') return j;
    if (Date.now() > end) throw new ApiError(504, 'This is taking longer than expected. It keeps running in the background.');
    await new Promise(r => setTimeout(r, 400));
  }
}
