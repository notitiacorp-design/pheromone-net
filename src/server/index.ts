import { serve } from '@hono/node-server';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type Database from 'better-sqlite3';
import { getActiveEndpoints, getPheromoneIndex } from '../db/queries.js';
import { openDb } from '../db/schema.js';
import { seedEndpoints } from '../db/seed.js';
import { createApiApp } from './api.js';
import { renderAgentFrictionIndex } from '../web/index.js';
import { renderPheromoneTerrain3D } from '../web/terrain3d.js';

const STATIC_ASSETS: Record<string, { file: string; contentType: string }> = {
  '/logo.webp': { file: 'public/logo.webp', contentType: 'image/webp' },
  '/icon.jpg': { file: 'public/icon.jpg', contentType: 'image/jpeg' },
  '/og-banner.jpg': { file: 'public/og-banner.jpg', contentType: 'image/jpeg' },
};

export function createServerApp(db: Database.Database) {
  const app = createApiApp(db);
  const assetCache = new Map<string, Buffer>();

  for (const [route, meta] of Object.entries(STATIC_ASSETS)) {
    app.get(route, (c) => {
      let buf = assetCache.get(route);
      if (!buf) {
        const absPath = resolve(process.cwd(), meta.file);
        if (!existsSync(absPath)) return c.notFound();
        buf = readFileSync(absPath);
        assetCache.set(route, buf);
      }
      return c.body(new Uint8Array(buf), 200, {
        'Content-Type': meta.contentType,
        'Cache-Control': 'public, max-age=86400',
      });
    });
  }

  app.get('/', (c) => {
    const entries = getPheromoneIndex(db);
    let publicBaseUrl = process.env.PUBLIC_BASE_URL?.trim();
    if (!publicBaseUrl) {
      const host = c.req.header('x-forwarded-host') || c.req.header('host');
      const proto = c.req.header('x-forwarded-proto') || new URL(c.req.url).protocol.replace(/:$/, '');
      if (host) {
        publicBaseUrl = `${proto}://${host}`;
      }
    }
    return c.html(renderAgentFrictionIndex(entries, { publicBaseUrl }));
  });

  app.get('/3d', (c) => {
    return c.html(renderPheromoneTerrain3D());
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
