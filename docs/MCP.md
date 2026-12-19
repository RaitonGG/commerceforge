# Connect an AI agent over MCP

Every action in CommerceForge is a tool on its MCP server. An agent can run the whole pipeline, from ad research to a validated campaign, the same way you do in the app.

## Connect Claude or ChatGPT (no token needed)

Your CommerceForge must be on a public https address (the Hostinger button gives you one), because these apps connect from the cloud.

- **Claude** (Pro, Max, Team and Enterprise): open Connectors, choose **+ Add → Add custom connector**, paste `https://your-commerceforge/mcp`, and pick **OAuth** with automatic registration.
- **ChatGPT** (Business and Enterprise/Edu workspaces): open **Plugins → + → Add custom MCP server**, paste the same address, and pick OAuth.

The app opens a CommerceForge page that names the app, your account and workspace, and what it can and cannot do. Click **Connect**. The connection shows under Settings → Agents (MCP) as a connected app, where you can disconnect it at any time. Connected apps never get the spend permission.

Under the hood this is the MCP authorization flow: protected resource metadata at `/.well-known/oauth-protected-resource`, an OAuth 2.1 authorization server at `/.well-known/oauth-authorization-server`, dynamic client registration and PKCE (S256).

## Other clients: create a token

### 1. Create a token

In the app, open **Settings → Agents (MCP)**, name the token (for example "Claude on my laptop") and click **Create token**. The token starts with `cfa_`. It is shown once and stored only as a hash, so copy it right away.

Leave **Allow authorizing ad spend and publishing** off unless you want the agent to publish campaigns by itself. Only owners and admins can turn it on.

### 2. Connect your client

The server address is your instance plus `/mcp`, for example `https://shop.example.com/mcp` or `http://localhost:8787/mcp`. The settings page shows the exact address.

**Claude Code**

```bash
claude mcp add --transport http commerceforge https://shop.example.com/mcp --header "Authorization: Bearer cfa_your_token"
```

**Cursor, VS Code and other clients** that take a JSON config:

```json
{
  "mcpServers": {
    "commerceforge": {
      "type": "http",
      "url": "https://shop.example.com/mcp",
      "headers": { "Authorization": "Bearer cfa_your_token" }
    }
  }
}
```

The server uses MCP's Streamable HTTP transport with JSON responses. It keeps no sessions, so it works behind any load balancer.

### 3. Ask for something

> Run Discover for neck fans in Germany, pick the best product group, choose the cheapest supplier that ships to Germany, write and approve the store, write two video concepts, approve the first, render it in 9:16 and prepare a Meta campaign for Germany at €20 a day. Stop before authorizing.

## Tools

Tools are named after their routes: `post_discover_search`, `get_projects_by_id_source`, `post_projects_by_id_create_by_cid_render`. Every tool takes:

- path parameters as top-level arguments (`id`, `cid`, …),
- `body`: the JSON body, described on each tool,
- `query`: query string values.

Long-running work (store and concept writing, renders, searches, publishing) returns a `jobId`. Call `wait_for_job` with it.

Uploads (`post_assets`) take the file as `fileBase64` with `contentType`. Downloads come back as images or embedded files, up to 8 MB; larger files say where to download them with the same token.

`tools/list` gives the full list with descriptions. The server's `instructions` describe the usual order of the pipeline.

## What an agent can and cannot do

An agent acts as the person who created the token, with that person's role in that workspace. It goes through the same routes as the app, so plan limits, validation, the claim checks, the stale-work rules and the activity log all apply.

| | Agent token | Person in the app |
|---|---|---|
| Discover, Source, Build, Create, Launch drafts | ✓ | ✓ |
| Render videos | ✓ on the server (needs ffmpeg, included in the Docker image) | ✓ in the browser or on the server |
| Connect providers, change settings, manage members | ✓ with an owner or admin role | ✓ |
| Authorize spend, publish, resume, raise a budget | Only with the spend permission | ✓ owners and admins |
| Create or revoke agent tokens | ✗ | ✓ |
| Change password, delete the account, switch workspace, sign out | ✗ | ✓ |

The rules for agents are in [server/src/http/agentPolicy.ts](../server/src/http/agentPolicy.ts). The tool catalog is in [server/src/mcp/catalog.ts](../server/src/mcp/catalog.ts). A few routes are not tools because they are not actions: sign-in and sign-up, the health probe, the Stripe webhook, the Shopify OAuth callback, signed public media links, sample illustrations and the referral click counter. Each is listed there with its reason.

### Spending

Without the spend permission an agent can prepare a campaign and run `post_campaigns_by_cid_validate`, which returns the exact maximum it could spend. You then authorize it in the app.

With the permission, the agent must send that exact figure with `acknowledge: true`. Any later change to the campaign, the creative, the supplier or the price withdraws the authorization, exactly as in the app. Sample projects never spend, whatever the token.

### Revoking

Revoke a token in **Settings → Agents (MCP)**. The next request with it is refused. Each token shows when it was last used.

## Completeness

[server/test/mcp.test.ts](../server/test/mcp.test.ts) fails if any `/api` route is not a tool and not on one of the two justified lists above. It also checks that every tool has a description and runs the sample project from Discover to a validated campaign over MCP. CI runs it before every image build, so a new feature cannot ship without its tool.
