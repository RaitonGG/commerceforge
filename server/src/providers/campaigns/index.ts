import type { ProviderContext, ProviderInfo } from '../types.js';
import { classifyHttp, ProviderError } from '../types.js';
import { TWO_DECIMAL_CURRENCIES, type CampaignConfig } from '../../core/campaign.js';
import { provider as providerMetric, derived, unavailable, type Metric } from '../../core/metrics.js';

/**
 * Campaign publishing adapters. Called ONLY by the publish job, after the
 * campaign state machine accepted an authorization that matches the exact
 * configuration. Everything is created PAUSED except the final activation,
 * and the provider-side spend cap equals the authorized maximum.
 */

export interface PublishResult { externalIds: Record<string, string>; }

/**
 * A publish that failed part way. `externalIds` lists every object that was
 * created, so the app can show them and never forgets them. `maybeLive` is
 * true only when the final switch (campaign activation) may have reached the
 * provider and a follow-up pause could not be confirmed: then nobody may
 * publish again until the owner has checked the ad account.
 */
export class PublishError extends Error {
  constructor(message: string, public externalIds: Record<string, string>, public maybeLive: boolean) { super(message); }
}

/**
 * Two-decimal currencies only. The authorized maximum is kept in cents and
 * sent as minor units (Meta) or divided by 100 (TikTok); for a zero-decimal
 * currency such as JPY that would be off by 100×, so those are refused.
 */
export const SUPPORTED_AD_CURRENCIES = TWO_DECIMAL_CURRENCIES;

function requireAccountCurrency(platform: string, accountCurrency: unknown, c: CampaignConfig, provider: string) {
  const cur = String(accountCurrency ?? '').toUpperCase();
  if (!cur) throw new ProviderError('bad_request', `${platform} did not report the ad account currency, so the spend limit cannot be checked. Nothing was created.`, provider);
  if (cur !== c.currency) throw new ProviderError('bad_request', `Your ${platform} ad account bills in ${cur}, but this campaign was authorized in ${c.currency}. Set the campaign currency to ${cur} and authorize again. Nothing was created.`, provider);
  if (!SUPPORTED_AD_CURRENCIES.includes(cur)) throw new ProviderError('bad_request', `${cur} is not supported for publishing yet. Nothing was created.`, provider);
}

/** Runs the activation switch; if it fails, tries to pause and reports whether the campaign may be live. */
async function switchOn(ids: Record<string, string>, on: () => Promise<unknown>, off: () => Promise<unknown>) {
  try { await on(); }
  catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    try { await off(); } catch { throw new PublishError(`Activation failed (${msg}) and the follow-up pause could not be confirmed. Check the campaign in your ad account.`, ids, true); }
    throw new PublishError(`Activation failed (${msg}). The campaign was paused again; nothing is running.`, ids, false);
  }
}

/** Wraps a build phase: any failure before the switch leaves everything paused, with the IDs kept. */
async function building<T>(ids: Record<string, string>, fn: () => Promise<T>): Promise<T> {
  try { return await fn(); }
  catch (e) {
    if (e instanceof PublishError || Object.keys(ids).length === 0) throw e;
    throw new PublishError(`${e instanceof Error ? e.message : String(e)} Objects created so far are paused and were not activated.`, ids, false);
  }
}

/** TikTok's request_id is numeric; derive a stable one from the idempotency key. */
export function numericRequestId(key: string) {
  let h = 0n;
  for (const ch of key) h = (h * 131n + BigInt(ch.codePointAt(0)!)) % 1_000_000_000_000_000_000n;
  return String(h).padStart(18, '1').slice(0, 18);
}
export interface CampaignAdapter {
  info: ProviderInfo;
  publish(ctx: ProviderContext, c: CampaignConfig, opts: { maxSpendCents: number; creatives: { id: string; videoUrl: string | null; imageUrl: string | null }[]; idempotencyKey: string }): Promise<PublishResult>;
  setStatus(ctx: ProviderContext, ids: Record<string, string>, status: 'active' | 'paused'): Promise<void>;
  setDailyBudget(ctx: ProviderContext, ids: Record<string, string>, dailyBudgetCents: number, maxSpendCents: number): Promise<void>;
  metrics(ctx: ProviderContext, ids: Record<string, string>): Promise<Record<string, Metric>>;
  test(ctx: ProviderContext): Promise<{ ok: boolean; message: string }>;
}

