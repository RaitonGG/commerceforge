# Security

## What is in place

| Area | Measure |
|---|---|
| Sessions | Random 256-bit session IDs, stored hashed. HttpOnly, SameSite=Lax cookie, Secure behind HTTPS. |
| CSRF | Every mutating request needs the session's CSRF token in `x-csrf-token` and a matching `Origin`. |
| Passwords | scrypt with per-user salt; minimum 10 characters; constant-time compare. |
| Sign-in | Rate limited per IP (20 per 15 min) and per email (8 per 15 min); sign-up per IP (10 per 15 min). Limits are in memory, per process. Failed sign-ins are audited. |
| Credentials | Provider keys encrypted with AES-256-GCM using `COMMERCEFORGE_SECRET_KEY`; never returned to the browser (only masked hints); never exported; never logged. |
| Logs | Request logs redact cookies, authorization, CSRF and Stripe signature headers. |
| Tenancy | Every query is scoped to the caller's workspace; tests check a second user gets 404 on another workspace's project. |
| Roles | Owner, admin, member. Only owners and admins change credentials, authorize spend and publish. |
| Spend | Server-side state machine; exact maximum; configuration hash; idempotent publish; refused for sample projects and on non-production servers. Audited. |
| Spend at the provider | The authorized maximum is sent as a hard total (Meta ad set lifetime budget, plus campaign spend cap from about US$100; TikTok campaign total budget). The ad account currency must equal the authorized currency, checked before anything is created; only two-decimal currencies. Everything is created paused and the campaign is switched on last. A failed switch is paused again; if that cannot be confirmed, or a publish was interrupted, the attempt is marked "needs check" and publishing stays locked until the owner confirms the ad account. Publish jobs are never retried automatically or by the generic retry button. |
| Authorization lifetime | 24 hours. At publish time the configuration is validated again with today's date. Lowering a live budget also lowers the provider-side total; raising it needs the exact new maximum. The recorded authorization is never below what the provider was told. |
| Outbound requests | User-supplied URLs go through an SSRF guard (no private, loopback or link-local addresses, no redirects to them, size and time limits). |
| AI | Off by default. Needs an explicit consent switch (audited). Untrusted text (ads, supplier titles) is fenced and labelled as data in prompts. |
| Uploads | Type sniffed from content (PNG, JPEG, WebP, GIF, WebM, MP4); SVG refused; served with `nosniff` and a sandbox CSP; 80 MB limit; files mode 0600. |
| Public media | Ad platforms fetch creatives through HMAC-signed URLs; other assets require a session. |
| Headers | CSP (`script-src 'self'`), `frame-ancestors 'none'`, `nosniff`, referrer policy, permissions policy, `no-store` on API responses. |
| Files | The process runs with umask 077: database, uploads and key are readable by its user only. The Docker image runs as `node`, not root. |
| Billing | Stripe webhooks verified by signature with replay protection and idempotent event handling. Live Stripe keys refused unless `ALLOW_LIVE_BILLING=true`. |

## Known gaps

- Rate limits live in process memory and reset on restart. A reverse proxy with its own limits is still advised for public instances; close sign-up after creating accounts.
- No email verification and no password reset yet (no mail provider is configured). A forgotten password currently needs a new account.
- No two-factor authentication.
- Secret key rotation needs re-entering credentials.
- Budget changes are serialized per campaign inside one process. Running several app processes against one database is not supported.
- Platform minimum daily budgets are stored as one figure per platform, not per currency; the platform itself rejects lower budgets.
- The SSRF guard resolves DNS before fetching and the fetch resolves again, so a fast DNS rebinding could slip between the two. Local AI hosts are limited to an operator allowlist (`AI_PRIVATE_HOSTS`).
- None of the live ad adapters has been run against a real ad account (no test accounts were available). See docs/PROVIDERS.md.

Report security problems to the project owner privately, not in public issues.
