# Architecture

One Node process serves the API, the web app and the background job worker, over one SQLite database. That keeps self-hosting to a single container and a single volume.

```
browser (React SPA) ── HTTPS ──> Fastify API ──> core logic (pure functions)
                                   │   │             economics · campaign state machine · grouping
                                   │   │             opportunity score · supplier matching · metrics
                                   │   └──> job queue (SQLite table, leased, retried, cancellable)
                                   │            ad search · supplier search · store and concept generation
                                   │            campaign publish · Shopify push · metrics sync
                                   └──> provider adapters (registry with declared capabilities)
                                            Meta / TikTok ad libraries · AliExpress · CJ · Shopify
                                            Meta / TikTok Marketing APIs · Stripe · AI models · sample
```

## Layout

| Path | What |
|---|---|
| `server/src/core/` | Pure, tested business logic. No I/O. Money is integer cents, rates are basis points. |
| `server/src/routes/` | HTTP routes per stage and area. Validation with zod; every route is org-scoped. |
| `server/src/providers/` | One adapter per external service, each declaring capabilities, unsupported features, required approvals and limitations. The UI shows these verbatim. |
| `server/src/generators/` | Template generators (no AI needed), output schemas and the claim checker. |
| `server/src/services/` | Glue: AI routing with consent, audit and activity logs, billing usage, generator context. |
| `server/src/jobs/queue.ts` | DB-backed job queue with leases, idempotency keys, retries and cancellation. |
| `server/src/db/` | `node:sqlite` with WAL and additive-only migrations. |
| `web/src/` | React 19 SPA. `pages/project/*Stage.tsx` hold the five stages; `lib/composer.ts` is the in-browser video renderer. |
| `config/plans.json` | Hosted plans. |

## Key rules in code

- **Spend authorization** (`core/campaign.ts`): a campaign moves draft → ready → authorized → publishing → published/paused/failed. Authorization stores the exact maximum spend and a hash of the whole configuration. Any edit changes the hash and drops the authorization. Publishing needs an idempotency key; the same key publishes once even when requests race. Sample campaigns can never be authorized. A budget raise on a live campaign needs the exact new maximum. 300 random action sequences are checked against these invariants in the tests.
- **Metric provenance** (`core/metrics.ts`): every metric is `{value, provenance: provider|observed|estimated|derived|unavailable, source, method}`. Unavailable values are `null`, rendered as "Unavailable", never 0.
- **Staleness** (`core/pipeline.ts`): each later stage records a hash of what it was built from. When an earlier stage changes, later stages are marked stale. Approved versions are never overwritten; edits create new versions.
- **Reference ads are evidence, not assets**: their media is never copied into stores or creatives. Creatives use the supplier's listing image, the user's uploads, or (sample only) fictional illustrations.
- **Currencies are never converted with a guessed rate**: supplier prices fill the calculator only when they are in the project currency.

## Request security

HttpOnly session cookie + CSRF token header + Origin check on every mutating request; scrypt password hashes; AES-256-GCM for stored credentials; SSRF-guarded fetch for user-supplied URLs; untrusted text (ad copy, supplier titles) is fenced before it reaches an AI model; uploads are sniffed by content and SVG is refused; ad platforms fetch creatives through HMAC-signed, unguessable media URLs. See [SECURITY.md](SECURITY.md).
