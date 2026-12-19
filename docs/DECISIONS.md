# Decisions

Each row: what was decided, why, and how to undo it.

## Rebuild instead of extending the beta

The beta (`OpenBot/Shared/company/products/dropshipping-research`) is a 155-line Python standard-library server with one HTML page: a manual shortlist of products and supplier rows, a CSV export, an empty SQLite file and 77 lines of tests. It has no ad search, supplier API, store, creative or campaign code, no accounts and no license file. Its good ideas were kept: separate currencies are never mixed, missing costs block the margin calculation, and an explicit 0 means a known zero. The beta folder was read only and left untouched.

CommerceForge is a new codebase in TypeScript on Node 22: one language across server and browser, a built-in SQLite driver (`node:sqlite`, no native build step), and a single container to self-host.

## Single process, SQLite, DB-backed jobs

Self-hosters get one container and one volume. Jobs (ad search, generation, publish) run from a leased SQLite table with idempotency keys and retries, so a restart never loses or doubles work. To scale out later, the job table and `Db` class are the two seams to replace (Postgres + a worker process).

## Spend authorization is enforced on the server, per configuration

The browser cannot publish: the server checks the state machine, the configuration hash and the exact maximum. Meta receives that maximum as a hard lifetime budget, TikTok as a total campaign budget. Development and test servers refuse live publishing unless `ALLOW_LIVE_PUBLISH=true`; sample projects never publish.

## Templates before AI

Every generator has a deterministic template path, so the product works with no AI key and no data leaves the server by default. AI providers are opt-in, need a consent switch, and their output must pass the same schema and claim checks.

## Video in the browser

The built-in composer records with Canvas + MediaRecorder: MP4 (H.264) where the browser can record it (recent Chrome, Edge and Safari), WebM otherwise. No server-side ffmpeg, no paid video API, no upload of user media to third parties. Trade-offs: rendering runs in real time and needs the tab visible; browser recordings have no seek index, so some players show no duration (a WebM recording reports "Duration N/A" in ffprobe). Whether Meta and TikTok accept these files has not been tested with a real upload; if one is refused, re-encode it with ffmpeg (`ffmpeg -i in.webm -c:v libx264 -pix_fmt yuv420p out.mp4`).

## No exchange rates

Supplier prices in another currency are shown but never converted. The user enters the cost in the project currency at the rate their card actually charges. A guessed rate would make the break-even numbers look exact when they are not.

## Demo data is off unless you turn it on

