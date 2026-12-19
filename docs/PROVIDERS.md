# Providers

Status words: **Available** — tested end to end here. **Unverified** — built from the provider's official documentation (see [PROVIDER_RESEARCH.md](PROVIDER_RESEARCH.md)), not yet run against a live account. **Sample** — fictional data for the guided project. **Planned** — not in this release.

No live account was available while building, so every live adapter is **Unverified**. Each has a connection test in Integrations. Report what fails and it gets fixed against the real response.

| Area | Provider | Status | What it cannot do |
|---|---|---|---|
| Ad research | Meta Ad Library API | Unverified | Commercial ads that never reached the EU, the UK or Brazil are not in the API. No spend or impressions for commercial ads. Needs identity confirmation with Meta. |
| Ad research | TikTok Commercial Content API | Unverified | EU ads only. Needs an approved research/commercial content application. |
| Ad research | Sample | Sample | Fictional. |
| Suppliers | AliExpress (affiliate API) | Unverified | Exact shipping cost is not in search results. Needs an AliExpress affiliate app key. |
| Suppliers | CJdropshipping | Unverified | No ratings. Shipping needs a separate freight quote per variant. |
| Suppliers | Sample | Sample | Fictional. |
| Store | Shopify Admin API | Unverified | Cannot create a store or a subscription. Products and pages are created as drafts / unpublished only. Client-credentials sign-in (Dev Dashboard app) works only for stores in the app's own Shopify organization; other stores need OAuth. New admin-created custom apps are no longer possible (Shopify, 2026-01-01). |
| Campaigns | Meta Marketing API | Unverified | Special ad categories, detailed interest targeting. Needs an ad account, a Page and a pixel. |
| Campaigns | TikTok Marketing API | Unverified | Creating ads from a video file needs a TikTok video ID (upload in Ads Manager). Interest targeting. |
| AI text | Anthropic, OpenAI, Gemini, OpenAI-compatible, Ollama | Unverified | Image, video and voice generation. |
| Media | Built-in browser video composer | Available | No AI footage, no voiceover audio. Records MP4 where the browser supports it, WebM otherwise (Firefox). Ad platform acceptance untested. |
| Media | Image / video generation, text-to-speech | Planned | — |
| Billing | Stripe Checkout and Billing Portal | Unverified | Usage-based billing. Live keys refused unless `ALLOW_LIVE_BILLING=true`. |

What is deliberately not done: scraping consumer interfaces of any platform, reusing other advertisers' media, inventing metrics the APIs do not return (spend, impressions, sales, ROAS for other people's ads).
