# SPEC.md — Pheromone-Net v1

## Modèle de données SQLite
1. `endpoints` :
   - `id` TEXT PK, `url` TEXT UNIQUE, `name` TEXT, `category` TEXT (`mcp` | `ai_api` | `x402` | `checkout`),
   - `probe_type` TEXT (`http_get` | `mcp_init` | `x402_head`), `host_ip` TEXT, `provider_hint` TEXT, `active` INTEGER DEFAULT 1
2. `probe_runs` :
   - `id` INTEGER PK, `endpoint_id` TEXT FK, `ts` INTEGER (epoch ms), `ok` INTEGER (0|1),
   - `http_status` INTEGER, `latency_ms` INTEGER, `failure_type` TEXT (`none` | `timeout` | `http_4xx` | `http_5xx` | `antibot_waf` | `schema_drift` | `mcp_handshake_fail` | `x402_invalid`),
   - `signature_hash` TEXT, `snippet` TEXT (max 500 chars), `source` TEXT (`scout` | `community_verified`)
3. `diagnoses` (cache LLM par `signature_hash` pour ne jamais payer 2x le même bug) :
   - `signature_hash` TEXT PK, `root_cause` TEXT, `workaround` TEXT, `severity` TEXT (`low` | `medium` | `high`), `created_at` INTEGER
4. `pheromones` (état agrégé courant par endpoint) :
   - `endpoint_id` TEXT PK, `friction_score` REAL (0 à 100), `failure_rate_24h` REAL, `last_failure_type` TEXT,
   - `last_workaround` TEXT, `shared_domain_group` TEXT, `updated_at` INTEGER
5. `community_reports` (Give-to-Get + anti-poisoning) :
   - `id` INTEGER PK, `agent_key` TEXT, `endpoint_url` TEXT, `failure_type` TEXT, `snippet` TEXT,
   - `status` TEXT (`pending` | `verified` | `rejected`), `created_at` INTEGER
6. `b2b_leads` :
   - `id` INTEGER PK, `email` TEXT, `domain` TEXT, `created_at` INTEGER

## Formule d'évaporation (Stigmergie)
- Chaque échec dépose un poids (timeout=15, http_4xx=20, http_5xx=30, antibot_waf=35, schema_drift=25, mcp_handshake_fail=35, x402_invalid=30).
- Demi-vie d'évaporation par défaut : 12 heures (`decay = Math.pow(0.5, ageHours / 12)`).
- Chaque sonde réussie récente accélère la récupération (facteur 0.7 sur la friction résiduelle).
- Score borné entre 0 et 100.
