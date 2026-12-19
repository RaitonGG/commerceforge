<p align="center">
  <img src="docs/brand/logo.svg" width="72" height="72" alt="">
</p>

<h1 align="center">CommerceForge</h1>

<p align="center">
  <b>The open-source dropshipping workspace.</b><br>
  Find a product that already sells, source it at a real margin, build the store, make the video ads and launch on Meta and TikTok.<br>
  One app instead of an ad spy, a sourcing tool, a store builder and a video editor. Self-host it free, or let us run it.
</p>

<p align="center">
  <a href="#pricing"><b>Hosted, from €20/month</b></a>
  &nbsp;·&nbsp;
  <a href="#self-host-in-one-click"><b>Self-host free</b></a>
  &nbsp;·&nbsp;
  <a href="#ai-agents-run-it-for-you">Use it from ChatGPT or Claude</a>
  &nbsp;·&nbsp;
  <a href="docs/MCP.md">Docs</a>
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: AGPL-3.0" src="https://img.shields.io/badge/license-AGPL--3.0-2E4C8F"></a>
  <a href="https://github.com/RaitonGG/commerceforge/actions/workflows/docker-image.yml"><img alt="Build" src="https://github.com/RaitonGG/commerceforge/actions/workflows/docker-image.yml/badge.svg"></a>
  <img alt="Self-host with Docker" src="https://img.shields.io/badge/self--host-Docker-2E4C8F">
  <img alt="Every action available over MCP" src="https://img.shields.io/badge/MCP-every%20action-2E4C8F">
  <img alt="Bring your own AI" src="https://img.shields.io/badge/AI-your%20own%20key%20or%20local-2E4C8F">
</p>

<p align="center">
  <img src="docs/screenshots/dashboard.jpg" alt="The CommerceForge dashboard with a product moving through the five stages" width="920">
</p>

---

## From a winning ad to a live campaign, in five steps

| | |
|---|---|
| **1 · Discover**<br>Search the Meta and TikTok ad libraries. Ads selling the same product are grouped across advertisers and ranked on evidence you can check: how many advertisers, how long the ads have run, in how many countries. | ![Discover](docs/screenshots/discover.jpg) |
| **2 · Source**<br>Compare AliExpress offers on landed cost, delivery time and ratings. See your margin, break-even ROAS and break-even cost per order to the cent before you spend anything. | ![Source](docs/screenshots/source.jpg) |
| **3 · Build**<br>Get a complete store (brand, product page, FAQ, policies) written from the product and supplier facts. Preview it on desktop and phone, then push it to Shopify as a draft or export a CSV. | ![Build](docs/screenshots/build.jpg) |
| **4 · Create**<br>Original video ads modelled on the hooks and pacing of the winners, rendered in 9:16, 1:1, 4:5 and 16:9. Built-in checks flag risky claims before you approve. Unlimited renders on every plan. | ![Create](docs/screenshots/create.jpg) |
| **5 · Launch**<br>Meta and TikTok campaigns prefilled from everything above. Approve one exact maximum spend and publish. Pause, resume and read the platform's own results from the app. | ![Launch](docs/screenshots/launch.jpg) |

## Why sellers switch

- **No made-up numbers.** Every figure shows its source: the platform, your input or a calculation. If a platform doesn't publish it, you see *Unavailable*, never a guessed "revenue" or a fake zero.
- **It can't spend your money by accident.** Campaigns publish only after you approve one exact maximum. Change the budget, the supplier, the price or the video, and the approval is withdrawn.
- **Ads you own.** Winning ads teach the structure. Their footage, music, logos and voices are never reused, so your ads don't get flagged for copying.
- **Your AI, your bill.** Bring a Claude, ChatGPT, Gemini or OpenRouter key, sign in with OpenRouter, or run a free local model with Ollama. You pay the AI provider directly, usually cents per store or ad. No credits to run out of. Without AI, built-in templates still write complete drafts.
- **Rankings that can't be bought.** Suppliers rank by match, landed cost, delivery and ratings. Referral deals never move a result.
- **Yours to keep.** Open source under AGPL-3.0. Export everything any time, or run it on your own server.

<p align="center">
  <img src="docs/screenshots/authorize.jpg" alt="The spend approval dialog: you are authorizing up to US$35.00" width="820"><br>
  <sub>The last step before anything can spend: one exact figure, every detail listed, nothing ticked for you.</sub>
</p>

## AI agents run it for you

**Every action in CommerceForge is an MCP tool.** Add it as a connector in Claude or ChatGPT and run your store business from the chat, on the AI plan you already pay for. Or point Cursor, Claude Code or your own agent at it.

