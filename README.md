<p align="center">
  <img src="docs/brand/logo.svg" width="64" height="64" alt="">
</p>

<h1 align="center">CommerceForge</h1>

<p align="center">
  <b>From a winning ad to a launch-ready campaign, in one workspace.</b><br>
  Find products that already sell, source them at a real margin, build the store, make original video ads,<br>
  and launch on Meta and TikTok, without a single invented number and without spending a cent you did not authorize.<br>
  <b>Or hand the whole job to your AI agent:</b> every action in the app is an MCP tool.
</p>

<p align="center">
  <a href="#hosted"><b>Start hosted, from $20/month</b></a>
  &nbsp;·&nbsp;
  <a href="#self-host-in-one-click"><b>Self-host free</b></a>
  &nbsp;·&nbsp;
  <a href="#see-it-in-five-minutes">Try the sample</a>
</p>

<p align="center">
  <img alt="License: AGPL-3.0" src="https://img.shields.io/badge/license-AGPL--3.0-2E4C8F">
  <img alt="Self-hostable with Docker" src="https://img.shields.io/badge/self--host-Docker-2E4C8F">
  <img alt="Bring your own AI: Claude, GPT, Gemini, Ollama" src="https://img.shields.io/badge/AI-Claude%20·%20GPT%20·%20Gemini%20·%20Ollama-2E4C8F">
  <img alt="Every action available over MCP" src="https://img.shields.io/badge/MCP-every%20action-2E4C8F">
</p>

<p align="center">
  <img src="docs/screenshots/dashboard.jpg" alt="CommerceForge dashboard with the guided sample project" width="900">
</p>

---

## Dropshipping tools guess. CommerceForge shows its work.

Most product-research tools show a "revenue" or "sales" figure for ads they have no access to. Most store builders write testimonials nobody gave. Most ad tools let one click spend real money. CommerceForge is built the other way round:

- **Every number says where it came from:** the provider, your own input, an estimate or a calculation. When a platform does not publish a figure, you see *Unavailable*, never a made-up zero.
- **Money moves only when you say so, to the cent.** Campaigns publish only after you authorize one exact maximum spend. Change the budget, the supplier, the price or the video, and that authorization is withdrawn.
- **Your ads are your own.** Competitor ads teach structure (hook, pacing, call to action). Their footage, music, logos and voices are never reused.
- **The supplier ranking cannot be bought.** Suppliers rank by match, landed cost, delivery and ratings. Affiliate status never moves a result.

## Built for AI agents: every action is an MCP tool

Point Claude, Cursor or any MCP client at your CommerceForge and it can do everything you can do in the app. Not a handful of read-only endpoints: **all of it**. Research ads, group products, pick a supplier, set the price, write and approve the store, write ad concepts, **render the videos on the server**, and prepare the campaign.

```bash
claude mcp add --transport http commerceforge https://your-commerceforge/mcp \
  --header "Authorization: Bearer cfa_…"
```

> *"Find a product that's been running ads in Germany for a month, source it under €8 landed, build the store and make three 9:16 videos."* Your agent does it end to end, and you review the result in the app.

- **Complete by construction.** The MCP server is generated from the app's own routes, and a test fails the build if any action is missing. A new feature ships with its tool, or it does not ship.
- **Same rules as you.** Agents act through the same routes, with your role, plan limits, validation and audit trail. Nothing the app refuses you, it allows an agent.
- **Your money stays yours.** Tokens cannot spend by default. An agent prepares and validates the campaign, and you authorize the exact maximum. Give a token the spend permission only if you want an agent to publish on its own; even then it must name the exact figure, and any change withdraws it.
- **Revocable in one click.** Create a token per agent in Settings → Agents (MCP). Each shows when it was last used, and revoking it signs the agent out at once.

Setup takes a minute: [docs/MCP.md](docs/MCP.md).

## Five stages, one project per product

