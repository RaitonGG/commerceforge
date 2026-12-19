/**
 * The MCP tool catalog. Every /api route of the app is an MCP tool unless it is listed in
 * NOT_TOOLS (system plumbing a person or provider uses, never an action) or is human-only in
 * http/agentPolicy.ts. test/mcp.test.ts fails when a route is in neither list, so a new feature
 * cannot ship without being reachable by agents.
 */

/** Routes that are not actions: sign-in plumbing, provider callbacks, public files, tracking. */
export const NOT_TOOLS: { route: string; reason: string }[] = [
  { route: 'POST /api/auth/signin', reason: 'Browser sign-in; agents use a token.' },
  { route: 'POST /api/auth/signup', reason: 'Account creation is done by a person.' },
  { route: 'GET /api/health', reason: 'Uptime probe.' },
  { route: 'POST /api/billing/webhook', reason: 'Called by Stripe, signed.' },
  { route: 'GET /api/integrations/shopify/oauth/callback', reason: 'Called by Shopify during OAuth in the browser.' },
  { route: 'GET /api/public/media/:id/:sig', reason: 'Signed public file links that ad platforms download.' },
  { route: 'GET /api/sample-media/:slug/:variant', reason: 'Sample illustrations used by the web app.' },
  { route: 'POST /api/affiliate/click', reason: 'Referral click counter for the web app.' },
  { route: 'GET /api/referrals', reason: 'Referral links shown in the web app; also in get_settings.' },
];

