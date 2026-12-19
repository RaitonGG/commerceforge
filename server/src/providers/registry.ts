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
  capabilities: ['9:16, 1:1, 4:5 and 16:9', 'Scene timing', 'Ken Burns motion', 'Captions', 'Brand end card', 'WebM export'],
  unsupported: ['AI video generation', 'Voiceover audio', 'MP4 export (convert WebM with any tool if a platform needs MP4)'],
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

export function allProviderInfo(): ProviderInfo[] {
  return [
    ...ADS_PROVIDERS.map(p => p.info),
    ...SUPPLIER_PROVIDERS.map(p => p.info),
    shopifyInfo,
    metaAds.info, tiktokAds.info,
    ...AI_PROVIDERS.map(p => p.info),
    builtinComposer, ...plannedMedia,
    stripeInfo,
  ];
}

export const adsProvider = (id: string) => ADS_PROVIDERS.find(p => p.info.id === id);
export const supplierProvider = (id: string) => SUPPLIER_PROVIDERS.find(p => p.info.id === id);
