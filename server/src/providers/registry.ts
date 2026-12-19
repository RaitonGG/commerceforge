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
  tiktok_ad_library: { url: 'https://developers.tiktok.com/products/commercial-content-api', steps: 'Apply for the Commercial Content API. After approval, copy the client key and secret from your developer portal.' },
  cj: { url: 'https://www.cjdropshipping.com/my.html#/authorize/API', steps: 'Sign in, press Add API, choose type API Key and copy it. If the page is missing, install the API app (App Store → Others) first.' },
  aliexpress: { url: 'https://portals.aliexpress.com', steps: 'Join the affiliate program, create an app in the AliExpress Open Platform, then copy the App Key, App Secret and your tracking ID.' },
  shopify: { url: 'https://dev.shopify.com', steps: 'In the Dev Dashboard create a free dev store and an app, install the app on the store, then copy the client ID and secret from the app’s Settings.' },
  meta_ads: { url: 'https://developers.facebook.com/apps', steps: 'Open your app, add the Create and manage ads use case, then use Quickstart to create a sandbox ad account and generate a token. A sandbox account never spends.' },
  tiktok_ads: { url: 'https://business-api.tiktok.com/portal', steps: 'Create a developer app. Its Sandbox Ad Account section shows an advertiser ID and a Generate access token button.' },
  anthropic: { url: 'https://console.anthropic.com/settings/keys', steps: 'Create a key and paste it here.' },
  openai: { url: 'https://platform.openai.com/api-keys', steps: 'Create a secret key and paste it here.' },
  gemini: { url: 'https://aistudio.google.com/apikey', steps: 'Create an API key and paste it here.' },
  openrouter: { url: 'https://openrouter.ai/settings/keys', steps: 'Sign in with OpenRouter in Settings → AI models, or create a key here and paste it.' },
  ollama: { url: 'https://ollama.com/download', steps: 'Install Ollama, run “ollama pull llama3.1”, and keep the default address. No key needed.' },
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