> *"Find a product that's been advertised in Germany for a month, source it under €8 landed, build the store and make three 9:16 videos."* The agent does it end to end; you review the result in the app.

- **Connect in a click.** Paste `https://your-commerceforge/mcp` into Claude (Connectors → Add custom connector) or ChatGPT (Business and Enterprise: Plugins → Add custom MCP server), then approve it on CommerceForge's sign-in page. No keys to copy.
- **Everything, not a demo.** Research, sourcing, the store, video rendering on the server, campaign drafts. A test fails the build if any action is missing, so every new feature ships with its tool.
- **Same rules as you.** Agents work through the same checks, limits and activity log as the app.
- **Spending stays with you.** Connected apps can't approve ad spend or publish. You do that in the app, or deliberately give one agent token that permission.

Setup for every client: [docs/MCP.md](docs/MCP.md).

## Pricing

Every plan has every feature. Hosted plans differ in how many products you run at once and how big your team is.

| | **Self-hosted** | **Starter** | **Growth** | **Scale** |
|---|:---:|:---:|:---:|:---:|
| Price | **Free** | **€20**/month | **€49**/month | **€99**/month |
| Active products | Unlimited | 5 | **Unlimited** | **Unlimited** |
| Team members | Unlimited | 2 | 5 | Unlimited |
| Jobs running at once | Your server | 2 | 4 | 8 |
| All five stages | ✓ | ✓ | ✓ | ✓ |
| Video renders | Unlimited | Unlimited | Unlimited | Unlimited |
| CommerceForge AI credits every month | — | ✓ | More | Most |
| AI | Your own key or local model | CommerceForge AI, or your own key | CommerceForge AI, or your own key | CommerceForge AI, or your own key |
| AI agents over MCP (ChatGPT, Claude…) | ✓ | ✓ | ✓ | ✓ |
| Server and updates | You | Us | Us | Us |
| | [Deploy on Hostinger →](#self-host-in-one-click) | [Get Starter →](#hosted) | [Get Growth →](#hosted) | [Get Scale →](#hosted) |

Ad spend is billed by Meta or TikTok to your own ad account; CommerceForge never marks it up. Hosted plans include CommerceForge AI (Flash, Dropshipper and Retailer models, plus product images) with AI credits every month; bigger plans include more. Monthly credits reset on your billing date and don't carry over. You can buy more at any time in Settings → AI credits; bought credits never expire. Or skip credits and use your own AI key.

### Hosted

<!-- OWNER: replace this paragraph with the hosted sign-up link when the hosted service is live (docs/LAUNCH_CHECKLIST.md). -->
The hosted service is opening soon. **Star and watch this repository** (Watch → Custom → Releases) to hear first.

**Why pay when it's free to self-host?** Hosting means no server to rent, secure, back up or update. Your subscription also funds the development of the open-source app. Nothing is held back from the self-hosted version.

| | Self-hosted | Hosted |
|---|---|---|
| Setup | About 10 minutes with the Hostinger button or Docker | Sign up and start |
| Server, HTTPS, updates | You | Us |
| Features | All | All |
| Your data | On your server | On ours, exportable any time |
| Cost | Your server (from a few dollars a month) | €20–€99 a month |

## Self-host in one click

[![Deploy on Hostinger](https://assets.hostinger.com/vps/deploy.svg)](https://www.hostinger.com/docker-hosting?compose_url=https://raw.githubusercontent.com/RaitonGG/commerceforge/main/deploy/hostinger/docker-compose.yml&REFERRALCODE=REPLACE_WITH_HOSTINGER_REFERRAL_CODE)

The button opens Hostinger's Docker VPS checkout with CommerceForge already set up. Using it gives you **20% off** Hostinger, and the project earns a referral commission that pays for its development. Any VPS with 1 vCPU and 2 GB RAM is enough. When it's running, open `http://<your-server-ip>/` and create your account straight away: the first account becomes the administrator and sign-up closes behind it.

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

**Forgot your password?** Set a new one from the server (you type it at a hidden prompt; every session is signed out):

```bash
docker compose exec commerceforge node server/dist/cli/reset-password.js you@example.com
```

Without Docker: `npm run build && npm run reset-password -- you@example.com`.

**Update:** `git pull && docker compose build && docker compose up -d`. Migrations run at start and only add tables and columns; take a backup first anyway.

## Connect your accounts

| Area | Providers | Status |
|---|---|---|
| Ad research | Meta Ad Library, TikTok Commercial Content API | Built from official docs; live testing in progress |
| Suppliers | AliExpress (affiliate API) | Built from official docs; live testing in progress |
| Store | Shopify (Dev Dashboard app, OAuth, CSV export) | Built from official docs; live testing in progress |
| Campaigns | Meta Ads, TikTok Ads | Built from official docs; live testing in progress |
| AI text | Anthropic Claude, OpenAI, Google Gemini, OpenRouter (sign in), any OpenAI-compatible endpoint, Ollama | Built from official docs |
| Video | Built-in composer: in the browser, or MP4 on the server | Working |

**[How to get each key and test it for free →](docs/TESTING_WITH_REAL_ACCOUNTS.md)** Includes Meta's sandbox ad account, so nothing can spend while you try it. Note: Meta's ad library API only includes ordinary product ads that reached the EU, the UK or Brazil.

What each integration can and cannot do is listed in [docs/PROVIDERS.md](docs/PROVIDERS.md), including what the platforms simply do not publish.

## FAQ

**Does it scrape Facebook or TikTok?** No. It uses the platforms' official ad library APIs only, and never automates their consumer websites.

**Can it spend my money by mistake?** Not without you. Every campaign needs your authorization of one exact maximum. Any change withdraws it, and an uncertain publish result locks the campaign until it is checked against the platform.

**Do I need an AI subscription?** No. Built-in templates write complete stores and ad concepts. Hosted plans include CommerceForge AI credits every month. You can also add a Claude, ChatGPT or Gemini key, sign in with OpenRouter, or run a free local model with Ollama, and pay that provider directly. Project data is sent to an AI model only after you turn that on.

**Why are video renders unlimited?** They run on the server you already pay for (or ours, on hosted plans), with no per-video fee from anyone.

**Can I use it from ChatGPT or Claude?** Yes. Every action in the app is an MCP tool, including server-side video rendering. Add CommerceForge as a custom connector in Claude or ChatGPT and approve it, or create a token in Settings → Agents (MCP) for other clients. Approving ad spend stays with you. See [docs/MCP.md](docs/MCP.md).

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
| `config/plans.json` | Hosted plans in euros: price, active products, team members, jobs at once and an optional render cap. Monthly AI credits are 10% of the price. |
| `GEMINI_API_KEY` | Hosted edition only: turns on the built-in CommerceForge AI models and product images, paid with credits. Self-hosted installs add AI under Settings → AI models. |
| `AI_EUR_PER_USD` | Euros per dollar used to price credits from Google's dollar prices. Default 1.0. |

Provider keys (Meta, TikTok, AliExpress, Shopify, AI models) are added in the app under **Integrations**, per workspace. They are encrypted at rest and never sent to the browser.


## AI

Without an AI provider, stores and ad concepts come from built-in templates: complete, editable, and nothing leaves your server. Hosted plans include CommerceForge AI, paid with AI credits. In Settings → AI models you can also sign in with OpenRouter, or add an Anthropic, OpenAI or Gemini key, a local Ollama or any OpenAI-compatible endpoint. Then turn on **Let AI write drafts with your project data** on the same page. Generated text is checked for risky claims (medical, guarantees, invented scarcity) before approval.

## Referral commission

CommerceForge earns a referral commission through some links in the app, at no extra cost to you: prices are the same.

- **AliExpress.** Product links carry the project's AliExpress tracking ID. On hosted plans AliExpress search works with no setup. Self-hosters add their own AliExpress search key under Integrations; the tracking ID is `ALIEXPRESS_TRACKING_ID` in `server/src/providers/suppliers/index.ts`.
- **Shopify and Hostinger.** Sign-up links for a Shopify store or Hostinger hosting may be the project's referral links (`PROJECT_REFERRAL_LINKS` in `server/src/core/affiliate.ts`).

Referral deals never change how suppliers are ranked. An instance administrator can replace the Shopify and Hostinger links under Settings → Referral programs.

## Documentation

- [Connect an AI agent over MCP](docs/MCP.md)
- [Testing with real accounts](docs/TESTING_WITH_REAL_ACCOUNTS.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Providers: what works, what is unverified, what is not possible](docs/PROVIDERS.md) and the [research notes](docs/PROVIDER_RESEARCH.md)
- [Decisions](docs/DECISIONS.md)
- [Security](docs/SECURITY.md)
- [Privacy notes for operators](docs/PRIVACY.md)
- [Known blockers](docs/BLOCKERS.md)
- [Test report](docs/TEST_REPORT.md)

## Contributing

Pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[AGPL-3.0](LICENSE). Free to use, modify and self-host, including for your own store. If you offer a modified version to others over a network, you must publish your changes under the same license. Commercial licenses are available from the maintainer.
