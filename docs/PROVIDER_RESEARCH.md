# Provider Research (official docs only)

Researched 2026-12-19. Markers: **[V]** verified from the fetched official page, **[U]** unverified (page not fetchable, JS-rendered, or contradictory). Nothing here is from memory.
Note: many docs show future-dated versions (as of today); use the values below, not older conventions.

---

## 1. Meta Ad Library API (`ads_archive`)

| Fact | Value | Src | |
|---|---|---|---|
| Endpoint | `GET https://graph.facebook.com/<VERSION>/ads_archive` (read-only) | developers.facebook.com/docs/graph-api/reference/ads_archive/ | V |
| Latest Graph version | v27.0 (introduced 2026-11-04). Reference page examples use v27.0; Marketing API pages still show v25.0 examples | developers.facebook.com/docs/graph-api/changelog/ | V |
| Auth | OAuth `access_token` query param | ads_archive ref | V |
| Params | `search_terms` (string, <=100 chars, default ""; spaces = AND), `search_type` (`KEYWORD_UNORDERED` default / `KEYWORD_EXACT_PHRASE`), `ad_reached_countries` (array, ISO codes or `ALL`; marked required), `ad_active_status` (`ACTIVE` default / `ALL` / `INACTIVE`), `ad_delivery_date_min` / `ad_delivery_date_max` (`YYYY-mm-dd`), `ad_type` (`ALL` default, `EMPLOYMENT_ADS`, `FINANCIAL_PRODUCTS_AND_SERVICES_ADS`, `HOUSING_ADS`, `POLITICAL_AND_ISSUE_ADS`), `media_type` (`ALL`,`IMAGE`,`MEME`,`VIDEO`,`NONE`), `languages` (ISO 639-1 + `CMN`,`YUE`), `publisher_platforms` (`FACEBOOK`,`INSTAGRAM`,`AUDIENCE_NETWORK`,`MESSENGER`,`WHATSAPP`,`OCULUS`,`THREADS`,`STREAMING_SERVICES`), `search_page_ids` (<=10 page IDs), `unmask_removed_content` (bool) | ads_archive ref | V |
| Political-only params | `bylines`, `delivery_by_region`, `estimated_audience_size_min/max` | ads_archive ref | V |
| Response | `data` (list of ArchivedAd), `paging`; empty `data` = end | ads_archive ref | V |
| Pagination | Graph `paging` cursors; follow until `data` empty | ads_archive ref | V |
| Error codes | 100 invalid param, 190 bad token, 613 rate limit exceeded, 1009 validation, 2500 parse error | ads_archive ref | V |
| Rate limit numbers | not stated (only error 613) | - | U |

**ArchivedAd fields** (developers.facebook.com/docs/graph-api/reference/archived-ad/ - V)
- Unrestricted (incl. commercial): `id`, `ad_creation_time`, `ad_creative_bodies`, `ad_creative_link_captions`, `ad_creative_link_descriptions`, `ad_creative_link_titles`, `ad_delivery_start_time`, `ad_delivery_stop_time`, `ad_snapshot_url`, `languages`, `page_id`, `page_name`, `publisher_platforms`, `total_reach_by_location`
- EU ads only: `eu_total_reach`, `beneficiary_payers`
- UK & EU ads (and political ads in Brazil): `age_country_gender_reach_breakdown`, `target_ages`, `target_gender`, `target_locations`
- POLITICAL_AND_ISSUE_ADS only: `bylines`, `currency`, `delivery_by_region`, `demographic_distribution`, `estimated_audience_size`, `impressions`, `spend`
- Brazil political only: `br_total_reach`