| | |
|---|---|
| **1 · Discover**<br>Search the Meta and TikTok ad libraries. Ads selling the same product are grouped across advertisers and scored on evidence: distinct advertisers, longest run, countries, creatives. | ![Discover](docs/screenshots/discover.jpg) |
| **2 · Source**<br>Match suppliers on AliExpress and CJdropshipping. Compare landed cost and delivery, then get unit economics to the cent: contribution, break-even ROAS, break-even CPA. | ![Source](docs/screenshots/source.jpg) |
| **3 · Build**<br>A complete store draft (brand, product page, FAQ, policies) written from the product and supplier facts. Preview it on desktop and phone, keep every version, and push it to Shopify as a draft or export a CSV. | ![Build](docs/screenshots/build.jpg) |
| **4 · Create**<br>Original ad concepts that follow the patterns of the winning ads. Render them to video in 9:16, 1:1, 4:5 and 16:9, in your browser or on the server, run the claim checks, approve. | ![Create](docs/screenshots/create.jpg) |
| **5 · Launch**<br>Meta and TikTok campaign drafts prefilled from everything above. Review it, authorize the exact maximum, publish. Pause and resume from the app; results are the platform's own numbers. | ![Launch](docs/screenshots/launch.jpg) |

<p align="center">
  <img src="docs/screenshots/authorize.jpg" alt="The spend authorization dialog: you are authorizing up to US$35.00" width="820"><br>
  <sub>The last step before anything can spend: one exact figure, every detail listed, nothing ticked for you.</sub>
</p>

## See it in five minutes

Every new workspace includes a **guided sample project** with fictional ads, suppliers and numbers, clearly labelled on every screen. Walk it from Discover to the spend dialog with no accounts and no keys. Sample projects can never publish or spend.

## Pricing

