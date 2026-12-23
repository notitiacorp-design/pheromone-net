import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type Database from 'better-sqlite3';
import { z } from 'zod';
import { upsertEndpoint } from './queries.js';
import { openDb } from './schema.js';

const SeedEndpointSchema = z.object({
  id: z.string().min(1),
  url: z.string().url(),
  name: z.string().min(1),
  category: z.enum(['mcp', 'ai_api', 'x402', 'checkout']),
  probe_type: z.enum(['http_get', 'mcp_init', 'x402_head']),
  expected_auth: z.boolean().optional().default(false),
});

const SeedsFileSchema = z.array(SeedEndpointSchema);

export function seedEndpoints(
  db: Database.Database,
  seedsPath: string = resolve(process.cwd(), 'data/seeds.json')
): number {
  const raw = readFileSync(seedsPath, 'utf-8');
  const seeds = SeedsFileSchema.parse(JSON.parse(raw));

  const tx = db.transaction(() => {
    for (const ep of seeds) {
      upsertEndpoint(db, {
        ...ep,
        expected_auth: ep.expected_auth ? 1 : 0,
      });
    }
  });
  tx();

  return seeds.length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = openDb();
  const count = seedEndpoints(db);
  console.log(JSON.stringify({ seeded: count }));
  db.close();
}
