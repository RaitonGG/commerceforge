import { classifyHttp, ProviderError, type ProviderContext } from '../types.js';

/**
 * TikTok API for Business advertiser authorization, checked on TikTok's
 * Marketing API Authorization and Authentication pages on 2026-12-19:
 * the advertiser approves the developer app at its authorization URL, TikTok
 * sends them back to the app's redirect URL with `auth_code` and `state`, and
 * the server swaps the auth_code (valid one hour, single use) for a long-term
 * access token at /oauth2/access_token/.
 *
 * The authorization URL is the one TikTok's portal shows under My Apps → Basic
 * Information ("Advertiser authorization URL"): portal/auth with app_id, state
 * and redirect_uri. The redirect URL must be added to the app in that portal.
 */
export function tiktokAuthorizeUrl(appId: string, redirectUri: string, state: string): string {
  return `https://business-api.tiktok.com/portal/auth?${new URLSearchParams({ app_id: appId, state, redirect_uri: redirectUri })}`;
}

/** Pull auth_code and state out of the address TikTok sent the browser to. */
export function parseTiktokRedirect(address: string): { authCode: string; state: string | null } | null {
  let u: URL;
  try { u = new URL(address.trim()); } catch { return null; }
  // TikTok appends its parameters; a redirect URL that already had a query can end up with a second "?".
  const params = new URLSearchParams(u.search.replace(/\?/g, '&'));
  const authCode = params.get('auth_code') ?? params.get('code');
  return authCode ? { authCode, state: params.get('state') } : null;
}

export async function exchangeTiktokCode(ctx: ProviderContext, appId: string, secret: string, authCode: string): Promise<{ accessToken: string; advertiserIds: string[] }> {
  const res = await ctx.fetch('https://business-api.tiktok.com/open_api/v1.3/oauth2/access_token/', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ app_id: appId, secret, auth_code: authCode }),
  });
  if (res.status !== 200) throw classifyHttp('TikTok Business API', res.status, res.text);
  let b: any;
  try { b = JSON.parse(res.text); } catch { throw new ProviderError('provider_error', 'TikTok returned an unreadable answer. Try again.', 'tiktok_ads', true); }
  if (b.code !== 0 || !b.data?.access_token) {
    // 40001-ish codes cover a wrong secret; an expired or reused code is the usual cause otherwise.
    throw new ProviderError('invalid_credentials', `TikTok did not issue a token: ${b.message ?? 'unknown error'}. The approval code works once and for one hour, so press Connect again.`, 'tiktok_ads');
  }
  return { accessToken: String(b.data.access_token), advertiserIds: (b.data.advertiser_ids ?? []).map(String) };
}