// ---- Meta Marketing API (docs/PROVIDER_RESEARCH.md §6) ------------------------------

async function metaCall(ctx: ProviderContext, method: 'GET' | 'POST', path: string, params: Record<string, string>) {
  const token = ctx.credentials?.accessToken;
  if (!token) throw new ProviderError('missing_credentials', 'Meta Ads has no access token saved. Paste it under Integrations → Meta Ads and press Save.', 'meta_ads');
  const version = ctx.credentials?.apiVersion || 'v27.0';
  const body = new URLSearchParams({ ...params, access_token: token });
  const url = `https://graph.facebook.com/${version}/${path}`;
  const res = method === 'GET'
    ? await ctx.fetch(`${url}?${body}`)
    : await ctx.fetch(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: body.toString() });
  if (res.status !== 200) throw classifyHttp('Meta Marketing API', res.status, res.text);
  return JSON.parse(res.text);
}

const isoStart = (d: string) => `${d}T00:00:00+0000`;
const isoEnd = (d: string) => `${d}T23:59:59+0000`;

/** TikTok targets fixed age bands; keep every band that overlaps the chosen range. */
export function tiktokAgeGroups(min: number, max: number): string[] {
  const bands: [string, number, number][] = [['AGE_18_24', 18, 24], ['AGE_25_34', 25, 34], ['AGE_35_44', 35, 44], ['AGE_45_54', 45, 54], ['AGE_55_100', 55, 100]];
  return bands.filter(([, lo, hi]) => hi >= min && lo <= max).map(([id]) => id);
}

/** Meta documents a campaign spend cap minimum of roughly US$100 equivalent, in minor units. */
const META_MIN_SPEND_CAP = 10000;

