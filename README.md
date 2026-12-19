# CommerceForge

Self-hostable dropshipping automation in five stages, one project per product. Intended to be open source; the license is the owner's decision and not chosen yet.

1. **Discover** — search the Meta and TikTok ad libraries, group ads into products, score each product from the evidence. Every number says where it came from; missing numbers say *unavailable*, never zero.
2. **Source** — match suppliers (AliExpress, CJdropshipping), compare landed cost, delivery and match confidence, and work out unit economics to the cent: break-even ROAS, break-even CPA, contribution.
3. **Build** — a complete store draft (brand, product page, FAQ, policy drafts) written from the product and supplier facts, previewed on desktop and mobile, versioned, exported as a Shopify CSV or pushed to Shopify **as a draft**.
4. **Create** — original ad concepts that learn from your reference ads' structure (never their footage, music, logos or voices), rendered to video in your browser in 9:16, 1:1, 4:5 and 16:9, checked, then approved.
5. **Launch** — Meta and TikTok campaign drafts prefilled from everything above. **Nothing is published and no money is spent until you authorize the exact maximum spend.** Change anything and the authorization is withdrawn.

A labelled sample project walks through all five stages with fictional data, no accounts needed. Sample projects can never publish or spend.

## Run it

### Docker (recommended for a server)

```bash
cp .env.example .env   # set PUBLIC_URL; everything else is optional
docker compose up -d
```

Open the URL and create the first account; it becomes the administrator and sign-up closes behind it (add members in Settings). Put a TLS reverse proxy (Caddy, nginx, Traefik) in front for public access; the container listens on 127.0.0.1:8787 only.

All data lives in the `commerceforge-data` volume, mounted at `/data`: the SQLite database, uploads, rendered videos and `secret.key`, which encrypts stored provider credentials. Losing the key means re-entering every connected account.

**Back up** (a consistent copy while running):

```bash
docker compose exec commerceforge node -e "new (require('node:sqlite').DatabaseSync)('/data/commerceforge.sqlite3').exec(\"VACUUM INTO '/data/backup.sqlite3'\")"
docker compose exec commerceforge tar czf - -C /data backup.sqlite3 secret.key assets > commerceforge-backup.tgz
```

**Restore:** start the stack once so the volume exists, stop the app with `docker compose stop`, then copy the archive in with `docker compose run --rm -v "$PWD":/in --entrypoint sh commerceforge -c "tar xzf /in/commerceforge-backup.tgz -C /data && mv /data/backup.sqlite3 /data/commerceforge.sqlite3"` and `docker compose up -d`. Keep `secret.key` with the database it came from.

**Update:** `git pull && docker compose build && docker compose up -d`. Migrations run at start and only add tables and columns; take a backup first anyway. These backup and restore commands have not yet been run against a real Docker host.

Need a server? A small VPS with 1 vCPU and 2 GB RAM is enough. If the operator has configured a hosting referral link it appears on the Plan page with its disclosure.

### What it looks like

| | |
|---|---|
| ![Dashboard, dark theme](docs/screenshots/dashboard-dark.jpg) | ![Source: supplier picked, unit economics](docs/screenshots/fresh-source-autopicked.jpg) |
| ![Launch: values carried over from earlier stages](docs/screenshots/launch-carried-over-after.jpg) | ![The spend authorization dialog](docs/screenshots/authorize-dialog.jpg) |

Screenshots are of the labelled sample project; no real ads, suppliers or spend.

### Node (development)

Requires Node 22.13 or newer.

```bash
npm install
npm run dev        # API on :8787, web app on :5173
npm test           # server tests
npm run typecheck
npm run build && NODE_ENV=production npm start   # production build on :8787 (live publishing needs NODE_ENV=production)
```

## Configuration

Everything is in `.env` (see `.env.example`) and `config/plans.json`.

| Setting | What it does |
|---|---|
| `PUBLIC_URL` | Address people use. Needed for OAuth callbacks and signed media links ad platforms download. |
| `COMMERCEFORGE_MODE` | `self-hosted` (default: no limits, no billing) or `hosted` (plans and Stripe). |
| `COMMERCEFORGE_SECRET_KEY` | Encrypts stored credentials (AES-256-GCM). Generated on first start if empty. |
| `ALLOW_SIGNUP` | Self-hosted default `false`: only the first account signs up. Hosted default `true`. |
| `TRUST_PROXY` | `true` only behind a reverse proxy that sets X-Forwarded-For. Default `false`. |
| `AI_PRIVATE_HOSTS` | host:port pairs on a private network that local AI providers may call (default: Ollama on 11434). |
| `ALLOW_LIVE_PUBLISH` | Lets a non-production server publish campaigns. Off by default; development and tests never publish. |
| `ALLOW_LIVE_BILLING` | Lets Stripe use live keys. Off by default. |
| `config/plans.json` | Hosted plans: price, active products, monthly AI credits and video renders. Nothing in the code hardcodes them. |

Provider keys (Meta, TikTok, CJ, AliExpress, Shopify, AI models) are added in the app under **Integrations**, per workspace. They are encrypted at rest and never sent to the browser.

## Editions

| | Self-hosted | Starter | Growth | Scale |
|---|---|---|---|---|
| Price | $0 | $20/mo | $49/mo | $99/mo |
| Active products | Unlimited | 1 | 5 | 15 |
| Stages | All five | All five | All five | All five |
| Keys | Your own | — | — | — |

Hosted prices and limits are defaults in `config/plans.json`. Ad spend is always billed by Meta or TikTok to your own ad account; CommerceForge never charges it.

## AI

Without an AI provider, stores and ad concepts come from built-in templates: complete, editable, and nothing leaves your server. Connect Anthropic, OpenAI, Gemini, any OpenAI-compatible endpoint or a local Ollama under Integrations, then turn on **Send project data to the AI provider** in Settings → AI models. Generated text is checked for risky claims (medical, guarantees, invented scarcity) before approval.

## Referral programs

CommerceForge ships with every referral program **off** and no IDs. An instance administrator can add their own links (Hostinger, Shopify) and AliExpress affiliate parameters under Settings → Referral programs, or with the `AFFILIATE_*` variables. Links appear only in the listed places, always with a disclosure, and never change supplier ranking.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Providers: what works, what is unverified, what is not possible](docs/PROVIDERS.md) and the [research notes](docs/PROVIDER_RESEARCH.md)
- [Decisions](docs/DECISIONS.md)
- [Security](docs/SECURITY.md)
- [Known blockers](docs/BLOCKERS.md)
- [Test report](docs/TEST_REPORT.md)

## License

Not chosen yet. The project owner decides the license; until then no license is granted.