**Restrictions**
- "Ads that reached no EU location return only for social issues, elections, or politics" - i.e. **commercial ads outside EU are NOT returned**; US commercial ads are not available. [V] (ads_archive ref)
- No `spend`/`impressions` for commercial ads; only `eu_total_reach` (EU-delivered) is available as a reach proxy. [V]
- Access/identity: a web search snippet of facebook.com/ads/library/api says ads delivered to UK/EU in the past year are searchable and identity confirmation at facebook.com/ID is mentioned; the page itself returned 403. [U]
- Commercial use / storage terms: not found. [U]
- `ad_snapshot_url` is a URL to Meta's rendered snapshot (requires access token to open per commonly-seen behavior) - not verified. [U]

---

## 2. TikTok Commercial Content API (Ad Library)

| Fact | Value | Src | |
|---|---|---|---|
| Token endpoint | `POST https://open.tiktokapis.com/v2/oauth/token/`, `Content-Type: application/x-www-form-urlencoded`, body `client_key`, `client_secret`, `grant_type=client_credentials`; resp `access_token`, `expires_in` (7200s), `token_type`=`Bearer`; no refresh token | developers.tiktok.com/doc/client-access-token-management | V |
| Query endpoint | `POST https://open.tiktokapis.com/v2/research/adlib/ad/query/`; header `Authorization: Bearer <token>`, `Content-Type: application/json`; scope `research.adlib.basic` | developers.tiktok.com/doc/commercial-content-api-query-ads | V |
| Query param `fields` (required) | comma list from: `ad.id`, `ad.first_shown_date`, `ad.last_shown_date`, `ad.status`, `ad.status_statement`, `ad.videos`, `ad.image_urls`, `ad.reach`, `advertiser.business_id`, `advertiser.business_name`, `advertiser.paid_for_by` (first three required) | same | V |
| Body | `filters` (required), `search_term` (<=50 chars), `search_type` (`exact_phrase` default / `fuzzy_phrase`), `max_count` (default 10, **max 10**), `search_id` (resume cached search; drop when term/filters change) | same | V |
| `filters` | `ad_published_date_range` {`min`,`max`; `YYYYMMDD`; min within 1 year} (required), `country_code_list`, `ad_type` (`VIDEO`,`IMAGES`,`TEXT`), `ad_status` (`ACTIVE`,`INACTIVE`), `ad_reach` (`0-10K`,`10K-100K`,`100K+`,`all`), `ages` (`13,17`...`55,100`,`all`), `gender` (`FEMALE`,`MALE`,`ALL`) | same | V |
| Response | `data.ads[]` {`ad`: `id`, `first_shown_date`, `last_shown_date`, `status`, `videos[{url}]`, `image_urls[]`, `reach.unique_users_seen`; `advertiser`: `business_id`, `business_name`, `paid_by`}, `data.has_more`, `data.search_id`; error {`code`,`message`,`log_id`,`http_status_code`} | same | V |
| Pagination | `has_more` + resend with returned `search_id` | same | V |
| Rate limits | not specified | same | V (absent) |
| Doc inconsistencies | example misspells `buisness_id`; `has_more` shown as string "true" in sample; date type shown as number in one sample - parse defensively | same | V |
| Access | Public + researchers via application (TikTok for Developers account, official email, online form; response in ~2 working days; client key issued). Requester may be in any country. **Data covers EU countries only** ("in this phase we are ONLY including data from EU countries"). Not the same as stricter Research API (academic eligibility). | developers.tiktok.com/products/commercial-content-api | V |
| Usage/storage terms | not stated on the product page; links to Developer ToS | same | U |

---

## 3. AliExpress Open Platform (Affiliate API)

Official doc pages (`openservice.aliexpress.com/doc/api.htm`, `/doc/doc.htm?docId=118729`) are JS-rendered ("loading...") and returned no content; `portals.aliexpress.com/help/help_center_API.html` redirects to login. **Everything below is unverified from official sources.**