export const metaAds: CampaignAdapter = {
  info: {
    id: 'meta_ads', name: 'Meta Ads', category: 'campaigns', status: 'implemented_unverified',
    summary: 'Creates campaigns, ad sets and ads in your Meta ad account through the Marketing API.',
    capabilities: ['Ad set with a lifetime budget equal to your authorized maximum, schedule, countries and ages', 'Campaign spend cap from US$100 equivalent', 'Ad from an existing creative', 'Pause and resume', 'Budget change', 'Insights: spend, impressions, clicks, CTR, CPC, purchases, ROAS'],
    unsupported: ['Special ad categories (housing, credit, employment, politics)', 'Detailed interest targeting', 'Uploading video files (use a creative ID or host the file)'],
    credentials: [
      { key: 'accessToken', label: 'System user or user access token', secret: true, help: 'Needs ads_management permission.' },
      { key: 'adAccountId', label: 'Ad account ID', secret: false, placeholder: 'act_1234567890' },
      { key: 'pageId', label: 'Facebook Page ID', secret: false },
      { key: 'pixelId', label: 'Pixel ID', secret: false, optional: true },
      { key: 'apiVersion', label: 'Graph API version', secret: false, optional: true, placeholder: 'v27.0' },
    ],
    approvals: ['Meta app with ads_management (Advanced Access needs App Review for accounts you do not own)', 'An ad account with a payment method you control'],
    limitations: ['Created objects start PAUSED; CommerceForge activates them only after your authorization.', 'Meta gets a lifetime budget equal to your authorized maximum over the schedule. Meta paces it across the days, so one day can run above or below the daily figure, but the total cannot exceed it.', 'Meta’s campaign spend cap has a minimum of about US$100; below that the lifetime budget is the cap.', 'The ad account currency must match the campaign currency; publishing refuses otherwise.'],
    costs: 'You pay Meta for ad delivery. CommerceForge never charges ad spend.',
    docsUrl: 'https://developers.facebook.com/docs/marketing-api/reference/ad-account/campaigns/',
    lastVerified: null,
  },
  async publish(ctx, c, opts) {
    const acct = ctx.credentials?.adAccountId;
    const pageId = ctx.credentials?.pageId;
    if (!acct || !pageId) throw new ProviderError('missing_credentials', 'Add the ad account ID and Page ID for Meta.', 'meta_ads');
    const account = await metaCall(ctx, 'GET', acct, { fields: 'currency' });
    requireAccountCurrency('Meta', account.currency, c, 'meta_ads');
    const ids: Record<string, string> = {};
    await building(ids, async () => {
      const campaign = await metaCall(ctx, 'POST', `${acct}/campaigns`, {
        name: c.name, objective: c.objective, status: 'PAUSED', special_ad_categories: '[]', buying_type: 'AUCTION',
        ...(opts.maxSpendCents >= META_MIN_SPEND_CAP ? { spend_cap: String(opts.maxSpendCents) } : {}),
      });
      ids.campaign = campaign.id;
      const optimization = c.objective === 'OUTCOME_SALES' && c.pixelId ? 'OFFSITE_CONVERSIONS' : c.objective === 'OUTCOME_AWARENESS' ? 'REACH' : 'LINK_CLICKS';
      const adset = await metaCall(ctx, 'POST', `${acct}/adsets`, {
        name: `${c.name} · ${c.countries.join(',')}`, campaign_id: campaign.id, status: 'PAUSED',
        // A lifetime budget with an end time is a hard total; a daily budget alone is not.
        lifetime_budget: String(opts.maxSpendCents), billing_event: 'IMPRESSIONS', optimization_goal: optimization, bid_strategy: 'LOWEST_COST_WITHOUT_CAP',
        start_time: isoStart(c.startDate), end_time: isoEnd(c.endDate),
        targeting: JSON.stringify({ geo_locations: { countries: c.countries }, age_min: c.ageMin, age_max: c.ageMax, ...(c.placements === 'feeds' ? { publisher_platforms: ['facebook', 'instagram'], facebook_positions: ['feed'], instagram_positions: ['stream'] } : c.placements === 'stories_reels' ? { publisher_platforms: ['facebook', 'instagram'], facebook_positions: ['story', 'facebook_reels'], instagram_positions: ['story', 'reels'] } : {}) }),
        ...(optimization === 'OFFSITE_CONVERSIONS' ? { promoted_object: JSON.stringify({ pixel_id: c.pixelId, custom_event_type: 'PURCHASE' }) } : {}),
      });
      ids.adset = adset.id;
      let n = 0;
      for (const cr of opts.creatives) {
        const linkData = { link: c.destinationUrl, message: c.primaryText, name: c.headline, call_to_action: { type: 'SHOP_NOW', value: { link: c.destinationUrl } }, ...(cr.imageUrl ? { picture: cr.imageUrl } : {}) };
        const creative = await metaCall(ctx, 'POST', `${acct}/adcreatives`, { name: `${c.name} creative ${++n}`, object_story_spec: JSON.stringify({ page_id: pageId, link_data: linkData }) });
        const ad = await metaCall(ctx, 'POST', `${acct}/ads`, { name: `${c.name} ad ${n}`, adset_id: adset.id, creative: JSON.stringify({ creative_id: creative.id }), status: 'PAUSED' });
        ids[`ad_${n}`] = ad.id;
      }
      // Children first, the campaign last: nothing delivers until the campaign itself is ACTIVE,
      // so a failure anywhere before the final call leaves nothing running.
      for (const [k, id] of Object.entries(ids)) if (k.startsWith('ad_')) await metaCall(ctx, 'POST', id, { status: 'ACTIVE' });
      await metaCall(ctx, 'POST', adset.id, { status: 'ACTIVE' });
    });
    await switchOn(ids, () => metaCall(ctx, 'POST', ids.campaign, { status: 'ACTIVE' }), () => metaCall(ctx, 'POST', ids.campaign, { status: 'PAUSED' }));
    return { externalIds: ids };
  },
  async setStatus(ctx, ids, status) {
    await metaCall(ctx, 'POST', ids.campaign, { status: status === 'active' ? 'ACTIVE' : 'PAUSED' });
  },
  async setDailyBudget(ctx, ids, _daily, max) {
    await metaCall(ctx, 'POST', ids.adset, { lifetime_budget: String(max) });
    if (max >= META_MIN_SPEND_CAP) await metaCall(ctx, 'POST', ids.campaign, { spend_cap: String(max) });
  },
  async metrics(ctx, ids): Promise<Record<string, Metric>> {
    const r = await metaCall(ctx, 'GET', `${ids.campaign}/insights`, { date_preset: 'maximum', fields: 'spend,impressions,clicks,ctr,cpc,actions,purchase_roas', action_attribution_windows: '["7d_click","1d_view"]' });
    const row = r.data?.[0];
    const at = new Date().toISOString();
    const src = 'Meta Insights (7-day click, 1-day view)';
    if (!row) return { spend: unavailable('No delivery yet'), impressions: unavailable('No delivery yet'), clicks: unavailable('No delivery yet') };
    const purchases = row.actions?.find((a: { action_type: string }) => a.action_type === 'purchase' || a.action_type === 'offsite_conversion.fb_pixel_purchase');
    const roas = row.purchase_roas?.[0]?.value;
    return {
      spend: providerMetric(Math.round(Number(row.spend) * 100), src, at),
      impressions: providerMetric(Number(row.impressions), src, at),
      clicks: providerMetric(Number(row.clicks), src, at),
      ctr: providerMetric(Number(row.ctr), src, at),
      cpc: row.cpc !== undefined ? providerMetric(Math.round(Number(row.cpc) * 100), src, at) : unavailable(),
      conversions: purchases ? providerMetric(Number(purchases.value), src, at) : unavailable('Purchases need a pixel and conversion events'),
      cpa: purchases && Number(purchases.value) > 0 ? derived(Math.round(Number(row.spend) * 100 / Number(purchases.value)), 'spend ÷ purchases', at) : unavailable('No attributed purchases'),
      roas: roas !== undefined ? providerMetric(Number(roas), src, at) : unavailable('ROAS needs purchase values from a pixel'),
    };
  },
  async test(ctx) {
    const acct = ctx.credentials?.adAccountId;
    if (!acct) throw new ProviderError('missing_credentials', 'Add the ad account ID.', 'meta_ads');
    const r = await metaCall(ctx, 'GET', acct, { fields: 'name,account_status,currency' });
    return { ok: r.account_status === 1, message: `${r.name} (${r.currency}) — ${r.account_status === 1 ? 'active' : `status ${r.account_status}`}` };
  },
};

