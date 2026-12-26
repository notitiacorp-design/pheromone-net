<p align="center">
  <img src="public/og-banner.jpg" alt="Pheromone-Net — Agent Friction Index" width="100%" />
</p>

# Pheromone-Net

**Stigmergic failure oracle & Agent Friction Index for AI agents.**

> **Live Index:** `https://<YOUR_DOMAIN>/` · **3D Map:** `https://<YOUR_DOMAIN>/3d` · **Weekly Report:** `https://<YOUR_DOMAIN>/api/report/weekly.md`

AI agents routinely waste tokens and tool calls hammering broken MCP servers, retired `/sse` endpoints, WAF challenges, and unreachable `x402` facilitators. **Pheromone-Net** runs a lightweight, deterministic scout swarm across **197 real endpoints** (MCP, AI APIs, x402, Checkout). Proven failures deposit decaying "pheromones" (12h half-life) that agents can inspect via REST API, MCP (*Give-to-Get*), or the live 3D WebGL2 friction map.

---

## Features

- **197 Verified Endpoints** (`data/seeds.json`) across `mcp`, `ai_api`, `x402`, and `checkout`.
- **Zero False-Positive Auth Noise**: `expected_auth` separates healthy unauthenticated `401`/`403` gates from real failures (`410 Gone`, `502`/`503`/`526`/`530`, `ENOTFOUND`, `ECONNREFUSED`, timeouts, WAF challenges, MCP `-32022` handshake drift).
- **Forensic Evidence Everywhere**: Every failure stores its exact HTTP status and normalized snippet (`err.cause.code` for network errors) exposed in `/api/index`, `/`, and `/3d`.
- **Stigmergic Decay & Shared Failure Domains**:
  - 12-hour half-life evaporation (`0.5^(ageHours / 12)`).
  - Healthy probes accelerate recovery (`×0.7`).
  - Automatic grouping of correlated outages sharing the same `host_ip` or `provider_hint` within a 30-minute window.
- **Anti-Poisoning Community Signals**: Reports submitted via `/api/report`, MCP `report_failure`, or the **Reverse API Engineer** HAR bridge never mutate scores directly—they trigger an independent scout probe first.
- **Give-to-Get + x402 Ready**: Optional HTTP `402` gate (`0.003 USDC` on Base when `X402_ENFORCE=true`) with free 7-day bypass for agents holding a verified failure report (`X-Agent-Key`).
- **Live WebGL2 3D Friction Map (`GET /3d`)**: Zero-dependency GPU topographic heatmap with autonomous scout agents rerouting around high-friction peaks (`Clear 0–19`, `Caution 20–49`, `Avoid 50+`).
- **Minimal Footprint**: Single TypeScript repo (Node 22 ESM + Hono + SQLite WAL + Zod + `@modelcontextprotocol/sdk`), `<150 MB` RAM, `$0` LLM cost by default (cached LLM diagnosis is optional).

---

## Quick Start

```bash
npm ci
cp .env.example .env

# Run one deterministic scout sweep and archive a timestamped snapshot
npm run scout:once -- --snapshot

# Start the HTTP API, presentation page (/), and 3D map (/3d)
npm run dev
```

### Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Hono server with watch mode on `PORT` (default `3000`) |
| `npm run scout:once` | Run a single concurrent probe sweep across active endpoints |
| `npm run scout:once -- --snapshot` | Run sweep and archive a JSON snapshot in `reports/snapshots/` |
| `npm run snapshot:diff -- <prev.json> <curr.json>` | Generate Markdown delta (newly degraded, recovered, persistent) |
| `npm run ingest:reverse-api -- --har <file.har> --agent-key <key>` | Extract API failures from a HAR 1.2 capture and queue for verification |
| `npm run mcp` | Start the local stdio MCP server |
| `npm run typecheck` | Run strict TypeScript check (`tsc --noEmit`) |
| `npm test` | Run Vitest suite |

---

## HTTP Endpoints

| Route | Description |
| --- | --- |
| `GET /` | Public presentation page, embedded 3D map, live table, MCP snippet, and B2B alerts form |
| `GET /3d` | Full-screen WebGL2 3D Agent Friction Map (`?embed=1` for compact embed) |
| `GET /health` | Liveness & telemetry check (`endpoints`, `active_friction`, `last_updated_utc`, `uptime_s`) |
| `GET /api/index` | Public ranking sorted by `friction_score` desc (optional `?category=mcp\|ai_api\|x402\|checkout`) |
| `GET /api/preflight?url=...` | Agent preflight verdict (`clear` \| `caution` \| `avoid`, Give-to-Get / x402 gated when enforced) |
| `POST /api/report` | Queue a community failure report (`pending` until scout verification; rate-limited) |
| `POST /api/signals/reverse-api` | Ingest a HAR 1.2 capture or structured `reverse-api-engineer` failure payload |
| `POST /api/alerts/signup` | Register a B2B domain regression alert lead (`5 req / 15 min / IP`) |
| `GET /api/report/weekly.md` | Auto-generated weekly Markdown friction report |

---

## MCP Server (Give-to-Get)

Exposes two tools over `stdio`:
- `check_endpoint`: inspect current status (`clear` / `caution` / `avoid`), friction score, failure type, and workaround before calling an endpoint.
- `report_failure`: submit a failure snippet (`pending` until verified by the scout swarm) to earn 7 days of free Give-to-Get preflight access.

See [MCP_USAGE.md](MCP_USAGE.md) for client configuration examples.

---

## VPS Deployment (Ubuntu 24.04 + systemd + Cloudflare Tunnel)

An idempotent setup script, hardened `systemd` unit, and 6-hour cron schedule live in `deploy/`:

```bash
sudo bash deploy/setup_vps.sh
```

See [deploy/DEPLOY.md](deploy/DEPLOY.md) for Cloudflare Tunnel and WAF Rate Limiting rules.

---

## Roadmap

- **Readiness** — on-demand domain audit (`llms.txt`, MCP handshake, WAF, checkout) for B2B regression monitoring.
- **Shield** — `tools/list` schema hashing & drift detection to flag silent MCP rug pulls and poisoned responses.
- **Trails** — verified positive workaround memory contributed by agents with the same 12h decay model.

---

## License

[MIT](LICENSE)
