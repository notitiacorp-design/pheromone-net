import { describe, expect, it } from 'vitest';
import { openDb } from '../src/db/schema.js';
import { upsertEndpoint, upsertPheromone } from '../src/db/queries.js';
import {
  buildSnapshot,
  diffSnapshots,
  formatSnapshotDiffMarkdown,
} from '../src/engine/snapshot.js';
import { createApiApp } from '../src/server/api.js';
import { createServerApp } from '../src/server/index.js';

describe('Ops guardrails: rate limiting and snapshot diffs', () => {
  it('enforces 429 rate limiting on POST /api/alerts/signup after 5 requests per IP', async () => {
    const db = openDb(':memory:');
    const app = createApiApp(db, { x402: { enforce: false } });

    for (let i = 0; i < 5; i++) {
      const res = await app.request('/api/alerts/signup', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.42',
        },
        body: JSON.stringify({
          email: `user${i}@example.com`,
          domain: 'example.com',
        }),
      });
      expect(res.status).toBe(201);
    }

    const blocked = await app.request('/api/alerts/signup', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': '203.0.113.42',
      },
      body: JSON.stringify({
        email: 'spam@example.com',
        domain: 'example.com',
      }),
    });
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('Retry-After')).toBeTruthy();

    // A different client IP is unaffected
    const otherIp = await app.request('/api/alerts/signup', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': '198.51.100.7',
      },
      body: JSON.stringify({
        email: 'legit@other.com',
        domain: 'other.com',
      }),
    });
    expect(otherIp.status).toBe(201);
    db.close();
  });

  it('computes newly degraded, recovered, and persistent friction between snapshots', () => {
    const db = openDb(':memory:');
    const t1 = Date.parse('2026-12-23T00:00:00Z');
    const t2 = Date.parse('2026-12-30T00:00:00Z');

    upsertEndpoint(db, {
      id: 'ep-recover',
      url: 'https://recover.example.com',
      name: 'Recovering API',
      category: 'x402',
      probe_type: 'x402_head',
    });
    upsertEndpoint(db, {
      id: 'ep-drift',
      url: 'https://drift.example.com',
      name: 'Drifting MCP',
      category: 'mcp',
      probe_type: 'mcp_init',
    });
    upsertEndpoint(db, {
      id: 'ep-stuck',
      url: 'https://stuck.example.com',
      name: 'Stuck API',
      category: 'checkout',
      probe_type: 'http_get',
    });

    upsertPheromone(db, {
      endpoint_id: 'ep-recover',
      friction_score: 30,
      failure_rate_24h: 1,
      last_failure_type: 'http_5xx',
      updated_at: t1,
    });
    upsertPheromone(db, {
      endpoint_id: 'ep-drift',
      friction_score: 0,
      failure_rate_24h: 0,
      updated_at: t1,
    });
    upsertPheromone(db, {
      endpoint_id: 'ep-stuck',
      friction_score: 35,
      failure_rate_24h: 1,
      last_failure_type: 'antibot_waf',
      updated_at: t1,
    });

    const snap1 = buildSnapshot(db, t1);

    // One week later: ep-recover decayed to 0, ep-drift degraded to 35, ep-stuck persisted
    upsertPheromone(db, {
      endpoint_id: 'ep-recover',
      friction_score: 0,
      failure_rate_24h: 0,
      updated_at: t2,
    });
    upsertPheromone(db, {
      endpoint_id: 'ep-drift',
      friction_score: 35,
      failure_rate_24h: 1,
      last_failure_type: 'mcp_handshake_fail',
      updated_at: t2,
    });

    const snap2 = buildSnapshot(db, t2);
    const diff = diffSnapshots(snap1, snap2);

    expect(diff.newly_degraded.map((d) => d.endpoint_id)).toEqual(['ep-drift']);
    expect(diff.recovered.map((r) => r.endpoint_id)).toEqual(['ep-recover']);
    expect(diff.persistent.map((p) => p.endpoint_id)).toEqual(['ep-stuck']);

    const md = formatSnapshotDiffMarkdown(snap1, snap2);
    expect(md).toContain('Newly Degraded');
    expect(md).toContain('Drifting MCP');
    expect(md).toContain('Recovered');
    expect(md).toContain('Recovering API');
    db.close();
  });

  it('serves brand assets (/logo.webp, /icon.jpg, /og-banner.jpg) and renders reskinned HTML', async () => {
    const db = openDb(':memory:');
    const app = createServerApp(db);

    for (const [path, mime] of [
      ['/logo.webp', 'image/webp'],
      ['/icon.jpg', 'image/jpeg'],
      ['/og-banner.jpg', 'image/jpeg'],
    ] as const) {
      const res = await app.request(path);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe(mime);
      const bytes = new Uint8Array(await res.arrayBuffer());
      expect(bytes.byteLength).toBeGreaterThan(1000);
    }

    const pageRes = await app.request('/', {
      headers: {
        Host: 'index.pheromone-net.org',
        'X-Forwarded-Proto': 'https',
      },
    });
    expect(pageRes.status).toBe(200);
    const html = await pageRes.text();
    expect(html).toContain('href="/icon.jpg"');
    expect(html).toContain('src="/icon.jpg"');
    expect(html).toContain('content="https://index.pheromone-net.org/og-banner.jpg"');
    expect(html).toContain('property="og:url" content="https://index.pheromone-net.org/"');
    expect(html).toContain('#43F58C');
    expect(html).toContain('Chakra+Petch');

    const prevBase = process.env.PUBLIC_BASE_URL;
    process.env.PUBLIC_BASE_URL = 'https://pheromone.dev/';
    try {
      const envRes = await app.request('/');
      const envHtml = await envRes.text();
      expect(envHtml).toContain('content="https://pheromone.dev/og-banner.jpg"');
      expect(envHtml).toContain('property="og:url" content="https://pheromone.dev/"');
    } finally {
      if (prevBase === undefined) delete process.env.PUBLIC_BASE_URL;
      else process.env.PUBLIC_BASE_URL = prevBase;
    }

    const terrainRes = await app.request('/3d');
    expect(terrainRes.status).toBe(200);
    const terrainHtml = await terrainRes.text();
    expect(terrainHtml).toContain('id="gl-canvas"');
    expect(terrainHtml).toContain("fetch('/api/index')");

    db.close();
  });
});
