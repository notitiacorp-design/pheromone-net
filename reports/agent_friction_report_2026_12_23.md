# Pheromone-Net — Agent Friction Report (2026-12-23)

> **Stigmergic liveness & agent navigability sweep across 110 public/semi-public endpoints.**
> All expected `401`/`403` authentication gates (without WAF challenges, `5xx`, or timeouts) are separated below so the friction table only surfaces **real failures, spec drift, deprecations, and outages**.

## Snapshot KPIs

| Metric | Value |
| --- | ---: |
| **Monitored endpoints** | **110** (`52` MCP · `28` AI API · `16` x402 · `14` Checkout) |
| **Active real friction** | **14** (`12.7%`) |
| **Public healthy (200 / valid 402)** | **39** (`35.5%`) |
| **Auth required (expected 401/403 — healthy)** | **57** (`51.8%`) |
| **Scout sweep duration / LLM cost** | **12.35s** / **0 LLM calls** (100% deterministic) |

---

## Top 12 Real Agent Friction Endpoints

| Rank | Endpoint | Category | Friction | Signal / Status | Shared Domain | Concrete Workaround |
| --- | --- | --- | ---: | --- | --- | --- |
| 1 | [Stripe MCP Server](https://mcp.stripe.com) | `mcp` | **35.0/100** | `mcp_handshake_fail` · HTTP `400` (`-32022`) | — | Rejects `protocolVersion: "2024-11-05"` (`Unsupported/unrecognized protocol version`). Upgrade MCP client `initialize` handshake to `2025-03-26`+. |
| 2 | [Vercel MCP Server](https://mcp.vercel.com/mcp) | `mcp` | **35.0/100** | `mcp_handshake_fail` · HTTP `404` HTML | — | Doc/path drift: many guides list `/mcp`, which returns a Next.js 404 HTML page. Connect to root `https://mcp.vercel.com/` instead. |
| 3 | [Semgrep Security MCP](https://mcp.semgrep.ai/sse) | `mcp` | **35.0/100** | `mcp_handshake_fail` · HTTP `404` | `provider:aws-cloudfront` | Legacy `/sse` endpoint returns `Not Found`. Switch to Semgrep's updated Streamable HTTP transport or local stdio MCP. |
| 4 | [Asana MCP Server](https://mcp.asana.com/sse) | `mcp` | **35.0/100** | `mcp_handshake_fail` · HTTP `410` | `provider:aws-cloudfront` | Asana MCP v1 `/sse` was permanently sunset on `2026-11-17`. Reconnect to v2 Streamable HTTP at `https://mcp.asana.com/v2/mcp`. |
| 5 | [Cloudflare Workers Bindings MCP](https://bindings.mcp.cloudflare.com/sse) | `mcp` | **35.0/100** | `mcp_handshake_fail` · HTTP `410` | `provider:cloudflare` | Legacy `/sse` retired (`This MCP URL has moved to /mcp`). Migrate to `https://bindings.mcp.cloudflare.com/mcp` or unified `https://mcp.cloudflare.com/mcp`. |
| 6 | [Cloudflare Observability MCP](https://observability.mcp.cloudflare.com/sse) | `mcp` | **35.0/100** | `mcp_handshake_fail` · HTTP `410` | `provider:cloudflare` | Legacy `/sse` retired (clustered with Bindings under `provider:cloudflare`). Migrate to `https://observability.mcp.cloudflare.com/mcp` or `https://mcp.cloudflare.com/mcp`. |
| 7 | [xpay x402 Facilitator](https://facilitator.xpay.sh/supported) | `x402` | **30.0/100** | `http_5xx` · HTTP `503` | — | Live `503 Service Unavailable` outage on Base keyless facilitator. Failover to `facilitator.payai.network` or `facilitator.ultravioletadao.xyz`. |
| 8 | [Cascade x402 Facilitator](https://facilitator.cascade.fyi/supported) | `x402` | **30.0/100** | `http_5xx` · Unreachable (`fetch failed`) | — | Listed Base facilitator failed DNS/TCP handshake. Route Base EIP-3009 settlements to `facilitator.payai.network` or `x402.dexter.cash`. |
| 9 | [OpenMesh Discovery MCP](https://api.openmesh.dev/mcp) | `mcp` | **30.0/100** | `http_5xx` · Unreachable (`fetch failed`) | — | Public directory entry unreachable; drop from static agent tool registries until liveness recovers. |
| 10 | [LLM.txt Analysis MCP](https://mcp.llmtxt.dev/sse) | `mcp` | **30.0/100** | `http_5xx` · Unreachable (`fetch failed`) | — | Public directory entry unreachable; fall back to direct `llms.txt` HTTP fetch. |
| 11 | [Shopify Shop Pay Edge](https://shop.app/api/health) | `checkout` | **20.0/100** | `http_4xx` · HTTP `410` (`api_gone`) | `provider:google` | Endpoint permanently removed (`This API has been removed`). Remove stale health checks from agent preflight lists. |
| 12 | [Mollie Payments API](https://api.mollie.com/v2/methods) | `checkout` | **20.0/100** | `http_4xx` · HTTP `400` | `provider:google` | Non-standard auth behavior: returns `400 Bad Request` (`Invalid Authorization header`) instead of `401` when header is absent, breaking standard 401-triggered token-refresh middleware. Pre-attach `Authorization: Bearer <key>` before calling. |

*Additional real frictions detected beyond Top 12:*
- **#13 [GitHub REST API](https://api.github.com/zen)** (`ai_api`, `20.0/100`, HTTP `403`): unauthenticated requests from shared cloud egress IPs immediately hit GitHub's IP rate limit — always pass a `GITHUB_TOKEN` Bearer header even for public reads.
- **#14 [GitMCP Docs Server](https://gitmcp.io/docs)** (`mcp`, `15.0/100`, `timeout`): exceeded strict 10s abort timeout (`10,026 ms`) — enforce short client timeouts and fallback to `mcp.context7.com/mcp` or `mcp.deepwiki.com/mcp`.

---

## Key Takeaways & Actionable Workarounds

1. **The Great MCP `/sse` → `/mcp` Sunset Wave**: 4 of the top 6 failures (`Asana`, `Cloudflare Bindings`, `Cloudflare Observability`, `Semgrep`) stem from agents and popular MCP directories still pointing at legacy `/sse` endpoints now returning `410 Gone` or `404`.
   - **Workaround**: Automatically rewrite or fallback `/sse` → `/mcp` (Streamable HTTP) on `410` responses, and parse `url` / `v2_endpoint` hints from JSON error payloads.
2. **MCP `protocolVersion` Handshake Drift**: `https://mcp.stripe.com` explicitly rejects `2024-11-05` with JSON-RPC `-32022`.
   - **Workaround**: Default agent MCP clients to the latest ratified Streamable HTTP protocol version (`2025-03-26` or newer) with graceful version negotiation.
3. **x402 Keyless Facilitator Fragility**: Out of 14 keyless x402 endpoints probed, `2` were down (`facilitator.xpay.sh` returning `503` and `facilitator.cascade.fyi` unreachable), while `12` (`PayAI`, `Ultravioleta DAO`, `Dexter`, `GoPlausible`, `Polygon Labs`, `OpenFacilitator`, `Pieverse`, `Celo`, `Tempo`, `x402.org`) were healthy.
   - **Workaround**: Never hardcode a single Base x402 facilitator — maintain a live failover list ordered by Pheromone-Net friction score.

---

## Auth Required (Expected 401/403 — Healthy)

The following **57** endpoints returned their expected unauthenticated `401`/`403` cleanly (no WAF challenge, no `5xx`, no timeout) and are excluded from the friction ranking:

### MCP (26)
- [Apify Scraping MCP](https://mcp.apify.com) · [Atlassian Rovo MCP](https://mcp.atlassian.com/v2/mcp) · [Box Remote MCP](https://mcp.box.com) · [Buildkite MCP Server](https://mcp.buildkite.com/mcp) · [Canva Remote MCP](https://mcp.canva.com/mcp) · [Cloudflare API MCP](https://mcp.cloudflare.com/mcp) · [Cloudflare Browser Rendering MCP](https://browser.mcp.cloudflare.com/mcp) · [Figma Remote MCP](https://mcp.figma.com/mcp) · [GitHub Remote MCP](https://api.githubcopilot.com/mcp/) · [HubSpot CRM MCP](https://app.hubspot.com/mcp/v1/http) · [Intercom MCP Server](https://mcp.intercom.com/sse) · [Jam.dev Debugging MCP](https://mcp.jam.dev/mcp) · [Linear MCP Server](https://mcp.linear.app/mcp) · [Neon Postgres MCP](https://mcp.neon.tech/mcp) · [Netlify Remote MCP](https://netlify-mcp.netlify.app/mcp) · [Notion MCP Server](https://mcp.notion.com/mcp) · [PayPal Remote MCP](https://mcp.paypal.com/sse) · [Plaid Remote MCP](https://api.dashboard.plaid.com/mcp/sse) · [Prisma Postgres MCP](https://mcp.prisma.io/mcp) · [Sentry MCP Server](https://mcp.sentry.dev/mcp) · [Square Payments MCP](https://mcp.squareup.com/sse) · [Supabase MCP Server](https://mcp.supabase.com/mcp) · [Webflow CMS MCP](https://mcp.webflow.com/sse) · [Wix CMS MCP](https://mcp.wix.com/sse) · [Zapier Remote MCP](https://mcp.zapier.com/api/mcp/mcp) · [monday.com MCP Server](https://mcp.monday.com/sse)

### AI API (17)
- [Anthropic API (Models)](https://api.anthropic.com/v1/models) · [AssemblyAI Transcript API](https://api.assemblyai.com/v2/transcript) · [Cerebras Inference API](https://api.cerebras.ai/v1/models) · [Cohere API](https://api.cohere.com/v1/models) · [DeepSeek API](https://api.deepseek.com/v1/models) · [Deepgram Speech API](https://api.deepgram.com/v1/projects) · [Fireworks AI API](https://api.fireworks.ai/inference/v1/models) · [Google Gemini API](https://generativelanguage.googleapis.com/v1beta/models) · [Groq Inference API](https://api.groq.com/openai/v1/models) · [Mistral AI API](https://api.mistral.ai/v1/models) · [OpenAI API (Models)](https://api.openai.com/v1/models) · [Perplexity API](https://api.perplexity.ai/chat/completions) · [Replicate API](https://api.replicate.com/v1/models) · [Stability AI API](https://api.stability.ai/v1/engines/list) · [Tavily Search API](https://api.tavily.com/search) · [Together AI API](https://api.together.xyz/v1/models) · [xAI Grok API](https://api.x.ai/v1/models)

### Checkout (12)
- [Adyen Checkout API](https://checkout-test.adyen.com/v71/paymentMethods) · [Checkout.com Payments API](https://api.sandbox.checkout.com/payments) · [Dodo Payments API](https://live.dodopayments.com/payments) · [Gumroad Checkout API](https://api.gumroad.com/v2/products) · [Lemon Squeezy Checkout API](https://api.lemonsqueezy.com/v1/checkouts) · [Paddle Billing API](https://api.paddle.com/transactions) · [PayPal Checkout OAuth](https://api-m.paypal.com/v1/oauth2/token) · [Polar.sh Commerce API](https://api.polar.sh/v1/products/) · [Razorpay Orders API](https://api.razorpay.com/v1/orders) · [Square Commerce API](https://connect.squareup.com/v2/locations) · [Stripe Checkout API](https://api.stripe.com/v1/checkout/sessions) · [Wise Payments API](https://api.wise.com/v1/profiles)

### x402 (2)
- [Coinbase CDP x402 Facilitator](https://api.cdp.coinbase.com/platform/v2/x402/supported) · [OpenZeppelin Stellar x402 Facilitator](https://channels.openzeppelin.com/x402/supported)

---
_Generated by **Pheromone-Net** — stigmergic failure oracle for AI agents (`data/seeds.json`: 110 endpoints, half-life evaporation: 12h)._
