# Test report

Date: 2026-12-19. Everything below was run on the owner's machine (macOS, Node 22). Nothing here touched a real ad, supplier, Shopify, AI or payment account.

## Automated

| Check | Result |
|---|---|
| `npx vitest run` | 15 files, 94 tests pass (2026-12-19) |
| `npx tsc -p server/tsconfig.json --noEmit` | clean |
| `npx tsc -p web/tsconfig.json --noEmit` | clean |
| `npm run build` then `node server/dist/index.js` (NODE_ENV=production) | boots, `/api/health` ok, app served, key file created with mode 0600 |
| Docker image | built and run with an MCP render (see below) |

What the tests cover:

- **Spend gate (pure, `campaign.test.ts`)**: the maximum equals daily budget × days. Any edit drops the authorization. Authorizing needs the exact maximum. A double publish with one key creates one publication. A sample can never be authorized. Lowering applies at once, but raising needs the exact new maximum. Authorizations expire after 24 h, and a start date in the past is refused at publish. Zero-decimal currencies are refused. Lowering a live budget lowers the authorized total. 300 random action walks never break the invariants.
- **Provider requests (`adapters.test.ts`, recorded fake HTTP)**:
  - Meta gets the lifetime budget equal to the maximum, everything PAUSED, and the campaign switched on last.
  - TikTok gets the total budget in currency units and a disabled ad group, and gets numeric request IDs.
  - Pause, resume and budget calls are sent as recorded.
  - A wrong account currency stops the publish before anything is created.
  - A build failure keeps the created IDs and switches nothing on.
  - When the switch fails, the campaign is paused again. If that pause also fails, the result is flagged "possibly live".
  - With no delivery, metrics are reported as unavailable, never as zero.
- **HTTP flow (`flow.test.ts`)**:
  - Auth and CSRF are checked, and other workspaces get a 404.
  - The sample project runs from Discover to Launch and cannot spend.
  - A change upstream marks later stages stale without overwriting approved work.
  - Over HTTP, a raised budget is refused, and two concurrent publishes with one key create one Meta campaign.
  - An uncertain publish locks retries, and so does the generic job retry, until the owner confirms the ad account.
  - An interrupted publish is marked for a check and never re-run.
- **Economics (`economics.test.ts`)**:
  - The planted case is exact to the cent (break-even ROAS 1.60).
  - A missing input gives null, not zero.
  - Supplier prices are copied only when they are in the same currency.
- **Agents over MCP (`mcp.test.ts`)**:
  - Every `/api` route is an MCP tool, a human-only action or listed plumbing with a reason; every tool has a description and a unique name; no catalog entry points at a route that no longer exists.
  - `/mcp` refuses requests without a valid agent token, including requests with only a browser session cookie.
  - Initialize, notifications, ping and tools/list follow the protocol.
  - The sample project runs from Discover to a validated campaign entirely through tools.
  - A token without the spend permission is refused authorize and publish; a token with it reaches the route, where the sample rule still refuses.
  - Files upload and download as base64; tokens cannot manage tokens, change the password or delete the account; a member cannot create a spend token; a revoked token stops working at once.
- **Server rendering (`render.test.ts`)**: a sample concept renders to an H.264 MP4 that counts as the rendered video. Captions are drawn in Inter, not as missing-glyph boxes (this test fails when the bug is put back).
- **Static serving (`static.test.ts`)**: the app shell is served at deep links with a CSP. Bundles are cached as immutable, and unknown bundles return 404.

## Agents over MCP, by hand (2026-12-19)

On a local instance with an existing database (migration 2 applied cleanly):

- Settings → Agents (MCP) at phone width: created a token; the spend warning shows when the permission is on; the one-time dialog shows the token, the Claude Code command and a JSON config.
- An HTTP MCP session with that token: protocol 2025-06-18, 109 tools, ran the sample from Discover to a server render. The 9:16 video (19.2 s, 720×1280 H.264) rendered in 6.1 s and was attached to the concept. Authorize was refused with `spend_not_allowed`.
- A frame of that first render showed captions as boxes. Fixed (one Inter file registered) and covered by a test.
- Docker image (linux/arm64, ffmpeg 5.1.9): built and run in a fresh container. Created an account and token over HTTP, then ran the same MCP session: 109 tools, the sample from Discover to a 28 s 9:16 render in 10.8 s, captions drawn in Inter, authorize refused with `spend_not_allowed`. The container and image were removed afterwards.

## Property ledger (`verify/ledger.tsv`)

Six properties hold, and each was first shown to fail on a planted defect (`verify/red/`): `spend-gate`, `spend-gate-http`, `provider-caps`, `publish-failure-safety`, `economics-exact`, `tenancy-and-csrf`.

Mutation scores (sampled, 25–30 planted defects each) are low, between 8% and 50%. Most survivors are string edits in display text, provider capability descriptions and error messages that no test reads. The survivors in the spend paths were read, and the gaps found were closed with the adapter and validation tests above. The full report is in `verify/mutation/`.

## Manual, in a browser

The walk-through used the built-in browser on the dev server: light and dark themes, 1200 px desktop and 375 px phone.

- I signed up, opened the sample project and went Discover → Source → Build → Create → Launch.
- In Create, I rendered a real 720×1280, 27 s WebM in the browser and played it back.
- On Launch, I opened the authorize dialog and rehearsed it on the sample (nothing saved).
- I checked the plan page, integrations and the phone "More" menu.

Bugs found this way and fixed:

- Static bundles returned 500, 403 or HTML.
- The product group drawer crashed.
- Source overflowed sideways.
- A USD supplier price was copied into a EUR calculator.
- The authorize dialog never opened.
- The plan page crashed.
- On phones there was no way to reach Integrations, Settings or Plan.

## Not tested

- Any live provider: no accounts or keys were available, and live publishing is off outside production by design. Every live adapter is "implemented, unverified" (see `docs/PROVIDERS.md`).
- The Docker build.
- Hosted billing with Stripe (live keys are refused unless `ALLOW_LIVE_BILLING=true`; no test keys were used).
- Screen readers. Keyboard paths were checked only in passing.
- Browsers other than the Chromium-based built-in pane.

## Docker, tested 2026-12-19

Image built locally with `docker build`. `deploy/hostinger/docker-compose.yml` started against that image and served `/api/health` and the app. README back up, wipe the volume, restore, sign in: all passed after one fix (the server now creates `/data/assets` at start, so the backup `tar` no longer fails on a fresh install). The GitHub Actions image workflow has not run yet; it runs when the repository is pushed.

## 2026-12-19: plans, OpenRouter sign-in, ChatGPT and Claude connectors

- `npm run typecheck` clean; `npx vitest run`: 15 files, 94 tests passed.
- New: `oauth.test.ts` (MCP OAuth: discovery, registration rules, sign-in redirect, approval screen, CSRF, PKCE, single-use codes, token cannot spend, disconnect), `openrouter.test.ts` (PKCE sign-in with a fake OpenRouter: forged, foreign and reused state refused, key never returned), `samplephotos.test.ts` (real photo served when present, illustration otherwise).
- Manual: the approval screen rendered on a local instance and Connect redirected to the registered loopback address with code, state and iss. "Sign in with OpenRouter" reached openrouter.ai. Not tested against the real Claude or ChatGPT apps: they need a public https address.
