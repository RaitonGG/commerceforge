import type { AdsProvider, SuppliersProvider, ProviderInfo } from './types.js';
import { metaAdLibrary } from './ads/meta.js';
import { tiktokAdLibrary } from './ads/tiktok.js';
import { sampleAdsProvider, sampleSuppliersProvider } from './sample/index.js';
import { cjProvider, aliexpressProvider } from './suppliers/index.js';
import { AI_PROVIDERS } from './ai/index.js';
import { shopifyInfo } from './store/shopify.js';
import { metaAds, tiktokAds } from './campaigns/index.js';

export const ADS_PROVIDERS: AdsProvider[] = [metaAdLibrary, tiktokAdLibrary, sampleAdsProvider];
export const SUPPLIER_PROVIDERS: SuppliersProvider[] = [aliexpressProvider, cjProvider, sampleSuppliersProvider];

const builtinComposer: ProviderInfo = {
  id: 'browser_composer', name: 'Built-in video composer', category: 'media', status: 'implemented',
  summary: 'Renders storyboard scenes with your product images, captions and brand into WebM video in your browser.',
  capabilities: ['9:16, 1:1, 4:5 and 16:9', 'Scene timing', 'Ken Burns motion', 'Captions', 'Brand end card', 'MP4 export where the browser supports it, WebM otherwise'],
  unsupported: ['AI video generation', 'Voiceover audio', 'MP4 in Firefox (it records WebM only)'],
  credentials: [], approvals: [], limitations: ['Runs in the browser; export time equals video length.'], costs: 'Free', docsUrl: '/docs/creative', lastVerified: '2026-12-19',
};

const plannedMedia: ProviderInfo[] = [
  { id: 'image_generation', name: 'Image generation', category: 'media', status: 'planned', summary: 'Generate product scenes with an image model.', capabilities: [], unsupported: ['Not implemented in this release'], credentials: [], approvals: [], limitations: ['Use product images you have rights to, or upload your own.'], costs: '—', docsUrl: '', lastVerified: null },
  { id: 'video_generation', name: 'AI video generation', category: 'media', status: 'planned', summary: 'Generate clips with a video model.', capabilities: [], unsupported: ['Not implemented in this release'], credentials: [], approvals: [], limitations: ['The built-in composer turns images into video today.'], costs: '—', docsUrl: '', lastVerified: null },
  { id: 'tts', name: 'Text-to-speech voiceover', category: 'media', status: 'planned', summary: 'Generate voiceover audio from scripts.', capabilities: [], unsupported: ['Not implemented in this release'], credentials: [], approvals: [], limitations: ['Scripts include voiceover text you can record yourself.'], costs: '—', docsUrl: '', lastVerified: null },
];

const stripeInfo: ProviderInfo = {
  id: 'stripe', name: 'Stripe', category: 'billing', status: 'implemented_unverified',
  summary: 'Hosted-edition subscriptions: checkout, customer portal and signed webhooks. Configured by the instance operator through environment variables.',
  capabilities: ['Subscription checkout', 'Customer portal', 'Webhook signature verification', 'Idempotent event handling'],
  unsupported: ['Usage-based billing'], credentials: [], approvals: ['A Stripe account; use test mode until launch'],
  limitations: ['Only active when COMMERCEFORGE_MODE=hosted.'], costs: 'Stripe processing fees.', docsUrl: 'https://docs.stripe.com/billing/subscriptions/build-subscriptions', lastVerified: null,
};

