import type { Metric } from '../core/metrics.js';
import type { SupplierOffer } from '../core/suppliers.js';

/**
 * Provider contracts. Every adapter declares what it can do, what it needs and
 * how it is limited. Adapters never report success without contacting the
 * service; the only exception is the `sample` provider, which is labelled as
 * sample data everywhere and can never publish.
 */

export type ProviderCategory = 'ads' | 'suppliers' | 'store' | 'campaigns' | 'ai' | 'media' | 'billing';
export type ImplementationStatus = 'implemented' | 'implemented_unverified' | 'sample' | 'planned';

export interface CredentialField { key: string; label: string; secret: boolean; help?: string; placeholder?: string; optional?: boolean; }

export interface ProviderInfo {
  id: string;
  name: string;
  category: ProviderCategory;
  status: ImplementationStatus;
  summary: string;
  capabilities: string[];
  unsupported: string[];
  credentials: CredentialField[];
  approvals: string[];      // approvals the owner must obtain from the provider
  limitations: string[];
  costs: string;
  docsUrl: string;
  /** Where the user gets the credentials, with the steps in one or two short sentences. */
  /** Where to get credentials. steps is one sentence, or numbered steps that can each carry their own link. */
  getKeys?: { url: string; steps: string | GetKeysStep[] };
  lastVerified: string | null; // date the adapter was checked against the live service; null = never
}

export interface GetKeysStep { text: string; url?: string; linkLabel?: string }

export type ErrorKind = 'missing_credentials' | 'invalid_credentials' | 'expired_credentials' | 'permission' | 'rate_limited'
  | 'timeout' | 'unsupported' | 'bad_request' | 'provider_error' | 'network' | 'not_found';

export class ProviderError extends Error {
  constructor(public kind: ErrorKind, message: string, public provider: string, public retryable = false, public retryAfterS?: number) {
    super(message);
  }
}

export function classifyHttp(provider: string, status: number, body: string): ProviderError {
  // Most APIs answer with JSON like {"error":{"message":"…"}}: show the message, not the raw JSON.
  let readable = '';
  try {
    const j = JSON.parse(body) as { error?: { message?: string; error_user_msg?: string } | string; message?: string; error_description?: string };
    readable = typeof j.error === 'string' ? (j.error_description || j.message || j.error) : (j.error?.error_user_msg || j.error?.message || j.message || '');
  } catch { /* not JSON */ }
  const snippet = (readable || body).slice(0, 300).replace(/\s+/g, ' ');
  if (status === 401) return new ProviderError('invalid_credentials', `${provider} rejected the credentials (401).`, provider);
  if (status === 403) return new ProviderError('permission', `${provider} denied access (403). Check the app's permissions or approval. ${snippet}`, provider);
  if (status === 404) return new ProviderError('not_found', `${provider} returned 404.`, provider);
  if (status === 429) return new ProviderError('rate_limited', `${provider} rate limit reached. Try again shortly.`, provider, true, 60);
  if (status === 400 || status === 422) return new ProviderError('bad_request', `${provider} rejected the request: ${snippet}`, provider);
  if (status >= 500) return new ProviderError('provider_error', `${provider} is having problems (${status}).`, provider, true, 30);
  return new ProviderError('provider_error', `${provider} returned ${status}: ${snippet}`, provider);
}

export interface ProviderContext {
  credentials: Record<string, string> | null;
  fetch: (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number }) => Promise<{ status: number; text: string }>;
  now: () => Date;
}

// ---- Ads discovery -------------------------------------------------------------

export interface AdQuery {
  q: string;
  countries: string[];
  languages?: string[];
  platform?: string[];
  activeStatus?: 'active' | 'inactive' | 'all';
  dateFrom?: string;
  dateTo?: string;
  mediaType?: 'all' | 'image' | 'video';
  advertiser?: string;
  cursor?: string | null;
  limit?: number;
}

export interface NormalizedAd {
  externalId: string;
  platform: 'meta' | 'tiktok' | string;
  advertiser: string | null;
  advertiserUrl: string | null;
  body: string | null;
  headline: string | null;
  cta: string | null;
  format: 'image' | 'video' | 'carousel' | 'unknown';
  durationS: number | null;
  landingUrl: string | null;
  sourceUrl: string | null;
  media: { type: 'image' | 'video'; url: string; width?: number; height?: number; poster?: string }[];
  countries: string[];
  languages: string[];
  platformStart: string | null;
  platformEnd: string | null;
  active: boolean | null;
  metrics: Record<string, Metric>;
  raw?: unknown;
}

export interface AdSearchResult { ads: NormalizedAd[]; nextCursor: string | null; fetchedAt: string; notes: string[]; }

export interface AdsProvider {
  info: ProviderInfo;
  supportedFilters: (keyof AdQuery)[];
  search(ctx: ProviderContext, q: AdQuery): Promise<AdSearchResult>;
  test(ctx: ProviderContext): Promise<{ ok: boolean; message: string }>;
}

// ---- Suppliers --------------------------------------------------------------------

export interface SupplierQuery { q: string; shipTo: string; currency: string; limit?: number; imageUrl?: string | null; }

export interface SuppliersProvider {
  info: ProviderInfo;
  search(ctx: ProviderContext, q: SupplierQuery): Promise<{ offers: SupplierOffer[]; fetchedAt: string; notes: string[] }>;
  test(ctx: ProviderContext): Promise<{ ok: boolean; message: string }>;
}

// ---- AI -----------------------------------------------------------------------------

export interface AiRequest {
  system: string;
  prompt: string;
  schemaName: string;
  jsonSchema: Record<string, unknown>;
  maxTokens?: number;
  temperature?: number;
}
export interface AiResponse { text: string; inputTokens: number | null; outputTokens: number | null; model: string; }

export interface AiProvider {
  info: ProviderInfo;
  defaultModel: string;
  complete(ctx: ProviderContext, model: string, req: AiRequest): Promise<AiResponse>;
  test(ctx: ProviderContext): Promise<{ ok: boolean; message: string }>;
}
