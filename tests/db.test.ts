import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { openDb } from '../src/db/schema.js';
import {
  getActiveEndpoints,
  getB2bLeads,
  getDiagnosis,
  getEndpointByUrl,
  getPendingCommunityReports,
  getPheromoneByEndpointId,
  getPheromoneIndex,
  getRecentProbeRuns,
  hasVerifiedReportSince,
  insertB2bLead,
  insertCommunityReport,
  insertProbeRun,
  updateCommunityReportStatus,
  upsertDiagnosis,
  upsertEndpoint,
  upsertPheromone,
} from '../src/db/queries.js';
import { seedEndpoints } from '../src/db/seed.js';

describe('SQLite schema and CRUD queries', () => {
  it('initializes schema idempotently and supports full CRUD', () => {
    const db = openDb(':memory:');

    upsertEndpoint(db, {
      id: 'ep-1',
      url: 'https://api.example.com/v1',
      name: 'Example API',
      category: 'ai_api',
      probe_type: 'http_get',
      host_ip: '1.2.3.4',
      provider_hint: 'cloudflare',
    });

    const active = getActiveEndpoints(db);
    expect(active).toHaveLength(1);
    expect(getEndpointByUrl(db, 'https://api.example.com/v1')?.id).toBe('ep-1');

    const now = Date.now();
    const runId = insertProbeRun(db, {
      endpoint_id: 'ep-1',
      ts: now - 1000,
      ok: 0,
      http_status: 403,
      latency_ms: 142,
      failure_type: 'antibot_waf',
      signature_hash: 'sig-abc',
      snippet: 'Just a moment...'.repeat(40),
      source: 'scout',
    });
    expect(runId).toBeGreaterThan(0);

    const recent = getRecentProbeRuns(db, 'ep-1', 72, now);
    expect(recent).toHaveLength(1);
    expect(recent[0].snippet?.length).toBeLessThanOrEqual(500);

    upsertDiagnosis(db, {
      signature_hash: 'sig-abc',
      root_cause: 'Cloudflare managed challenge triggered',
      workaround: 'Use official API endpoint with API key header',
      severity: 'high',
      created_at: now,
    });
    const diag = getDiagnosis(db, 'sig-abc');
    expect(diag?.severity).toBe('high');

    upsertPheromone(db, {
      endpoint_id: 'ep-1',
      friction_score: 42.5,
      failure_rate_24h: 0.5,
      last_failure_type: 'antibot_waf',
      last_workaround: diag?.workaround ?? null,
      shared_domain_group: 'provider:cloudflare',
      updated_at: now,
    });
    expect(getPheromoneByEndpointId(db, 'ep-1')?.friction_score).toBe(42.5);
    expect(getPheromoneIndex(db, 'ai_api')).toHaveLength(1);
    expect(getPheromoneIndex(db, 'mcp')).toHaveLength(0);

    const reportId = insertCommunityReport(db, {
      agent_key: 'agent-007',
      endpoint_url: 'https://api.example.com/v1',
      failure_type: 'antibot_waf',
      snippet: 'cf-mitigated challenge',
      created_at: now,
    });
    expect(getPendingCommunityReports(db)).toHaveLength(1);
    expect(hasVerifiedReportSince(db, 'agent-007', now - 86_400_000)).toBe(false);

    updateCommunityReportStatus(db, reportId, 'verified');
    expect(getPendingCommunityReports(db)).toHaveLength(0);
    expect(hasVerifiedReportSince(db, 'agent-007', now - 86_400_000)).toBe(true);

    const leadId = insertB2bLead(db, {
      email: 'ops@example.com',
      domain: 'api.example.com',
      created_at: now,
    });
    expect(leadId).toBeGreaterThan(0);
    expect(getB2bLeads(db)).toHaveLength(1);

    db.close();
  });

  it('loads 100+ seed endpoints from data/seeds.json', () => {
    const db = openDb(':memory:');
    const count = seedEndpoints(db, resolve(process.cwd(), 'data/seeds.json'));
    expect(count).toBeGreaterThanOrEqual(100);
    expect(getActiveEndpoints(db)).toHaveLength(count);
    db.close();
  });
});