/** Direct links to the page where each provider's credentials are created (checked 2026-12-19). */
const GET_KEYS: Record<string, NonNullable<ProviderInfo['getKeys']>> = {
  // Order from facebook.com/ads/library/api. Skipping step 1 makes every search fail with error code 10.
  meta_ad_library: { url: 'https://www.facebook.com/ID', steps: [
    { text: 'Confirm your identity and location with Meta. This is required for the Ad Library API, and Meta can take a few days to approve it.', url: 'https://www.facebook.com/ID', linkLabel: 'Confirm identity' },
    { text: 'Create a Meta for Developers account and an app (My apps → Create app).', url: 'https://developers.facebook.com/apps', linkLabel: 'Meta for Developers' },
    { text: 'After Meta confirms your identity, open the Graph API Explorer, choose your app and press Generate Access Token. Paste the token here.', url: 'https://developers.facebook.com/tools/explorer/', linkLabel: 'Graph API Explorer' },
    { text: 'Explorer tokens expire within hours. For one that lasts about 60 days, paste it into the Access Token Debugger and press Extend Access Token.', url: 'https://developers.facebook.com/tools/debug/accesstoken/', linkLabel: 'Access Token Debugger' },
  ] },
  tiktok_ad_library: { url: 'https://developers.tiktok.com/application/commercial-content-api', steps: [
    { text: 'Sign up for TikTok for Developers with an official work or organisation email address.', url: 'https://developers.tiktok.com/signup', linkLabel: 'TikTok for Developers' },
    { text: 'Apply for the Commercial Content API. TikTok reviews it in about 2 working days. It covers ads shown in the EU only.', url: 'https://developers.tiktok.com/application/commercial-content-api', linkLabel: 'Apply' },
    { text: 'After approval, open your app in the developer portal and copy its client key and client secret here.', url: 'https://developers.tiktok.com/apps/', linkLabel: 'Your apps' },
  ] },
  cj: { url: 'https://www.cjdropshipping.com/my.html#/authorize/API', steps: [
    { text: 'Sign in to CJdropshipping and open Authorization → API. If there is no API tab, install it first: Apps → Install App → Others → API.', url: 'https://www.cjdropshipping.com/my.html#/authorize/API', linkLabel: 'CJ API page' },
    { text: 'Press Add API, give it a name, choose type API Key, and press Confirm.' },
    { text: 'Copy the key with the copy icon in the “API Key & MCP Token” column and paste it here. CJ’s API is free.' },
  ] },
  aliexpress: { url: 'https://openservice.aliexpress.com', steps: [
    { text: 'Join AliExpress Portals, the affiliate program. Your tracking ID is shown in your Portals account; it tags the affiliate links.', url: 'https://portals.aliexpress.com', linkLabel: 'AliExpress Portals' },
    { text: 'Create a developer account on the AliExpress Open Platform and complete your profile (User ID → Profile). AliExpress approves it.', url: 'https://openservice.aliexpress.com', linkLabel: 'Open Platform' },
    { text: 'In the App Console press Create, choose an affiliate app category, fill in the name, and submit. Then press Apply Online to take the app live.', url: 'https://openservice.aliexpress.com', linkLabel: 'App Console' },
    { text: 'In the app list open Manage → Basic Information → View, and copy the App Key and App Secret here.' },
  ] },
  shopify: { url: 'https://dev.shopify.com/dashboard/', steps: [
    { text: 'Open the Shopify Dev Dashboard with the account that owns your store. For a free test store, create one there under Stores.', url: 'https://dev.shopify.com/dashboard/', linkLabel: 'Dev Dashboard' },
    { text: 'Apps → Create app → Start from Dev Dashboard. On the app’s Versions page put these in Scopes: write_products,write_content,read_online_store_pages,write_online_store_pages. Press Release.' },
    { text: 'On the app’s overview press Install app and pick your store.' },
    { text: 'Open the app’s Settings: copy the Client ID and Client secret here, with your store domain (your-store.myshopify.com). Stores can no longer make custom apps in the admin since January 2026, so this is the way in.' },
  ] },
  meta_ads: { url: 'https://developers.facebook.com/apps', steps: [
    { text: 'Open your app at Meta for Developers (or create one) and add the use case “Create & manage ads with Marketing API”.', url: 'https://developers.facebook.com/apps', linkLabel: 'Your Meta apps' },
    { text: 'In the app’s Quickstart choose Create an Ad Campaign, then Create Sandbox Ad Account and pick one of your Facebook Pages. A sandbox account has no payment method, so it can never spend.' },
    { text: 'Press Generate Access Token, tick the permissions, and press Get Token. Copy the token and the ad account ID (act_…) here, with your Page ID.', url: 'https://www.facebook.com/pages/?category=your_pages', linkLabel: 'Your Pages' },
  ] },
  tiktok_ads: { url: 'https://business-api.tiktok.com/portal/apps', steps: [
    { text: 'Register as a developer on TikTok API for Business and create an app with campaign management permissions. TikTok reviews it.', url: 'https://business-api.tiktok.com/portal/apps', linkLabel: 'My apps' },
    { text: 'TikTok retired sandbox ad accounts on 1 December 2026, so connect your real ad account: open the app’s advertiser authorization link, approve, and exchange the auth code for a long-term access token as TikTok’s guide shows.', url: 'https://business-api.tiktok.com/portal/docs', linkLabel: 'TikTok API docs' },
    { text: 'Copy your advertiser ID from TikTok Ads Manager and paste it with the token. Connecting is safe: CommerceForge creates campaigns switched off and starts nothing until you authorize a maximum spend.', url: 'https://ads.tiktok.com', linkLabel: 'Ads Manager' },
  ] },
  anthropic: { url: 'https://platform.claude.com/settings/keys', steps: [
    { text: 'Sign in to the Claude Console and press Create Key. Copy the key (it starts with sk-ant-) and paste it here.', url: 'https://platform.claude.com/settings/keys', linkLabel: 'Claude Console keys' },
    { text: 'The API is billed separately from a Claude.ai subscription: add credits under Billing first, or every request is refused.', url: 'https://platform.claude.com/settings/billing', linkLabel: 'Billing' },
  ] },
  openai: { url: 'https://platform.openai.com/api-keys', steps: [
    { text: 'Press Create new secret key, give it a name, and copy it (it starts with sk-). OpenAI shows it only once.', url: 'https://platform.openai.com/api-keys', linkLabel: 'OpenAI API keys' },
    { text: 'The API is billed separately from ChatGPT Plus: add credit under Billing first, or requests fail with a quota error.', url: 'https://platform.openai.com/settings/organization/billing/overview', linkLabel: 'Billing' },
  ] },
  gemini: { url: 'https://aistudio.google.com/apikey', steps: [
    { text: 'Sign in with your Google account and press Create API key. Copy it and paste it here. Gemini has a free tier, so no card is needed to start.', url: 'https://aistudio.google.com/apikey', linkLabel: 'Google AI Studio keys' },
  ] },
  openrouter: { url: 'https://openrouter.ai/settings/keys', steps: [
    { text: 'Easiest: press Sign in with OpenRouter below and approve. No key to copy.' },
    { text: 'Or create a key yourself and paste it here.', url: 'https://openrouter.ai/settings/keys', linkLabel: 'OpenRouter keys' },
    { text: 'Either way, add credits on OpenRouter; free models work without credit.', url: 'https://openrouter.ai/settings/credits', linkLabel: 'Credits' },
  ] },
  ollama: { url: 'https://ollama.com/download', steps: [
    { text: 'Install Ollama on the computer that runs CommerceForge.', url: 'https://ollama.com/download', linkLabel: 'Download Ollama' },
    { text: 'Download a model in a terminal, for example “ollama pull gemma3”. CommerceForge uses the first model you have unless you name one below.', url: 'https://ollama.com/search', linkLabel: 'Browse models' },
    { text: 'Leave the fields empty and press Save, then Test connection. No key needed. Fill Base URL only if Ollama runs on another machine (in Docker: http://host.docker.internal:11434/v1).' },
  ] },
  openai_compatible: { url: 'https://developers.openai.com/api/reference/resources/chat', steps: [
    { text: 'Use this for any service that speaks the OpenAI chat API: Groq, Together, DeepSeek, LM Studio, vLLM and others.' },
    { text: 'Paste the service’s base URL (it usually ends in /v1, for example https://api.groq.com/openai/v1), its API key if it needs one, and a model name from its model list.' },
    { text: 'Press Save, then Test connection: it asks the service for its model list.' },
  ] },
  stripe: { url: 'https://dashboard.stripe.com/test/apikeys', steps: 'Keep Test mode on and copy the secret key into STRIPE_SECRET_KEY in .env.' },
};

export function allProviderInfo(): ProviderInfo[] {
  return withKeys([
    ...ADS_PROVIDERS.map(p => p.info),
    ...SUPPLIER_PROVIDERS.map(p => p.info),
    shopifyInfo,
    metaAds.info, tiktokAds.info,
    ...AI_PROVIDERS.map(p => p.info),
    builtinComposer, ...plannedMedia,
    stripeInfo,
  ]);
}

const withKeys = (list: ProviderInfo[]) => list.map(i => (GET_KEYS[i.id] && !i.getKeys ? { ...i, getKeys: GET_KEYS[i.id] } : i));

export const adsProvider = (id: string) => ADS_PROVIDERS.find(p => p.info.id === id);
export const supplierProvider = (id: string) => SUPPLIER_PROVIDERS.find(p => p.info.id === id);