| Fact | Value | Src | |
|---|---|---|---|
| Method names `aliexpress.affiliate.product.query`, `aliexpress.affiliate.productdetail.get`, `aliexpress.affiliate.link.generate`, `aliexpress.affiliate.hotproduct.query` | Names appear in third-party SDK/aggregator listings only | (search results, non-official) | U |
| Gateway, `sign_method`, signature computation, system params, response fields (`product_id`, `product_title`, `target_sale_price`, `product_detail_url`, `promotion_link`, `evaluate_rate`, `lastest_volume`) | Not verifiable from official pages | - | U |
| Official statements seen | API reference lists `IncompleteSignature` error ("compare test data in the signature documentation"); Getting Started says gateway follows OAuth 2.0 and an access token is required for later calls; legacy affiliate help page describes old gateway `gw.api.alibaba.com` (API v2) | openservice.aliexpress.com/doc/api.htm (via search snippet) | partial |

**Action**: implement AliExpress adapter behind a feature flag with a fixture-driven contract; the owner must verify gateway/sign details in a logged-in browser (open platform console) before enabling. Do not hardcode the above assumptions as "verified".

---

## 4. CJdropshipping API 2.0

Docs: developers.cjdropshipping.com/en/api/api2/api/*.html. Base URL **`https://developers.cjdropshipping.com/api2.0/v1`**.

| Fact | Value | Src | |
|---|---|---|---|
| Auth | `POST /authentication/getAccessToken` body `{"apiKey": "..."}` (**apiKey only, no email**; <=200 chars). Resp `data`: `openId`, `accessToken`, `accessTokenExpiryDate`, `refreshToken`, `refreshTokenExpiryDate`, `createDate` | .../api/auth.html | V |
| Refresh / logout | `POST /authentication/refreshAccessToken` `{"refreshToken"}`; `POST /authentication/logout` (token in header) | same | V |
| Token header | `CJ-Access-Token: <accessToken>` (do not truncate) | same | V |
| Token lifetime | access 180 days, refresh 180 days; repeat get-token calls within 24h return the same cached tokens | same | V |
| Envelope | `{code, result, message, data, requestId, success}` | same | V |
| Rate limit | **1 call per second (QPS=1)** | same | V |
| Product search | `GET /product/listV2` params `keyWord`, `page` (default 1, max 1000), `size` (default 10, max 100), `categoryId`, `lv2categoryList`, `lv3categoryList`, `countryCode`, `startSellPrice`, `endSellPrice`, `addMarkStatus`, `productType`, `productFlag`, `startWarehouseInventory`, `endWarehouseInventory`, `verifiedWarehouse`, `timeStart`, `timeEnd`, `zonePlatform`, `isWarehouse`, `sort` (`desc`/`asc`), `orderBy` (0-4), `features` (`enable_description`,`enable_category`,`enable_combine`,`enable_video`), `supplierId`, ... | .../api/product.html | V |
| listV2 response | `data`: `pageSize`, `pageNumber`, `totalRecords` (**max 6000**), `totalPages`, `content[]` -> `productList[]` (`id`, `nameEn`, `sku`, `spu`, `bigImage`, `sellPrice`, `nowPrice`, `discountPrice`, `listedNum`, `categoryId`, `warehouseInventoryNum`, `supplierName`, `createAt`, `isVideo`, `videoList`, `deliveryCycle`, ...) plus `relatedCategoryList` | same | V |
| Deprecated list | `GET /product/list` (`pageNum`, `pageSize` max 200; resp `list[]` with `pid`, `productNameEn`, `sellPrice`...) - docs say use listV2 | same | V |
| Product detail | `GET /product/query` with one of `pid`, `productSku`, `variantSku`; optional `features`, `countryCode`. Resp: `pid`, `productNameEn`, `bigImage`, `productImageSet`, `productWeight`, `sellPrice`, `suggestSellPrice`, `description`, `productVideo`, `variants[]` (`vid`, `variantSku`, `variantSellPrice`, `variantSugSellPrice`, `variantWeight`, dims, `inventories[]`) | same | V |
| Freight (simple) | `POST /logistic/freightCalculate` body `startCountryCode`, `endCountryCode` (req), `products[]` {`quantity`,`vid`} (req), `zip`, `storageIdList`, `shippingMode`, `platforms`...; resp `logisticName`, `logisticPrice` (USD), `logisticPriceCn`, `logisticAging`, `taxesFee`, `clearanceOperationFee`, `totalPostageFee` | .../api/logistic.html | V |
| Freight (accurate) | `POST /logistic/freightCalculateTip` body `reqDTOS[]` with `srcAreaCode`, `destAreaCode`, `skuList`, `wrapWeight`, `volume`, `weight`, `productProp`, `freightTrialSkuList` required; missing -> error `1600300` | same | V |
| Storage/commercial-use terms | not found | - | U |

---

## 5. Shopify

| Fact | Value | Src | |
|---|---|---|---|
| Authorize URL | `https://{shop}/admin/oauth/authorize?client_id&scope(comma-sep)&redirect_uri&state[&grant_options[]=per-user]` | shopify.dev/docs/apps/build/authentication-authorization/access-tokens/authorization-code-grant | V |
| Callback params | `code`, `hmac`, `shop`, `state`, `timestamp` | same | V |
| Callback HMAC | remove `hmac`, sort remaining params alphabetically, HMAC-SHA256 with client secret, constant-time compare. Page does not give message format; Shopify OAuth guide says `name=value` pairs, hexdigest (older page ~4y old) | same + shopify.dev/docs/apps/auth/oauth/getting-started (via search snippet) | V (algorithm) / U (exact `k=v&` joining & hex) |
| `shop` validation | regex `^[a-zA-Z0-9][a-zA-Z0-9\-]*\.myshopify\.com$` | same | V |
| Token exchange | `POST https://{shop}.myshopify.com/admin/oauth/access_token`, form-urlencoded; resp `access_token`, `scope`, plus **`expires_in`, `refresh_token`, `refresh_token_expires_in` (90 days)** when `expiring=1` (for new apps); refresh with `grant_type=refresh_token`. Exact initial body (client_id, client_secret, code) not shown on page | same | V / partial |
| Stable API version | **2026-10** latest stable (supported: 2026-01, 04, 07, 10); quarterly; 2027-01 RC not for prod | shopify.dev/docs/api/usage/versioning | V |
| GraphQL endpoint | `https://{shop}.myshopify.com/admin/api/2026-10/graphql.json`, header `X-Shopify-Access-Token` | shopify.dev/docs/api/admin-graphql/latest/mutations/productSet | V |
| `productSet` | exists; `input: ProductSetInput!` (title, productOptions, variants, files, tags, vendor), optional `identifier`, `synchronous` (default true); scope `write_products` | .../mutations/productSet | V |
| `productCreate` | exists; arg `product: ProductCreateInput` (legacy `input: ProductInput` **deprecated**), `media: [CreateMediaInput!]`; creates product with only initial variant; use `productVariantsBulkCreate` for more | .../mutations/productCreate | V |
| `themeCreate` | exists; args `source` (public ZIP URL or staged upload), `name`, `role` (`UNPUBLISHED` default / `DEVELOPMENT` only); needs `write_themes` **and an exemption from Shopify** | .../mutations/themeCreate | V |
| Create store via API | No merchant-store creation API found. Dev stores: Shopify CLI (v4.8+) `store create dev`, gated by Dev Dashboard org permission; Partner/Admin API store creation reported unavailable by forum staff (non-official-docs, ~6 months old) | shopify.dev/changelog/posts/create-and-delete-dev-stores-in-shopify-cli; community.shopify.dev threads | partial |

---

## 6. Meta Marketing API

Base `https://graph.facebook.com/<VERSION>`; docs examples use v25.0 (changelog says v27.0 latest).

| Fact | Value | Src | |
|---|---|---|---|
| Campaign create | `POST /act_{ad_account_id}/campaigns`; **only `special_ad_categories` is required** (`[]` ok, or `NONE`). `name`, `objective` (`OUTCOME_TRAFFIC`,`OUTCOME_AWARENESS`,`OUTCOME_ENGAGEMENT`,`OUTCOME_LEADS`,`OUTCOME_SALES`,`OUTCOME_APP_PROMOTION` + legacy), `status` (**only `ACTIVE` or `PAUSED` at creation**), `special_ad_category_country`, `spend_cap` (int64 minor units; min ~100 USD equiv; `922337203685478` removes cap), `daily_budget` (campaign-level, shared; set at campaign OR ad set, not both), `bid_strategy` (`LOWEST_COST_WITHOUT_CAP`,`LOWEST_COST_WITH_BID_CAP`,`COST_CAP`,`LOWEST_COST_WITH_MIN_ROAS`), `buying_type` (default `AUCTION`) | developers.facebook.com/docs/marketing-api/reference/ad-account/campaigns/ | V |
| special_ad_categories enum | `NONE`, `EMPLOYMENT`, `HOUSING`, `CREDIT`, `ISSUES_ELECTIONS_POLITICS`, `ONLINE_GAMBLING_AND_GAMING`, `FINANCIAL_PRODUCTS_SERVICES` | same | V |
| Ad set create | `POST /act_{id}/adsets`; `name` (req, <=400), `campaign_id` (or `campaign_spec`), `daily_budget` (int64; >24h sets only) / `lifetime_budget` (needs `end_time`) - must set one >0, `billing_event` (`IMPRESSIONS`,`LINK_CLICKS`,... `CLICKS` deprecated), `optimization_goal` (e.g. `LINK_CLICKS`,`OFFSITE_CONVERSIONS`,`REACH`), `targeting` (**`countries` required inside**), `start_time`, `end_time` (`0` = ongoing for daily budget), `bid_amount` (cents for USD; required for `LOWEST_COST_WITH_BID_CAP`/`COST_CAP`), `bid_strategy`, `status` (ACTIVE/PAUSED), `promoted_object` (objective-dependent), `destination_type` | .../ad-account/adsets/ | V |
| Budget units | docs say "account currency"; `bid_amount` explicit cents. Whether `lifetime_budget` is minor units is not stated on page; treat all budgets as minor units (consistent with `spend_cap` "subunits") | same | partial |
| Ad create | `POST /act_{id}/ads`; required `name`, `creative`; `adset_id` required unless `adset_spec`; `status` ACTIVE/PAUSED; `tracking_specs` optional | .../ad-account/ads/ | V |
| Insights | `GET /<id>/insights` (also `/act_{id}/insights`); `level` (`ad`,`adset`,`campaign`,`account`), `date_preset` (default `last_30d`), `time_range` {since,until}, `fields`, `breakdowns`, `time_increment` (`all_days`,`monthly`,1-90), `action_attribution_windows`; fields `spend`,`impressions` (default), `clicks`,`ctr`,`cpc`,`actions`,`action_values`,`purchase_roas`,`cost_per_action_type`; async: `POST /act_{id}/insights` -> `report_run_id`; Graph paging | .../ad-account/insights/ | V |
| Attribution default | docs conflict (`7d_click,1d_view` vs `7d_view,1d_click`); always pass explicitly | same | V |
| Access approval / app review, rate-limit numbers | not fetched | - | U |

---

## 7. TikTok Business API (Marketing API)

Official portal (`business-api.tiktok.com/portal/docs`) is JS-rendered; nothing extractable. Facts below come from **TikTok's official SDK repo** `github.com/tiktok/tiktok-business-api-sdk` (official-org source, not the docs portal).

| Fact | Value | Src | |
|---|---|---|---|
| Base | `https://business-api.tiktok.com` + `/open_api/v1.3/...` | SDK `python_sdk/docs/CampaignCreationApi.md` | V (SDK) |
| Campaign create | `POST /open_api/v1.3/campaign/create/`; body fields: `advertiser_id` (req), `campaign_name` (req), `objective_type` (req), `budget_mode`, `budget`, `operation_status` (default `ENABLE`; value `DISABLE` for paused is per third-party samples), `special_industries`, `campaign_type`, `app_promotion_type`, `sales_destination`... | SDK `CampaignCreateBody.md` | V (field names) / U (enum values) |
| Status update | `POST /open_api/v1.3/campaign/status/update/`; also `campaign/get/` (GET: `advertiser_id`, `filtering`, `page`, `page_size`, `fields`) | SDK | V |
| Ad group create | `POST /open_api/v1.3/adgroup/create/` (path inferred, not fetched); required body: `advertiser_id`, `campaign_id`, `adgroup_name`, `budget`, `budget_mode`, `schedule_type`, `schedule_start_time`, `optimization_goal`, `billing_event`, `pacing`; optional `schedule_end_time`, `placements`, `location_ids` | SDK `AdgroupCreateBody.md` | V (fields) / U (path) |
| Ad create | `POST /open_api/v1.3/ad/create/` | SDK page 404 | U |
| Reporting | `GET /open_api/v1.3/report/integrated/get/`; params `report_type` (req), `advertiser_id`, `advertiser_ids`, `data_level`, `dimensions`, `metrics`, `start_date`, `end_date`, `query_lifetime`, `order_field`, `order_type`, `filtering`, `page`, `page_size`, `service_type`, `bc_id` | SDK `ReportingApi.md` | V (SDK) |
| Auth header | SDK models token as `access_token` argument; actual wire form (`Access-Token` header) not confirmed in fetched text | SDK | U |
| Budget minimums | not found | - | U |

---

## 8. Stripe

| Fact | Value | Src | |
|---|---|---|---|
| Checkout Session | `POST https://api.stripe.com/v1/checkout/sessions` (form-encoded, secret key as basic-auth user). `mode` required: `payment`/`setup`/`subscription`; `line_items[0][price]`, `line_items[0][quantity]`; `success_url` (not allowed with `ui_mode` `embedded_page`/`elements`), `cancel_url`, `customer`, `customer_email`, `client_reference_id` (<=200), `metadata`, `subscription_data`, `allow_promotion_codes`, `ui_mode` (default `hosted_page`). Response `id`, `url`, `subscription`, `customer` | docs.stripe.com/api/checkout/sessions/create | V |
| Subscription limits | max 20 recurring + 20 one-time line items | same | V |
| API version in docs | `Stripe-Version: 2026-12-16.endive` | same | V |
| Portal session | `POST https://api.stripe.com/v1/billing_portal/sessions` params `customer`, `return_url`, `configuration`, `locale`, `flow_data`; resp `url` | docs.stripe.com/api/customer_portal/sessions/create | V |
| Webhook header | `Stripe-Signature: t=<ts>,v1=<sig>[,v1=<sig2>][,v0=<legacy>]` (multiple `v1` possible) | docs.stripe.com/webhooks | V |
| Signing | `signed_payload = "${t}.${raw_request_body}"`; HMAC-SHA256 keyed with endpoint secret (`whsec_...`); constant-time compare against any `v1`; payload must be unmodified raw body | same | V |
| Tolerance | libraries default **5 minutes**; never use 0 (disables check) | same | V |
| Retries | live mode: up to 3 days exponential backoff; sandbox: 3 times in a few hours | docs.stripe.com/billing/subscriptions/webhooks | V |
| Key events | `customer.subscription.created/updated/deleted/paused/resumed/trial_will_end`, `invoice.paid`, `invoice.payment_failed`, `invoice.payment_action_required`, `invoice.finalization_failed`, `charge.refunded`, `charge.dispute.created`, `customer.updated`; also `checkout.session.completed` (not in the billing table fetched - U) | same | V |
| Access guidance | on `invoice.paid`, fetch subscription and confirm `active` before extending access; revoke on `canceled`/`unpaid`; `incomplete` expires after 23h | same | V |
| Invoice->subscription link | API >= 2025-03-31.basil: `invoice.parent.type=="subscription_details"`, id at `parent.subscription_details.subscription`; older: `invoice.subscription` | same | V |

---

## 9. AI APIs

### Anthropic (platform.claude.com/docs/en/api/overview, /api/versioning, /models/overview - V)
- `POST https://api.anthropic.com/v1/messages`; also `GET /v1/models`, `POST /v1/messages/count_tokens`, `/v1/messages/batches`.
- Headers: `anthropic-version` required; **current value `2026-10-21`** (prior `2023-06-01`). Auth: `Authorization: Bearer <key or token>`; **`x-api-key` is documented as a "legacy fallback"** (still valid for Developer API keys). `content-type: application/json`. `anthropic-workspace-id` only for org-scoped keys.
- **Breaking in `2026-10-21`: `temperature`, `top_p`, `top_k` are removed -> 400 on every model** if sent. Pin `anthropic-version: 2023-06-01` if you must send them (migration doc: platform.claude.com/docs/en/api/migration-2026-10-21).
- Current model IDs: `claude-fable-5-2`, `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5` (1M ctx, 128K max output; dateless IDs are pinned snapshots). Thinking is adaptive (Sonnet 5.5 rejects `thinking:{type:"disabled"}`).
- Models list pagination: `after_id`/`before_id`, `has_more`.

### OpenAI (developers.openai.com/api/reference/resources/chat - V)
- `POST https://api.openai.com/v1/chat/completions`, `Authorization: Bearer $OPENAI_API_KEY`.
- `response_format: {"type":"json_schema","json_schema":{"name":(req, <=64 chars [A-Za-z0-9_-]),"description","schema","strict":bool(default false)}}`; `{"type":"json_object"}` older, `json_schema` preferred.
- `max_completion_tokens` replaces deprecated `max_tokens` (incompatible with o-series).
- Model names listed include `gpt-5.5`, `gpt-5.4`, `gpt-5.4-mini`, GPT-5.6 family (`gpt-5.6-sol|terra|luna`), GPT-6 family (`gpt-6.3-astra`, `gpt-6-sol`, ...). Let users type a model string; do not hardcode.

### Google Gemini (aistudio.google.com/api-reference/generate-content, /docs/get-started, /docs/structured-output - V; ai.google.dev now 301-redirects to aistudio.google.com)
- `POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent` (path from API ref; base host from the Interactions examples). Header `x-goog-api-key: $GEMINI_API_KEY`.
- generateContent body: `contents[{role:'user'|'model', parts}]`, `systemInstruction` (Content, text only), `generationConfig` {`temperature`,`topP`,`topK`,`maxOutputTokens`,`stopSequences`,`candidateCount`,`seed`,`responseMimeType` (`application/json`), `responseJsonSchema` (prefer over `responseSchema`)}. Some sampling fields ignored on Gemini 3.6 Flash+. Response: `candidates[].content`, `finishReason`, `usageMetadata` {`promptTokenCount`,`candidatesTokenCount`,`thoughtsTokenCount`,`totalTokenCount`}, `promptFeedback`.
- **Docs have shifted to a new Interactions API**: `POST /v1beta/interactions` with `Api-Revision: 2026-05-20`, body `model`, `input`, `response_format{type,mime_type,schema}`; example model id `gemini-helium`. generateContent still documented in API reference. Use generateContent; structured-output subset limits (minLength etc. stripped, `anyOf/oneOf` quirks).
- Concrete current model ids for generateContent: not confirmed (only `gemini-helium`, `gemini-4-live-translate`, "Gemini 3.6 Flash"). **U**

### Ollama (raw.githubusercontent.com/ollama/ollama/main/docs/api.md and docs/api/openai-compatibility.mdx - V)
- `POST http://localhost:11434/api/chat`: `model`, `messages[{role: system|user|assistant|tool, content, images, tool_calls}]`, `tools`, `think` (bool or `low|medium|high|max`), `format` (`json` or JSON Schema), `options`, `stream` (false for single response), `keep_alive` (default `5m`). Response: `message{role,content,tool_calls}`, `done`, `done_reason`, `total_duration`, `load_duration`, `prompt_eval_count`, `eval_count` (ns durations). `GET /api/tags` -> `models[]`.
- OpenAI-compat: base `http://localhost:11434/v1/` (api key any placeholder); cloud `https://ollama.com/v1` (`OLLAMA_API_KEY`). Endpoints `/v1/chat/completions`, `/v1/responses`, `/v1/models`, `/v1/embeddings`... Supports JSON mode, `response_format`, tools, base64 images. No `tool_choice`, `logit_bias`, `n`; no image URLs; context size not settable via OpenAI API (need Modelfile `num_ctx`).

---

## Gotchas that change implementation

1. **Meta Ad Library has no commercial data outside EU/UK.** No `spend`/`impressions` for commercial ads; only `eu_total_reach`. A US/global "winning ads by spend" feature cannot be built on it. Use `ad_reached_countries` of EU codes and `eu_total_reach` + `ad_delivery_start_time` age as a proxy.
2. **TikTok Commercial Content API is EU-only and hard-capped at 10 results/page**; `search_term` <=50 chars; `search_id` for paging; 2-hour token with no refresh (re-request). Requires per-user approval (client key), so self-hosters must apply themselves.
3. **AliExpress affiliate gateway/signing is NOT verified** (JS-only docs). Keep the adapter behind a flag and require owner verification.
4. **CJ auth is `apiKey` only** (no email), header `CJ-Access-Token`, **1 req/sec**, token cached 24h server-side, listV2 caps at 6000 records / 100 per page. Use `/product/listV2` (old `/product/list` deprecated).
5. **Shopify**: cannot create merchant stores via API (dev stores via CLI only). `themeCreate` needs a Shopify exemption, so theme upload cannot be assumed; plan fallback of products/pages/collections via `productSet` + manual theme. Use `productSet` (not deprecated `ProductInput` form of `productCreate`). New apps get **expiring offline tokens with refresh tokens (90d)**; implement refresh. Use API `2026-10`.
6. **Shopify OAuth HMAC**: hex digest of sorted `k=v` pairs joined by `&` (algorithm verified; exact joining from older docs) - add test against Shopify's sample.
7. **Meta Marketing**: `special_ad_categories` is mandatory even if `[]`; only `ACTIVE|PAUSED` at creation -> create everything `PAUSED` and require explicit activation; `targeting.countries` is required; budgets in minor units; campaign OR ad-set budget, not both; bid cap strategies require `bid_amount`; always pass `action_attribution_windows` explicitly. Docs examples are one version behind (v25 vs v27) - make version configurable.
8. **TikTok Business API details are only SDK-verified**: `operation_status` enum, `Access-Token` header, `ad/create` path and budget minimums are unverified; build with a verification checklist.
9. **Anthropic `anthropic-version: 2026-10-21` removes `temperature`/`top_p`/`top_k`** (400 on any model) and Bearer is now the primary auth (x-api-key legacy). Make the adapter strip sampling params, and default version to the latest but allow override. Model IDs are dateless (`claude-sonnet-5-5`).
10. **Stripe**: verify with the **raw** body; accept any matching `v1`; 5-min tolerance; drive entitlements from `invoice.paid` + subscription `status`, and handle `customer.subscription.updated/deleted` and `invoice.payment_failed`; resolve invoice->subscription via `parent.subscription_details.subscription` on current API versions.
11. **Gemini docs are migrating to Interactions API** (`Api-Revision` header); keep to `generateContent` + `x-goog-api-key` and make model id user-configurable. OpenAI `max_tokens` -> `max_completion_tokens`; Ollama has two surfaces (native `/api/chat` with `format` schema, and `/v1`).
12. **Commercial-use / data-storage rights** (Meta Ad Library, TikTok Commercial Content, CJ, AliExpress) were not found in the fetched pages - treat as unverified; store only IDs/metrics and link to originals until terms are checked.
