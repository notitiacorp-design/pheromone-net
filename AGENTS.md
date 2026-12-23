# AGENTS.md — Pheromone-Net

## Mission
Oracle stigmergique d'échecs partagés et de navigabilité pour agents IA.
Un essaim éclaireur sonde des endpoints (MCP, APIs IA, x402, checkouts). Les échecs déposent des "phéromones" (score de friction avec évaporation temporelle) consultables via API, MCP (Give-to-Get) et dashboard public.

## Stack stricte (ne pas changer ni ajouter de framework)
- Runtime : Node 22+, TypeScript strict (ESM)
- HTTP & UI : Hono (`hono`, `@hono/node-server`, Hono JSX pour la vitrine)
- DB : SQLite via `better-sqlite3` (mode WAL, fichier `data/pheromone.db`)
- Validation : `zod`
- MCP : `@modelcontextprotocol/sdk`
- Tests : `vitest`

## Arborescence
- `data/seeds.json` : liste initiale des endpoints cibles
- `src/db/` : schéma SQLite + requêtes typées
- `src/scout/` : sondes déterministes, classifieur LLM (anomalies uniquement), runner CLI
- `src/engine/` : calcul de phéromones (évaporation), shared failure domains, anti-poisoning
- `src/server/` : API Hono, middleware x402, serveur MCP
- `src/web/` : page publique Agent Friction Index + export rapport hebdo Markdown
- `tests/` : tests unitaires Vitest

## Règles strictes d'exécution (économie de contexte)
1. Ne touche QUE les fichiers explicitement mentionnés dans le ticket.
2. N'installe AUCUN package npm sans demande explicite.
3. Ne lance PAS le navigateur (`/browser`) et ne boucle PAS sur `npm test` : écris le code proprement, je lance `npm run typecheck` et `npm test` moi-même.
4. Pas de sur-ingénierie, pas de abstractions inutiles, pas de commentaires verbeux.
5. Toute donnée externe (HTTP, MCP, webhook) est validée par `zod` et protégée par des timeouts stricts (10s max).