// ---- TikTok Business API (docs/PROVIDER_RESEARCH.md §7; field names from the official SDK) ----

async function ttCall(ctx: ProviderContext, method: 'GET' | 'POST', path: string, body: Record<string, unknown>) {
  const token = ctx.credentials?.accessToken;
  if (!token) throw new ProviderError('missing_credentials', 'Connect a TikTok ad account first.', 'tiktok_ads');
  const base = 'https://business-api.tiktok.com/open_api/v1.3/';
  const res = method === 'GET'
    ? await ctx.fetch(`${base}${path}?${new URLSearchParams(Object.fromEntries(Object.entries(body).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)])))}`, { headers: { 'Access-Token': token } })
    : await ctx.fetch(`${base}${path}`, { method: 'POST', headers: { 'Access-Token': token, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (res.status !== 200) throw classifyHttp('TikTok Business API', res.status, res.text);
  const b = JSON.parse(res.text);
  if (b.code !== 0) throw new ProviderError(b.code === 40100 ? 'rate_limited' : 'provider_error', `TikTok: ${b.message}`, 'tiktok_ads', b.code === 40100);
  return b.data;
}

/**
 * TikTok location IDs for the target countries, read from the ad account with
 * GET /search/region/ ("Get available locations by advertiser ID", checked
 * 2026-12-19). A JSON map saved by older versions still wins.
 */
export async function tiktokLocationIds(ctx: ProviderContext, advertiserId: string, countries: string[]): Promise<string[]> {
  let saved: Record<string, string> = {};
  try { saved = JSON.parse(ctx.credentials?.locationIds || '{}'); } catch { /* ignore a broken old map */ }
  let available: Record<string, string> | null = null;
  const out: string[] = [];
  const missing: string[] = [];
  for (const cc of countries) {
    if (saved[cc]) { out.push(String(saved[cc])); continue; }
    if (!available) {
      const d = await ttCall(ctx, 'GET', 'search/region/', { advertiser_id: advertiserId });
      available = {};
      for (const r of d?.region_list ?? []) if (r.region_level === 'COUNTRY' && r.country_code && r.region_id) available[String(r.country_code).toUpperCase()] = String(r.region_id);
    }
    if (available[cc]) out.push(available[cc]); else missing.push(cc);
  }
  if (missing.length) throw new ProviderError('bad_request', `TikTok does not offer ads in ${missing.join(', ')} for this ad account. Remove ${missing.length > 1 ? 'those countries' : 'that country'} from the campaign.`, 'tiktok_ads');
  return out;
}

/**
 * From 1 January 2027 TikTok's /campaign/create/ and /adgroup/create/ no longer
 * make non-Search campaigns for the Sales objective (WEB_CONVERSIONS), so those
 * go through the Upgraded Smart+ endpoints (smart_plus/...). Traffic, Reach and
 * Video views keep the classic endpoints, which the change does not touch.
 * Field names from TikTok's Upgraded Smart+ reference, read 2026-12-19.
 */
const usesSmartPlus = (objective: string) => objective === 'WEB_CONVERSIONS';

export const tiktokAds: CampaignAdapter = {
  info: {
    id: 'tiktok_ads', name: 'TikTok Ads', category: 'campaigns', status: 'implemented_unverified',
    summary: 'Creates campaigns and ad groups in your TikTok ad account through the Business API.',
    capabilities: ['Connect with TikTok: approve once, no token to copy', 'Campaign with lifetime budget cap', 'Ad group with daily budget, schedule, countries and ages', 'Website sales campaigns on TikTok’s Smart+ setup, optimized for purchases on your pixel', 'Pause and resume', 'Reporting: spend, impressions, clicks, CTR, CPC, conversions'],
    unsupported: ['Ad creation from uploaded video (needs a TikTok video ID; upload manually in Ads Manager)', 'Interest targeting'],
    credentials: [
      { key: 'appId', label: 'App ID', secret: false, optional: true, help: 'From your app on TikTok API for Business: My Apps → your app → Basic Information.' },
      { key: 'appSecret', label: 'Secret', secret: true, optional: true, help: 'Same page as the App ID.' },
      { key: 'accessToken', label: 'Access token', secret: true, help: 'Filled in when you press Connect with TikTok.' },
      { key: 'advertiserId', label: 'Advertiser ID', secret: false, help: 'Filled in when you press Connect with TikTok. Change it to use another ad account you approved.' },
      { key: 'pixelId', label: 'Pixel ID', secret: false, optional: true, help: 'Needed for Website conversions campaigns. In TikTok Ads Manager: Tools → Events → Web events.' },
    ],
    approvals: ['A developer app on TikTok API for Business with ad management permissions, approved by TikTok', 'An advertiser account with a payment method you control', 'A TikTok pixel on your store, for Website conversions campaigns'],
    limitations: ['Not yet tested against a live TikTok ad account: run a test connection first.', 'No ad is created: the campaign and a paused ad group are set up with your caps, and you add the video ad and switch the ad group on in TikTok Ads Manager.', 'The ad account currency must match the campaign currency.'],
    costs: 'You pay TikTok for ad delivery.',
    docsUrl: 'https://business-api.tiktok.com/portal/docs',
    lastVerified: null,
  },
  async publish(ctx, c, opts) {
    const adv = ctx.credentials?.advertiserId;
    if (!adv) throw new ProviderError('missing_credentials', 'Connect your TikTok ad account first: Integrations → TikTok Ads → Connect with TikTok.', 'tiktok_ads');
    const smart = usesSmartPlus(c.objective);
    const pixel = ctx.credentials?.pixelId;
    if (smart && !pixel) throw new ProviderError('bad_request', 'Website conversions campaigns need your TikTok pixel ID. Add it under Integrations → TikTok Ads, or choose the Traffic objective.', 'tiktok_ads');
    const info = await ttCall(ctx, 'GET', 'advertiser/info/', { advertiser_ids: [adv], fields: ['currency'] });
    requireAccountCurrency('TikTok', info?.list?.[0]?.currency, c, 'tiktok_ads');
    const locIds = await tiktokLocationIds(ctx, adv, c.countries);
    const start = `${c.startDate} 00:00:00`, end = `${c.endDate} 23:59:59`;
    const ids: Record<string, string> = smart ? { api: 'smart_plus' } : {};
    await building(ids, async () => {
      if (smart) {
        const campaign = await ttCall(ctx, 'POST', 'smart_plus/campaign/create/', {
          advertiser_id: adv, request_id: numericRequestId(opts.idempotencyKey), campaign_name: c.name,
          objective_type: 'WEB_CONVERSIONS', sales_destination: 'WEBSITE',
          budget_optimize_on: false, budget_mode: 'BUDGET_MODE_TOTAL', budget: opts.maxSpendCents / 100, operation_status: 'DISABLE',
        });
        ids.campaign = String(campaign.campaign_id);
        const adgroup = await ttCall(ctx, 'POST', 'smart_plus/adgroup/create/', {
          advertiser_id: adv, request_id: numericRequestId(`${opts.idempotencyKey}:adgroup`), campaign_id: ids.campaign,
          adgroup_name: `${c.name} · ${c.countries.join(',')}`, operation_status: 'DISABLE',
          promotion_type: 'WEBSITE', optimization_goal: 'CONVERT', pixel_id: pixel, optimization_event: 'SHOPPING',
          bid_type: 'BID_TYPE_NO_BID', billing_event: 'OCPM',
          budget_mode: 'BUDGET_MODE_DAY', budget: c.dailyBudgetCents / 100,
          schedule_type: 'SCHEDULE_START_END', schedule_start_time: start, schedule_end_time: end,
          placement_type: 'PLACEMENT_TYPE_AUTOMATIC',
          targeting_optimization_mode: 'MANUAL', targeting_spec: { location_ids: locIds, age_groups: tiktokAgeGroups(c.ageMin, c.ageMax) },
        });
        ids.adgroup = String(adgroup.adgroup_id);
      } else {
        const campaign = await ttCall(ctx, 'POST', 'campaign/create/', { advertiser_id: adv, campaign_name: c.name, objective_type: c.objective, budget_mode: 'BUDGET_MODE_TOTAL', budget: opts.maxSpendCents / 100, operation_status: 'DISABLE', request_id: numericRequestId(opts.idempotencyKey) });
        ids.campaign = String(campaign.campaign_id);
        const adgroup = await ttCall(ctx, 'POST', 'adgroup/create/', {
          advertiser_id: adv, campaign_id: campaign.campaign_id, adgroup_name: `${c.name} · ${c.countries.join(',')}`,
          budget_mode: 'BUDGET_MODE_DAY', budget: c.dailyBudgetCents / 100, schedule_type: 'SCHEDULE_START_END',
          schedule_start_time: start, schedule_end_time: end,
          optimization_goal: c.objective === 'REACH' ? 'REACH' : 'CLICK',
          billing_event: c.objective === 'REACH' ? 'CPM' : 'CPC', pacing: 'PACING_MODE_SMOOTH', placement_type: 'PLACEMENT_TYPE_AUTOMATIC',
          location_ids: locIds, age_groups: tiktokAgeGroups(c.ageMin, c.ageMax), operation_status: 'DISABLE',
        });
        ids.adgroup = String(adgroup.adgroup_id);
      }
    });
    const statusPath = smart ? 'smart_plus/campaign/status/update/' : 'campaign/status/update/';
    await switchOn(ids,
      () => ttCall(ctx, 'POST', statusPath, { advertiser_id: adv, campaign_ids: [ids.campaign], operation_status: 'ENABLE' }),
      () => ttCall(ctx, 'POST', statusPath, { advertiser_id: adv, campaign_ids: [ids.campaign], operation_status: 'DISABLE' }));
    return { externalIds: { ...ids, note: 'No ad was created: add the video ad in TikTok Ads Manager and switch the ad group on there. Nothing delivers until you do.' } };
  },
  async setStatus(ctx, ids, status) {
    const path = ids.api === 'smart_plus' ? 'smart_plus/campaign/status/update/' : 'campaign/status/update/';
    await ttCall(ctx, 'POST', path, { advertiser_id: ctx.credentials?.advertiserId, campaign_ids: [ids.campaign], operation_status: status === 'active' ? 'ENABLE' : 'DISABLE' });
  },
  async setDailyBudget(ctx, ids, daily, max) {
    const sp = ids.api === 'smart_plus' ? 'smart_plus/' : '';
    await ttCall(ctx, 'POST', `${sp}campaign/update/`, { advertiser_id: ctx.credentials?.advertiserId, campaign_id: ids.campaign, budget: max / 100 });
    await ttCall(ctx, 'POST', `${sp}adgroup/budget/update/`, { advertiser_id: ctx.credentials?.advertiserId, budget: [{ adgroup_id: ids.adgroup, budget: daily / 100 }] });
  },
  async metrics(ctx, ids): Promise<Record<string, Metric>> {
    const d = await ttCall(ctx, 'GET', 'report/integrated/get/', { advertiser_id: ctx.credentials?.advertiserId ?? '', report_type: 'BASIC', data_level: 'AUCTION_CAMPAIGN', dimensions: ['campaign_id'], metrics: ['spend', 'impressions', 'clicks', 'ctr', 'cpc', 'conversion'], query_lifetime: 'true', filtering: [{ field_name: 'campaign_ids', filter_type: 'IN', filter_value: JSON.stringify([ids.campaign]) }] });
    const m = d.list?.[0]?.metrics;
    const at = new Date().toISOString();
    const src = 'TikTok reporting (lifetime)';
    if (!m) return { spend: unavailable('No delivery yet') };
    return {
      spend: providerMetric(Math.round(Number(m.spend) * 100), src, at),
      impressions: providerMetric(Number(m.impressions), src, at),
      clicks: providerMetric(Number(m.clicks), src, at),
      ctr: providerMetric(Number(m.ctr), src, at),
      cpc: providerMetric(Math.round(Number(m.cpc) * 100), src, at),
      conversions: m.conversion !== undefined ? providerMetric(Number(m.conversion), src, at) : unavailable('Conversions need the TikTok pixel'),
      roas: unavailable('Not requested from TikTok reporting'),
    };
  },
  async test(ctx) {
    const d = await ttCall(ctx, 'GET', 'advertiser/info/', { advertiser_ids: [ctx.credentials?.advertiserId ?? ''] });
    return { ok: true, message: `Connected to ${d.list?.[0]?.name ?? 'advertiser'}.` };
  },
};

export const CAMPAIGN_ADAPTERS: Record<string, CampaignAdapter> = { meta: metaAds, tiktok: tiktokAds };
