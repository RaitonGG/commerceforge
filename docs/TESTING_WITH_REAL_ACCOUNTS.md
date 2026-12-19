# Testing with real accounts

Every live connection in CommerceForge was built from the provider's official documentation, but none has been run against a real account yet. This guide gets you the credentials for each provider, cheapest and safest first. You paste them in **Integrations → Connect**, press **Test connection**, and report what happens.

Order that costs nothing and risks nothing:

| # | Provider | What you get | Cost | Wait | Spends money? |
|---|---|---|---|---|---|
| 1 | AI text (Anthropic, OpenAI, Gemini or local Ollama) | Better concepts and store copy | Pay per use, cents per project (Ollama free) | None | No |
| 2 | CJdropshipping | Real supplier offers and prices | Free | None | No |
| 3 | Shopify dev store | Real draft products and pages | Free | None | No |
| 4 | Meta Ad Library | Real ads for Discover | Free | ID check, usually a few days | No |
| 5 | TikTok Commercial Content API | Real TikTok ads for Discover | Free | Application, TikTok says about 2 working days | No |
| 6 | AliExpress affiliate API | Supplier offers plus your affiliate links | Free | App approval, reported 1 to 2 working days | No |
| 7 | Meta Marketing API, sandbox ad account | Campaign drafts in Meta, nothing runs | Free | None | No |
| 8 | TikTok Marketing API | Campaigns created switched off; nothing runs without your authorization | Free | App review | No |
| 9 | Stripe test mode | Hosted billing, test cards only | Free | None | No |
| 10 | Meta or TikTok, real ad account | A live campaign | Your ad budget | — | **Yes, only after you authorize the exact maximum in the app** |

"Verified" below means the step was read on the provider's own page in December 2026. Steps marked *(unverified)* come from third-party guides: check them on the provider's page.

---

## 1. AI text

Add the key under **Integrations** (Anthropic, OpenAI, Gemini, OpenAI-compatible or Ollama). Then in **Settings → AI models** choose that provider and turn on *Send project data to the AI provider*.

- **Anthropic:** https://console.anthropic.com → API keys.
- **OpenAI:** https://platform.openai.com/api-keys
- **Google Gemini:** https://aistudio.google.com → Get API key.
- **Ollama (free, local):** install from https://ollama.com, run `ollama pull llama3.1`, choose Ollama and keep the default address `http://localhost:11434`.

Without a key, CommerceForge uses its built-in templates, so this step is optional.

## 2. CJdropshipping: an API key (verified)

1. Create a free account at https://cjdropshipping.com.
2. Open https://www.cjdropshipping.com/my.html#/authorize/API. If the page is missing, install the **API** app first (App Store → Others).
3. **Add API**, give it a name, set Type to **API Key**, and copy the key.
4. In CommerceForge: Integrations → CJdropshipping → paste the key → Test connection.

CJ allows one token request per second. Prices come back in USD.

## 3. Shopify: a free dev store and an app (verified)

Shopify stopped letting people create new "custom apps" in the store admin on 2026-01-01. Use the Dev Dashboard instead:

1. Sign in at https://dev.shopify.com (the Dev Dashboard; create a free account if asked).
2. **Stores → Create store → Dev**. Dev stores are free, password-protected, and accept test payments only.
3. **Apps → Create app**. On the app's version, add the scopes `write_products`, `write_content`, `read_online_store_pages` and `write_online_store_pages`, then release the version and install the app on your dev store.
4. Open the app's **Settings** and copy the **Client ID** and **Client secret**.
5. In CommerceForge: Integrations → Shopify → store domain (`your-store.myshopify.com`), client ID and client secret → Test connection. CommerceForge fetches a 24-hour token and renews it when needed.

This method works only for stores in the same Shopify organization as the app, which a dev store you made is. For a store you run for real customers, the operator sets up OAuth instead (`SHOPIFY_CLIENT_ID` / `SHOPIFY_CLIENT_SECRET` in `.env`). Products are always created as **drafts** and pages as **unpublished**.

## 4. Meta Ad Library: where the Facebook ads come from

Not just an API key: Meta wants to know who is asking.

