import { describe, expect, it } from 'vitest';
import { openDb } from '../src/db/schema.js';
import {
  insertCommunityReport,
  upsertEndpoint,
  upsertPheromone,
} from '../src/db/queries.js';
import { createApiApp } from '../src/server/api.js';

describe('Hono API and x402 Give-to-Get gate', () => {
  function setupDb() {
    const db = openDb(':memory:');
    upsertEndpoint(db, {
      id: 'ep-1',
      url: 'https://api.example.com/v1',
      name: 'Example API',
      category: 'ai_api',
      probe_type: 'http_get',
    });
    upsertPheromone(db, {
      endpoint_id: 'ep-1',
      friction_score: 62.5,
      failure_rate_24h: 0.75,
      last_failure_type: 'antibot_waf',
      last_workaround: 'Use official API key header',
      shared_domain_group: 'provider:cloudflare',
      updated_at: Date.now(),
    });
    return db;
  }

  it('returns sorted public index and filters by category', async () => {
    const db = setupDb();
    const app = createApiApp(db, { x402: { enforce: false } });

    const res = await app.request('/api/index?category=ai_api');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { count: number; items: Array<{ friction_score: number }> };
    expect(body.count).toBe(1);
    expect(body.items[0].friction_score).toBe(62.5);

    const emptyRes = await app.request('/api/index?category=mcp');
    const emptyBody = (await emptyRes.json()) as { count: number };
    expect(emptyBody.count).toBe(0);

    db.close();
  });

  it('enforces x402 402 Payment Required unless Give-to-Get agent key is verified', async () => {
    const db = setupDb();
    insertCommunityReport(db, {
      agent_key: 'good-agent-key',
      endpoint_url: 'https://api.example.com/v1',
      failure_type: 'antibot_waf',
      snippet: 'cf-mitigated',
      status: 'verified',
      created_at: Date.now() - 3_600_000,
    });

    const app = createApiApp(db, {
      x402: { enforce: true, payTo: '0x1234567890abcdef1234567890abcdef12345678' },
    });

    // Unpaid and unknown agent -> 402
    const blocked = await app.request(
      '/api/preflight?url=https%3A%2F%2Fapi.example.com%2Fv1'
    );
    expect(blocked.status).toBe(402);
    const x402Body = (await blocked.json()) as {
      x402Version: number;
      accepts: Array<{ amount: string; network: string }>;
    };
    expect(x402Body.x402Version).toBe(1);
    expect(x402Body.accepts[0].amount).toBe('0.003');
    expect(x402Body.accepts[0].network).toBe('base');

    // Verified Give-to-Get agent -> 200
    const allowed = await app.request(
      '/api/preflight?url=https%3A%2F%2Fapi.example.com%2Fv1',
      { headers: { 'X-Agent-Key': 'good-agent-key' } }
    );
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get('X-Pheromone-Access')).toBe('give-to-get');
    const preflight = (await allowed.json()) as {
      status: string;
      friction_score: number;
      workaround: string;
    };
    expect(preflight.status).toBe('avoid');
    expect(preflight.friction_score).toBe(62.5);
    expect(preflight.workaround).toBe('Use official API key header');

    db.close();
  });

  it('allows free preview when X402_ENFORCE is false', async () => {
    const db = setupDb();
    const app = createApiApp(db, { x402: { enforce: false } });

    const res = await app.request(
      '/api/preflight?url=https%3A%2F%2Fapi.example.com%2Fv1'
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('X-Pheromone-Mode')).toBe('free-preview');
    db.close();
  });

  it('accepts community reports (202), B2B signups (201), and serves weekly.md', async () => {
    const db = setupDb();
    const app = createApiApp(db, { x402: { enforce: false } });

    const rep = await app.request('/api/report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        agent_key: 'agent-alpha',
        endpoint_url: 'https://api.example.com/v1',
        failure_type: 'timeout',
        snippet: 'Request timed out after 10000ms',
      }),
    });
    expect(rep.status).toBe(202);

    const lead = await app.request('/api/alerts/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'cto@example.com',
        domain: 'api.example.com',
      }),
    });
    expect(lead.status).toBe(201);

    upsertEndpoint(db, {
      id: 'ep-auth',
      url: 'https://auth.example.com/v1',
      name: 'Auth-Gated API',
      category: 'ai_api',
      probe_type: 'http_get',
      expected_auth: 1,
    });

    const weekly = await app.request('/api/report/weekly.md');
    expect(weekly.status).toBe(200);
    const md = await weekly.text();
    expect(md).toContain('# Pheromone-Net — Weekly Agent Friction Report');
    expect(md).toContain('Example API');
    expect(md).toContain('## Auth Required (Expected 401/403 — Healthy)');
    expect(md).toContain('Auth-Gated API');
    db.close();
  });
});