A fictional demo project exists only to take the README screenshots and for development. It is off by default (2026-12-19, owner's call: a made-up project in a real workspace makes no sense). `SAMPLE_MODE=true` turns it on: the demo ads and suppliers appear and a "guided sample" card offers the project. It is a normal project flagged `is_sample`, labelled on every screen, and the authorization and publish paths refuse it on the server. Its product photos are in `assets/sample/`.

## Hosted plans sell hosting, not limits (2026-12-19)

Starter has 5 active products, Growth and Scale unlimited. No plan includes AI credits or caps video renders: AI runs on the customer's own key or a local Ollama model, and renders run on our server at no per-video cost. Plans differ by active products, team members and jobs running at once. Capping things that cost us nothing pushed buyers to self-host instead of paying for hosting.

## ChatGPT and Claude connect over MCP with OAuth, not by reusing their logins (2026-12-19)

Some desktop apps let users "sign in with ChatGPT/Claude" by reusing the official CLIs' OAuth client IDs (Codex CLI, Claude Code, Gemini CLI) to spend the user's subscription. That impersonates another vendor's client and breaks their terms, so CommerceForge does not do it. Instead it is an MCP server with standard OAuth 2.1 (protected-resource metadata, dynamic client registration, PKCE S256). Users add it as a custom connector in Claude or ChatGPT and chat there on their own plan. Tokens issued this way never get the spend permission. For API usage, OpenRouter's documented PKCE sign-in gives the user's own key without copying it.

## Defaults owners may want to change

| Default | Where | Why |
|---|---|---|
| Suggested price = landed cost × 3, rounded to .99 | `core/economics.ts` | Common starting point; always editable and marked "Estimate". |
| Assumed CPA = 35% of price | `routes/source.ts` | Placeholder so "after ads" shows something; marked "Estimate". |
| First test budget = break-even CPA ÷ 5 per day, 7 days | `routes/launch.ts` | Small, bounded first test. |
| Maximum campaign length 90 days | `core/campaign.ts` | Keeps every authorization bounded. |
| Hosted plan limits (5 / unlimited / unlimited products; 2 / 5 / unlimited members) | `config/plans.json` | Configurable. |

## Open for the owner

- **License.** AGPL-3.0-only, chosen by the owner on 2026-12-19. Anyone may use, self-host and sell products with it; anyone who modifies it and runs it for others over a network must publish their changes under AGPL. Companies that will not do that can ask the owner for a commercial license. Dual licensing only works while the owner holds the rights to all code, so outside contributions need a contributor agreement (see CONTRIBUTING.md).
- **Publishing the repository** to GitHub, enrolling in referral programs, and connecting live ad accounts are left to the owner.

## AliExpress only, with the project's tracking ID (2026-12-19)

CJdropshipping is removed: it pays no commission, and each seller would need their own CJ account to place orders. AliExpress covers the same products. AliExpress product links carry the project's tracking ID from `ALIEXPRESS_PRODUCT_LINKS` (empty until the owner sets it; nothing is made up). Workspaces can't override it; self-hosters can change it in `.env`. It is disclosed in the README ("Referral commission") and next to each link in the app. Hosted servers can set `ALIEXPRESS_APP_KEY`/`ALIEXPRESS_APP_SECRET` so customers search with no setup; the secret never goes in the repo.

## AI credits and CommerceForge AI (2026-12-19)

Hosted plans are priced in euros (billed from Portugal) and include CommerceForge AI: three models named CommerceForge Flash, Dropshipper and Retailer (Google gemini-3.5-flash-lite, gemini-3.8-flash and gemini-4-neon, codes and prices checked on Google's pages that day) plus product images (gemini-nano-banana-2.1). Gemini 2.5 Flash is retired, and Google routes it to 3.5 Flash-Lite, so Flash uses that. Each plan gives 10% of its price as monthly credits. They reset each time the subscription is charged (Stripe `invoice.paid`), so on the customer's own billing date, and don't roll over; plan cards say "more credits" rather than amounts. Credits bought through Stripe never expire and are spent after the monthly ones. Model cost is 80% of the credit spent. The app names no upstream model; docs/PRIVACY.md names Google as processor for the operator's privacy policy, because GDPR requires it. The built-in models are hosted-only: self-hosted servers set AI up under Settings → AI models with their own keys. A prompt appears each time the balance reaches zero.

The AliExpress tracking ID and the Shopify/Hostinger referral links moved from `.env` into the code (`ALIEXPRESS_TRACKING_ID`, `PROJECT_REFERRAL_LINKS`), per the owner. All three are now set: tracking ID `commerceforge`, Hostinger code S7ZNOTABODCM, and the approved Shopify impact.com link.

Checked with real calls on 2026-12-19: all three text models answer and the image model returns a JPEG. The Dropshipper and Retailer models (and the image model) think before answering; Google bills that thinking as output, so credits charge answer plus thinking tokens, and every request leaves 8192 tokens of room for it (`providers/ai/geminiReply.ts`). Images go through `generateContent`: Google's OpenAI-style images endpoint answers 404 for this model.

## Stripe plans need no setup (2026-12-19)

The first checkout of a plan creates its Stripe product and price, found again later by the lookup key `commerceforge_<plan>_<currency>_<cents>_<interval>`. A changed price makes a new key and a new Stripe price; subscribers on the old price keep it until moved in Stripe. A `stripePriceId` in `config/plans.json` still wins.

## TikTok: Connect button, automatic countries, Smart+ for website sales (2026-12-19)
- Connect with TikTok replaces the hand-made token: the owner's app ID and secret are saved, TikTok's advertiser approval returns `auth_code` + `state` to `/integrations/tiktok`, and the server swaps it at `/oauth2/access_token/`. The state must match the person who started it, and works once. A paste-the-address fallback covers a redirect page that does not load.
- Country location IDs come from `GET /search/region/` for the ad account; the old hand-typed JSON still wins when present.
- From 1 January 2027 TikTok stops creating non-Search Sales campaigns on `/campaign/create/` and `/adgroup/create/`. Website conversions now use `smart_plus/campaign/create/` (WEBSITE, lifetime cap, CBO off, DISABLE) and `smart_plus/adgroup/create/` (CONVERT on the pixel's SHOPPING event, daily budget, DISABLE), with the Smart+ status and budget endpoints. Traffic, Reach and Video views stay on the classic endpoints.
- Field names come from TikTok's API reference, read 2026-12-19. Nothing has run against a live TikTok account yet.

## Research tools in Discover, after AutoDS (2026-12-19)
- The owner asked for AutoDS's best product-research tools inside step 1. The ideas came from AutoDS's public feature pages (a trending feed, filters by profit and trend, competitors' top sellers, an ads spy). We built our own versions; no AutoDS code, text or data was copied. REA (github.com/morluto/rea) was not installed: its setup rewrites the agent's config.
- Discover now opens on **Trending**. Each product shows a 12-week chart of ads launched per week, plus a tag: New (first ad under 14 days old), Rising (2+ ads in the last 14 days and more than the 14 days before), Cooling (none in 14 days and none still running, or none in 28 days), otherwise Steady. A product with no dated ads gets no chart and no tag, and sorts last. The tags count stores launching ads, not units sold (`server/src/core/trends.ts`).
- Competition comes from distinct stores: 1–2 few, 3–5 some, 6+ many. Quick picks and filters cover trend, stores, platform, run time and still running.
- **Stores** lists the advertisers behind saved ads, with their products, ads, running ads, longest run and launches in the last 14 days (`GET /api/discover/stores`).
- The product drawer has a **quick profit check**, using the same math as step 2 (`/api/economics/preview`). It counts only price, supplier price, shipping and card fees, and says what it leaves out.
- Four fictional sample ads were added, so the demo shows rising products.
