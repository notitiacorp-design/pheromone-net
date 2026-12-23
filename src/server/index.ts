import { serve } from '@hono/node-server';
import { pathToFileURL } from 'node:url';
import type Database from 'better-sqlite3';
import { getActiveEndpoints, getPheromoneIndex } from '../db/queries.js';
import { openDb } from '../db/schema.js';
import { seedEndpoints } from '../db/seed.js';
import { createApiApp } from './api.js';
import { renderAgentFrictionIndex } from '../web/index.js';

export function createServerApp(db: Database.Database) {
  const app = createApiApp(db);

  app.get('/', (c) => {
    const entries = getPheromoneIndex(db);
    return c.html(renderAgentFrictionIndex(entries));
  });

  return app;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = openDb();
  if (getActiveEndpoints(db).length === 0) {
    seedEndpoints(db);
  }

  const app = createServerApp(db);
  const port = Number(process.env.PORT || 3000);

  serve({ fetch: app.fetch, port }, (info) => {
    console.log(
      JSON.stringify({
        service: 'pheromone-net',
        port: info.port,
        x402_enforce: process.env.X402_ENFORCE === 'true',
      })
    );
  });
}