1. Confirm your identity and location at https://www.facebook.com/ID. Meta's own Ad Library API page (https://www.facebook.com/ads/library/api) lists this as step 1 and says it can take a few days. Skip it and every search fails with error code 10, "Application does not have permission for this action", even with a valid token.
2. Create a Meta for Developers account and an app at https://developers.facebook.com/apps.
3. Once Meta has confirmed your identity, open the **Graph API Explorer** (https://developers.facebook.com/tools/explorer), select your app and press **Generate Access Token**.
4. That token lasts about an hour. For a 60-day token, paste it into the Access Token Debugger (https://developers.facebook.com/tools/debug/accesstoken/) and press **Extend Access Token**.
5. In CommerceForge: Integrations → Meta Ad Library → paste the token → Test connection.

**What you will and will not get (verified from Meta's reference):**
- Ordinary (non-political) ads appear in the API **only if they reached the EU, the UK or Brazil**. US-only product ads are not in the API. Search with countries such as DE, FR, ES, IT, NL or GB.
- No spend and no impressions for ordinary ads. Meta gives an EU reach figure, and CommerceForge shows "Unavailable" for the rest instead of inventing it.
- Each ad has a snapshot link that opens Meta's own preview.

## 5. TikTok Commercial Content API (verified)

1. Create a TikTok for Developers account with a work email: https://developers.tiktok.com
2. Apply at https://developers.tiktok.com/application/commercial-content-api. TikTok says it is open to the public, not only researchers, and that it answers in about 2 working days.
3. When approved, copy the **client key** and **client secret**.
4. In CommerceForge: Integrations → TikTok Commercial Content API → paste both → Test connection.

EU ads only, kept for one year after an ad last ran.

## 6. AliExpress affiliate API

The gateway (`https://api-sg.aliexpress.com/sync`) and the HMAC-SHA256 signing were checked against the Open Platform docs on 2026-12-19.

1. Join the affiliate program at https://portals.aliexpress.com. Your **tracking ID** is in your Portals account.
2. Create a developer account at https://openservice.aliexpress.com and complete your profile (User ID → Profile). AliExpress approves it.
3. In the App Console press **Create**, choose an affiliate app category, fill in the name, submit, then press **Apply Online**.
4. In the app list: **Manage → Basic Information → View** shows the **App Key** and **App Secret**.
5. In CommerceForge: Integrations → AliExpress → App key, App secret, tracking ID → Test connection.

## 7. Meta Marketing API with a sandbox ad account (verified)

1. In your Meta app add the use case **Create and manage ads** (https://developers.facebook.com/docs/development/create-an-app/marketing-api-use-cases) and connect a business portfolio.
2. In the app: **Quickstart → Create an Ad Campaign → Create Sandbox Ad Account**. No payment method, and nothing runs.
3. **Quickstart → Generate Access Token** gives a token valid for two months.
4. In CommerceForge: Integrations → Meta Ads → token, the sandbox ad account ID (`act_…`), a Facebook Page ID → Test connection.

Meta does not allow ads or ad creatives in a sandbox account, so publishing stops at that step there. The campaign and ad set requests, the paused-first order and the error handling still get exercised. A live test needs a real ad account and a verified business.

## 8. TikTok Marketing API

TikTok retired sandbox ad accounts on 1 December 2026 (business-api.tiktok.com/portal/docs, "Sandbox accounts"), so this uses your real ad account. Connecting is safe: the connection test only reads, and CommerceForge creates campaigns switched off and starts nothing until you authorize a maximum spend.

1. Register as a developer and create an app with campaign management permissions at https://business-api.tiktok.com/portal/apps. TikTok reviews it.
2. Open the app's advertiser authorization link, approve, and exchange the auth code for a long-term access token as TikTok's authentication guide shows.
3. Copy your advertiser ID from TikTok Ads Manager (https://ads.tiktok.com).
4. In CommerceForge: Integrations → TikTok Ads → token and advertiser ID → Test connection.

## 9. Stripe test mode (hosted billing only)

1. Create a free account at https://dashboard.stripe.com and keep **Test mode** on.
2. Developers → API keys → copy the `sk_test_…` key into `STRIPE_SECRET_KEY` in `.env`.
3. Install the Stripe CLI (https://docs.stripe.com/stripe-cli), then run `stripe listen --forward-to localhost:8787/api/billing/webhook`. It prints a `whsec_…` secret for `STRIPE_WEBHOOK_SECRET`.
4. Pay with the test card 4242 4242 4242 4242.

Live keys (`sk_live_…`) are refused unless `ALLOW_LIVE_BILLING=true`.

## 10. A real campaign

Only when everything above works. The app asks you to authorize one exact maximum amount, and any later change withdraws that authorization. Start with the smallest budget the platform allows. Meta's minimum depends on your currency.

---

## What to send back

For each provider: the button you pressed, the message CommerceForge showed, and the server log lines around it (`docker compose logs --tail 50`). Tokens never appear in the logs, so the lines are safe to share.
