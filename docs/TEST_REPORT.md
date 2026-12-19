# Test report

Date: 2026-12-19. Everything below was run on the owner's machine (macOS, Node 22). Nothing here touched a real ad, supplier, Shopify, AI or payment account.

## Automated

| Check | Result |
|---|---|
| `npx vitest run` | 10 files, 74 tests pass (2026-12-19) |
| `npx tsc -p server/tsconfig.json --noEmit` | clean |
| `npx tsc -p web/tsconfig.json --noEmit` | clean |
| `npm run build` then `node server/dist/index.js` (NODE_ENV=production) | boots, `/api/health` ok, app served, key file created with mode 0600 |
| Docker image | **not built or run** in this session |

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
- **Static serving (`static.test.ts`)**: the app shell is served at deep links with a CSP. Bundles are cached as immutable, and unknown bundles return 404.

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
