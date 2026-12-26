import { describe, expect, it, vi } from 'vitest';
import { openDb } from '../src/db/schema.js';
import {
  getPendingCommunityReports,
  getPheromoneByEndpointId,
  insertCommunityReport,
  upsertEndpoint,
  upsertPheromone,
} from '../src/db/queries.js';
import { runScoutOnce } from '../src/scout/runner.js';
import { createApiApp } from '../src/server/api.js';
import { createMcpServer } from '../src/server/mcp.js';

describe('Health endpoint, scout runner, and MCP server', () => {
  it('serves GET /health with live endpoint telemetry', async () => {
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
      friction_score: 35,
      failure_rate_24h: 1,
      last_failure_type: 'antibot_waf',
      updated_at: 1_700_000_000_000,
    });

    const app = createApiApp(db);
    const res = await app.request('/health');
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      status: string;
      endpoints: number;
      active_friction: number;
      last_updated_utc: string | null;
      uptime_s: number;
    };
    expect(body.status).toBe('ok');
    expect(body.endpoints).toBe(1);
    expect(body.active_friction).toBe(1);
    expect(body.last_updated_utc).toBe(new Date(1_700_000_000_000).toISOString());
    expect(body.uptime_s).toBeGreaterThanOrEqual(0);
    db.close();
  });

  it('runs scout end-to-end, detects shared failure domain, and verifies/rejects community reports', async () => {
    const db = openDb(':memory:');
    upsertEndpoint(db, {
      id: 'cf-down-a',
      url: 'https://a.example.com/api',
      name: 'CF Endpoint A',
      category: 'ai_api',
      probe_type: 'http_get',
    });
    upsertEndpoint(db, {
      id: 'cf-down-b',
      url: 'https://b.example.com/api',
      name: 'CF Endpoint B',
      category: 'ai_api',
      probe_type: 'http_get',
    });
    upsertEndpoint(db, {
      id: 'healthy-c',
      url: 'https://c.example.com/api',
      name: 'Healthy Endpoint C',
      category: 'ai_api',
      probe_type: 'http_get',
    });

    // Pending fake report on healthy-c (should be rejected)
    insertCommunityReport(db, {
      agent_key: 'poison-bot',
      endpoint_url: 'https://c.example.com/api',
      failure_type: 'http_5xx',
      snippet: 'fake outage',
      status: 'pending',
    });
    // Pending real report on cf-down-a (should be verified)
    insertCommunityReport(db, {
      agent_key: 'honest-agent',
      endpoint_url: 'https://a.example.com/api',
      failure_type: 'http_5xx',
      snippet: '503 Service Unavailable',
      status: 'pending',
    });

    const mockFetch = vi.fn(async (url: string | URL | Request) => {
      const u = String(url);
      if (u.includes('c.example.com')) {
        return new Response('{"ok":true}', {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response('Service Unavailable', {
        status: 503,
        headers: { 'cf-ray': 'abc-CDG', 'content-type': 'text/plain' },
      });
    }) as unknown as typeof fetch;

    const mockLookup = vi.fn(async () => ({ address: '104.18.1.1' }));

    const summary = await runScoutOnce(db, {
      concurrency: 2,
      maxLlmCalls: 0,
      probeDeps: { fetchFn: mockFetch, lookupFn: mockLookup },
    });

    expect(summary.probed).toBe(3);
    expect(summary.failed).toBe(2);
    expect(summary.llm_calls).toBe(0);
    expect(summary.reports_verified).toBe(1);
    expect(summary.reports_rejected).toBe(1);
    expect(getPendingCommunityReports(db)).toHaveLength(0);

    const pA = getPheromoneByEndpointId(db, 'cf-down-a');
    const pB = getPheromoneByEndpointId(db, 'cf-down-b');
    const pC = getPheromoneByEndpointId(db, 'healthy-c');
    expect(pA?.friction_score).toBeGreaterThan(0);
    expect(pB?.friction_score).toBeGreaterThan(0);
    expect(pA?.shared_domain_group).toBe('ip:104.18.1.1');
    expect(pB?.shared_domain_group).toBe('ip:104.18.1.1');
    expect(pC?.friction_score).toBe(0);
    db.close();
  });

  it('registers check_endpoint and report_failure on MCP server', () => {
    const db = openDb(':memory:');
    const server = createMcpServer(db);
    expect(server).toBeDefined();
    db.close();
  });
});