| | **Self-hosted** | **Starter** | **Growth** | **Scale** |
|---|---|---|---|---|
| Price | **Free** | **$20**/month | **$49**/month | **$99**/month |
| Active products | Unlimited | 1 | 5 | 15 |
| All five stages | ✓ | ✓ | ✓ | ✓ |
| Guided sample project | ✓ | ✓ | ✓ | ✓ |
| Server and updates | You | Included | Included | Included |
| AI requests | Your own key or local Ollama | 300/month | 1,200/month | 4,000/month |
| Video renders | Unlimited | 20/month | 100/month | 400/month |
| AI agents over MCP | ✓ | ✓ | ✓ | ✓ |
| | [Deploy on Hostinger](#self-host-in-one-click) | [Start Starter](#hosted) | [Start Growth](#hosted) | [Start Scale](#hosted) |

Ad spend is always billed by Meta or TikTok to your own ad account. CommerceForge never touches it.

### Hosted

<!-- OWNER: replace this paragraph with the hosted sign-up link when the hosted service is live (docs/LAUNCH_CHECKLIST.md). -->
The hosted service is being prepared. Watch or star this repository to hear when sign-ups open.

## Self-host in one click

[![Deploy on Hostinger](https://assets.hostinger.com/vps/deploy.svg)](https://www.hostinger.com/docker-hosting?compose_url=https://raw.githubusercontent.com/RaitonGG/commerceforge/main/deploy/hostinger/docker-compose.yml&REFERRALCODE=REPLACE_WITH_HOSTINGER_REFERRAL_CODE)

The button opens Hostinger's Docker VPS checkout with CommerceForge already set up. Using it gives you **20% off** Hostinger, and the project earns a referral commission that pays for its development. Any VPS with 1 vCPU and 2 GB RAM is enough. When it is running, open `http://<your-server-ip>/` and create your account straight away: the first account becomes the administrator and sign-up closes behind it.

### Docker, anywhere

```bash
git clone https://github.com/RaitonGG/commerceforge.git && cd commerceforge
cp .env.example .env   # set PUBLIC_URL; everything else is optional
docker compose up -d
```

Open the address and create the first account. For public access, put a TLS reverse proxy (Caddy, nginx or Traefik) in front; the container listens on 127.0.0.1:8787 only.

All data lives in the `commerceforge-data` volume at `/data`: the SQLite database, uploads, rendered videos and `secret.key`, which encrypts stored provider credentials. Losing the key means re-entering every connected account.

**Back up** (a consistent copy while running):

```bash
docker compose exec commerceforge node -e "new (require('node:sqlite').DatabaseSync)('/data/commerceforge.sqlite3').exec(\"VACUUM INTO '/data/backup.sqlite3'\")"
docker compose exec -T commerceforge tar czf - -C /data backup.sqlite3 secret.key assets > commerceforge-backup.tgz
```

**Restore:** start the stack once so the volume exists, then:

```bash
docker compose stop
docker compose run --rm -v "$PWD":/in --entrypoint sh commerceforge -c "tar xzf /in/commerceforge-backup.tgz -C /data && mv /data/backup.sqlite3 /data/commerceforge.sqlite3"
docker compose up -d
```

Keep `secret.key` with the database it came from. Both procedures were tested on Docker on 2026-12-19: back up, wipe the volume, restore, sign in.

**Update:** `git pull && docker compose build && docker compose up -d`. Migrations run at start and only add tables and columns; take a backup first anyway.

## Connect your accounts

| Area | Providers | Status |
|---|---|---|
| Ad research | Meta Ad Library, TikTok Commercial Content API | Built from official docs; live testing in progress |
| Suppliers | CJdropshipping, AliExpress (affiliate API) | Built from official docs; live testing in progress |
| Store | Shopify (Dev Dashboard app, OAuth, CSV export) | Built from official docs; live testing in progress |
| Campaigns | Meta Ads, TikTok Ads | Built from official docs; live testing in progress |
| AI text | Anthropic Claude, OpenAI, Google Gemini, any OpenAI-compatible endpoint, Ollama | Built from official docs |
| Video | Built-in browser composer, MP4 where supported | Working |

**[How to get each key and test it for free →](docs/TESTING_WITH_REAL_ACCOUNTS.md)** Includes sandbox ad accounts, so nothing can spend while you try it. Note: Meta's ad library API only includes ordinary product ads that reached the EU or the UK.

What each integration can and cannot do is listed in [docs/PROVIDERS.md](docs/PROVIDERS.md), including what the platforms simply do not publish.

## FAQ

**Does it scrape Facebook or TikTok?** No. It uses the platforms' official ad library APIs only, and never automates their consumer websites.

**Can it spend my money by mistake?** Not without you. Every campaign needs your authorization of one exact maximum. Any change withdraws it, and an uncertain publish result locks the campaign until it is checked against the platform.

**Do I need an AI subscription?** No. Built-in templates write complete stores and ad concepts. Connect Claude, GPT, Gemini or a free local Ollama model for better copy. Project data is sent to an AI provider only after you turn that on.

**Can my AI agent run it?** Yes. Every action in the app is an MCP tool, including server-side video rendering. Create a token in Settings → Agents (MCP) and connect any MCP client. Spending stays with you unless you give a token that permission. See [docs/MCP.md](docs/MCP.md).

**Is it really open source?** Yes, under AGPL-3.0. Use it, change it and run it for your own business for free. If you run a modified version as a service for others, you share your changes under the same license. Companies that want other terms can ask for a commercial license.

---

## For developers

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


## AI

Without an AI provider, stores and ad concepts come from built-in templates: complete, editable, and nothing leaves your server. Connect Anthropic, OpenAI, Gemini, any OpenAI-compatible endpoint or a local Ollama under Integrations, then turn on **Send project data to the AI provider** in Settings → AI models. Generated text is checked for risky claims (medical, guarantees, invented scarcity) before approval.

## Referral programs in the app

CommerceForge ships with every referral program **off** and no IDs. An instance administrator can add their own links (Hostinger, Shopify) and AliExpress affiliate parameters under Settings → Referral programs, or with the `AFFILIATE_*` variables. Links appear only in the listed places, always with a disclosure, and never change supplier ranking.

## Documentation

- [Connect an AI agent over MCP](docs/MCP.md)
- [Testing with real accounts](docs/TESTING_WITH_REAL_ACCOUNTS.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Providers: what works, what is unverified, what is not possible](docs/PROVIDERS.md) and the [research notes](docs/PROVIDER_RESEARCH.md)
- [Decisions](docs/DECISIONS.md)
- [Security](docs/SECURITY.md)
- [Known blockers](docs/BLOCKERS.md)
- [Test report](docs/TEST_REPORT.md)

## Contributing

Pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[AGPL-3.0](LICENSE). Free to use, modify and self-host, including for your own store. If you offer a modified version to others over a network, you must publish your changes under the same license. Commercial licenses are available from the maintainer.