/** One line per tool: what it does and what to send. Keys are "METHOD /path" as registered. */
export const DESCRIPTIONS: Record<string, string> = {
  // account and workspace
  'GET /api/auth/me': 'Who the token acts as: user, role, workspace, plan and preferences.',
  'GET /api/dashboard': 'Dashboard summary: projects needing attention, plan usage, connections, recent activity.',
  'GET /api/activity': 'Recent activity in the workspace.',
  'GET /api/settings': 'Workspace settings: name, AI provider and data consent, sample mode, referral settings.',
  'PUT /api/settings/org': 'Change workspace name and defaults. Body: {"name": "My shop", "defaults": {"market": "US", "currency": "USD"}}.',
  'PUT /api/settings/ai': 'Choose the AI provider and model, and whether project data may be sent to it. Body: {"defaultProvider": "anthropic"|null, "defaultModel": null, "sendProjectData": true, "features": {}}. Owners and admins.',
  'PUT /api/settings/prefs': 'Change personal preferences. Body: {"theme": "system"|"light"|"dark", "density": "comfortable"|"compact"}.',
  'GET /api/settings/export': 'Export all workspace data as JSON (no secrets).',
  'GET /api/members': 'List workspace members and roles.',
  'POST /api/members': 'Add a member. Body: {"email": "…", "name": "…", "role": "member"|"admin", "tempPassword": "at least 10 characters, shared with them privately"}. Owners and admins only.',
  'DELETE /api/members/:userId': 'Remove a member from the workspace.',
  'GET /api/admin/instance': 'Instance settings (instance administrator only).',
  'GET /api/admin/affiliates': 'Referral program settings of this instance (instance administrator only).',
  'PUT /api/admin/affiliates': 'Change referral program settings (instance administrator only). Body as returned by the GET.',
  // billing
  'GET /api/billing': 'Plan, limits, usage this month and subscription state.',
  'POST /api/billing/checkout': 'Start a Stripe Checkout for a plan (hosted mode). Body: {"planId": "growth"}. Returns a URL a person opens to pay.',
  'POST /api/billing/portal': 'Get a Stripe billing portal link (hosted mode). A person opens it.',
  'GET /api/credits': 'AI credit balance for the built-in CommerceForge AI: monthly credits, bought credits, refill date and recent activity.',
  'POST /api/credits/topup': 'Get a Stripe Checkout link to buy AI credits in euros. Body: {"amountCents": 1000}. A person opens it and pays.',
  'POST /api/credits/alert/dismiss': 'Close the out-of-credits prompt until credits run out again.',
  'POST /api/assets/generate-image': 'Generate a product image with CommerceForge AI and save it to the asset library. Body: {"prompt": "…", "projectId": "optional"}. Uses AI credits on hosted servers.',
  'POST /api/billing/active-projects': 'Choose which projects stay active within the plan limit; the rest are archived. Body: {"keep": ["projectId", …]}.',
  // providers and integrations
  'GET /api/providers': 'Every provider with status, capabilities, limits, costs, credential fields and where to get keys.',
  'GET /api/integrations': 'Connection status of every provider in this workspace (secrets are never returned).',
  'PUT /api/integrations/:provider': 'Save credentials for a provider. Body: the credential fields listed by get_providers, for example {"apiKey": "…"}.',
  'POST /api/integrations/:provider/test': 'Run the live connection test for a provider and record the result.',
  'DELETE /api/integrations/:provider': 'Disconnect a provider and delete its stored credentials.',
  'GET /api/integrations/tiktok_ads/oauth/info': 'The redirect URL to add to your TikTok developer app before connecting TikTok Ads.',
  'POST /api/integrations/tiktok_ads/oauth/start': 'Start Connect with TikTok after the App ID and Secret are saved. Returns a URL a person opens to approve their ad account; TikTok then returns them to Integrations, which finishes the connection. Connecting never starts any ad spend.',
  'POST /api/integrations/tiktok_ads/oauth/exchange': 'Finish Connect with TikTok. Body: {"address": "the full address TikTok returned to, with auth_code and state"}. Must be the same person who started it; each approval works once.',
  'POST /api/integrations/openrouter/oauth/start': 'Start OpenRouter sign-in. Returns a URL a person opens to approve; OpenRouter then returns them to Settings → AI models, which finishes the connection.',
  'POST /api/integrations/openrouter/oauth/exchange': 'Finish OpenRouter sign-in with the code and state from the callback URL. Body: {"code": "…", "state": "…"}. Must be the same person who started it.',
  'POST /api/integrations/shopify/oauth/start': 'Start Shopify OAuth. Body: {"shop": "your-store.myshopify.com"}. Returns a URL a person opens to approve.',
  'POST /api/integrations/shopify/token': 'Connect Shopify with a store domain and an Admin API access token. Body: {"shop": "your-store.myshopify.com", "accessToken": "…"}. For a Dev Dashboard app use put_integrations_by_provider with shop, clientId and clientSecret.',
  // onboarding
  'POST /api/onboarding/sample': 'Create the labelled sample project with fictional data. It can never publish or spend.',
  'DELETE /api/onboarding/sample': 'Delete the sample project.',
  // projects
  'GET /api/projects': 'List projects with stage status. Query: {"status": "active"|"archived"|"all", "q": "search text"}.',
  'POST /api/projects': 'Create a project for one product. Body: {"name": "…", "market": "US", "currency": "USD"}.',
  'GET /api/projects/:id': 'One project: product, stages and their status, what is stale and what to do next.',
  'PATCH /api/projects/:id': 'Rename a project or change its market and currency. Body: {"name": "…"}.',
  'DELETE /api/projects/:id': 'Delete a project for good. Body: {"confirm": "<the exact project name>"}. Refused while a campaign is live, publishing or paused.',
  'POST /api/projects/:id/archive': 'Archive a project (frees an active-product slot).',
  'POST /api/projects/:id/unarchive': 'Bring an archived project back.',
  'POST /api/projects/:id/duplicate': 'Copy a project with its product and drafts.',
  'GET /api/projects/:id/activity': 'Activity history of one project.',
  'GET /api/projects/:id/export': 'Export one project as JSON.',
  'PUT /api/projects/:id/product': 'Set or edit the product by hand. Body: {"name": "…", "category": "…", "keywords": ["…"]}.',
  // discover
  'GET /api/discover/providers': 'Ad research sources available for search and whether each is connected.',
  'POST /api/discover/search': 'Search an ad library. Body: {"provider": "meta_ad_library"|"tiktok_ad_library"|"sample", "q": "neck fan", "countries": ["DE"], "languages": ["de"], "activeStatus": "active"|"inactive"|"all", "dateFrom": "2026-11-01", "mediaType": "video"}. Meta returns ordinary product ads only for EU and UK countries. Results are grouped into products.',
  'GET /api/discover/ads': 'List saved and found ads. Query: {"q", "platform", "advertiser", "domain", "language", "from", "to", "includeSample"}.',
  'GET /api/discover/ads/:id': 'One ad with every metric and where it came from.',
  'POST /api/discover/ads/:id/favorite': 'Star or unstar an ad. Body: {"on": true}.',
  'GET /api/discover/groups': 'Product groups (ads selling the same product) with opportunity score, evidence and launch trend (weekly ad starts, momentum, competition).',
  'GET /api/discover/stores': 'Stores (advertisers) behind the saved ads, with the products they advertise, ad counts, longest run and recent launches.',
  'PATCH /api/discover/groups/:id': 'Rename a product group. Body: {"name": "…"}.',
  'POST /api/discover/groups/merge': 'Merge 2 to 10 product groups. Body: {"groupIds": ["…", "…"], "name": "optional"}.',
  'POST /api/discover/groups/:id/split': 'Move ads out of a group into a new one. Body: {"adIds": ["…"], "name": "optional"}.',
  'POST /api/discover/groups/:id/remove': 'Remove ads from a group. Body: {"adIds": ["…"]}.',
  'POST /api/discover/overrides/reset': 'Undo every manual grouping change.',
  'PUT /api/discover/weights': 'Change the opportunity score weights. Body: the weights object as returned in get_discover_groups.',
  'GET /api/discover/saved': 'Saved searches.',
  'POST /api/discover/saved': 'Save a search. Body: {"name": "…", "query": {same fields as post_discover_search}}.',
  'DELETE /api/discover/saved/:id': 'Delete a saved search.',
  'GET /api/discover/collections': 'Ad collections.',
  'POST /api/discover/collections': 'Create a collection. Body: {"name": "…"}.',
  'POST /api/discover/collections/:id/items': 'Add or remove ads in a collection. Body: {"adIds": ["…"], "on": true}.',
  'DELETE /api/discover/collections/:id': 'Delete a collection.',
  'POST /api/projects/:id/select-group': 'Use a product group for this project: its product and ads become the evidence and references. Body: {"groupId": "…", "referenceAdIds": ["optional"]}.',
  'GET /api/projects/:id/references': 'Reference ads of the project (their structure guides concepts; their media is never reused).',
  'PUT /api/projects/:id/references': 'Choose which of the project ads are references. Body: {"adIds": ["…"]}.',
  // source
  'GET /api/source/providers': 'Supplier sources available and whether each is connected.',
  'GET /api/projects/:id/source': 'Supplier offers, the current selection and the unit economics with every input labelled.',
  'POST /api/projects/:id/source/search': 'Search suppliers for the product. Body: {"provider": "aliexpress"|"sample", "query": "optional, defaults to the product name", "shipTo": "US"}.',
  'PUT /api/projects/:id/source/selection': 'Choose the supplier offer. Body: {"primaryOfferId": "…"|null, "backupOfferId": "…"|null, "variant": "optional", "destination": "US"}.',
  'PUT /api/projects/:id/source/economics': 'Save the unit economics inputs (money in integer cents). Body: the economics.inputs object from get_projects_by_id_source with your changes; mark values you confirmed in its confirmed list. A missing value stays missing, never zero.',
  'POST /api/projects/:id/source/economics/refresh': 'Recalculate unit economics from the current selection.',
  'POST /api/economics/preview': 'Calculate unit economics for inputs without saving. Body: same as put_projects_by_id_source_economics.',
  // build
  'GET /api/projects/:id/build': 'Store draft: current and approved versions, content, publish state.',
  'POST /api/projects/:id/build/generate': 'Write a new store draft version from the product and supplier facts. Body: {"style": "clean"|"bold"|"soft"} optional. Returns a jobId.',
  'PUT /api/projects/:id/build/content': 'Save edited store content as a new version. Body: {"content": the content object from get_projects_by_id_build with your edits, "note": "optional"}.',
  'POST /api/projects/:id/build/regenerate-section': 'Rewrite one section of the store draft. Body: {"section": "brand"|"hero"|"faq"|… as named in the content}.',
  'GET /api/projects/:id/build/versions/:v': 'One store draft version.',
  'POST /api/projects/:id/build/restore': 'Restore an older store version as the newest. Body: {"version": 2}.',
  'POST /api/projects/:id/build/approve': 'Approve a store version, or clear the approval with null. Body: {"version": 3}.',
  'POST /api/projects/:id/build/publish': 'Push the approved store to the connected Shopify store as draft products and unpublished pages. Returns a jobId.',
  'GET /api/projects/:id/build/export.csv': 'The approved store as a Shopify product CSV.',
  // create
  'GET /api/projects/:id/create': 'Ad concepts with versions, QA checks and rendered videos, plus platform specs and the brand.',
  'POST /api/projects/:id/create/analyze': 'Analyse the reference ads (hooks, format, structure). Returns a jobId.',
  'POST /api/projects/:id/create/concepts': 'Write new original ad concepts. Body: {"count": 3}. Returns a jobId.',
  'PUT /api/projects/:id/create/:cid': 'Save an edited concept as a new version. Body: {"content": the content object from get_projects_by_id_create with your edits, "note": "optional"}.',
  'DELETE /api/projects/:id/create/:cid': 'Delete a concept.',
  'POST /api/projects/:id/create/:cid/duplicate': 'Copy a concept.',
  'POST /api/projects/:id/create/:cid/regenerate': 'Rewrite a concept in the same angle as a new version.',
  'POST /api/projects/:id/create/:cid/restore': 'Restore an older concept version. Body: {"version": 1}.',
  'POST /api/projects/:id/create/:cid/status': 'Approve or reject a concept. Body: {"status": "approved"|"rejected"|"draft"}. Approval needs the blocking QA checks to pass.',
  'POST /api/projects/:id/create/:cid/render': 'Render the concept to an MP4 video on the server and attach it. Body: {"aspect": "9:16"|"1:1"|"4:5"|"16:9"}. Returns a jobId.',
  // assets
  'GET /api/assets': 'Asset library: uploads and rendered videos with origin and license. Query: {"projectId", "kind"}.',
  'POST /api/assets': 'Upload a file. Query: {"projectId", "kind": "product_image"|"creative_video"|…, "name", "origin": "uploaded_owned"|"uploaded_licensed"|…, "license"}. Send the file as fileBase64.',
  'GET /api/assets/:id/file': 'Download an asset. Images come back as images, other files as embedded resources.',
  'DELETE /api/assets/:id': 'Delete an asset.',
  // launch
  'GET /api/projects/:id/launch': 'Campaign drafts, what carried over from earlier stages, authorizations and live metrics from the platform.',
  'POST /api/projects/:id/campaigns': 'Create a campaign draft prefilled from the project. Body: {"platform": "meta"|"tiktok"}.',
  'PUT /api/campaigns/:cid': 'Edit a campaign draft. Body: {"name", "objective", "countries", "ageMin", "ageMax", "dailyBudgetCents", "startDate", "endDate", "destinationUrl", "creativeIds"}. Any change withdraws an authorization.',
  'DELETE /api/campaigns/:cid': 'Delete a campaign draft.',
  'POST /api/campaigns/:cid/duplicate': 'Copy a campaign draft.',
  'POST /api/campaigns/:cid/validate': 'Check the draft is complete and current; returns the exact maximum spend to authorize.',
  'POST /api/campaigns/:cid/authorize': 'Authorize one exact maximum spend for this campaign: maxSpendCents must equal the figure post_campaigns_by_cid_validate returned. Body: {"maxSpendCents": 3500, "acknowledge": true}. Needs a token with the spend permission. Sample projects only rehearse.',
  'POST /api/campaigns/:cid/revoke': 'Withdraw the spend authorization.',
  'POST /api/campaigns/:cid/publish': 'Publish an authorized campaign to the ad platform. Body: {"key": "unique-idempotency-key"}. Needs a token with the spend permission.',
  'POST /api/campaigns/:cid/pause': 'Pause a live campaign on the platform.',
  'POST /api/campaigns/:cid/resume': 'Resume a paused campaign. Needs a token with the spend permission.',
  'POST /api/campaigns/:cid/budget': 'Change the daily budget of a live campaign. Raising the total above the authorization needs confirmMaxSpendCents equal to the new maximum. Body: {"dailyBudgetCents": 1500, "confirmMaxSpendCents": 10500}. Needs a token with the spend permission.',
  'POST /api/campaigns/:cid/metrics/sync': 'Fetch the latest metrics from the ad platform (provider numbers only).',
  'POST /api/campaigns/:cid/publications/:key/checked': 'Confirm that you checked an uncertain publish attempt in the ad platform and that it is paused or removed. Body: {"confirm": true}.',
  // jobs
  'GET /api/jobs': 'Background jobs of the workspace.',
  'GET /api/jobs/:id': 'One background job: status, progress, result or error.',
  'POST /api/jobs/:id/cancel': 'Cancel a queued or running job.',
  'POST /api/jobs/:id/retry': 'Retry a failed job.',
};

export interface RouteTool { name: string; method: string; path: string; params: string[]; description: string; destructive: boolean; readOnly: boolean }

/** Tool name from the route: verb plus the path, with :params as "by_x". Stable and unique. */
export function toolName(method: string, path: string): string {
  const verb = { GET: 'get', POST: 'post', PUT: 'put', PATCH: 'patch', DELETE: 'delete' }[method] ?? method.toLowerCase();
  const parts = path.replace(/^\/api\//, '').split('/').filter(Boolean)
    .map(s => (s.startsWith(':') ? `by_${s.slice(1)}` : s).replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase().replace(/[^a-z0-9]+/g, '_'));
  return `${verb}_${parts.join('_')}`.slice(0, 64);
}
