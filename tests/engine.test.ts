import { describe, expect, it, vi } from 'vitest';
import {
  computePheromone,
  detectSharedFailureDomains,
} from '../src/engine/pheromone.js';
import { verifyCommunityReport } from '../src/engine/verify.js';
import type { ProbeResult } from '../src/scout/probe.js';

const HOUR = 3_600_000;

describe('pheromone engine', () => {
  it('applies 12h half-life evaporation accurately at t=0, t=12h, t=24h', () => {
    const t0 = 1_700_000_000_000;
    const runs = [
      { ts: t0, ok: 0, failure_type: 'antibot_waf' as const, signature_hash: 'sig-1' },
    ];

    const at0 = computePheromone(runs, t0);
    expect(at0.friction_score).toBe(35);
    expect(at0.failure_rate_24h).toBe(1);
    expect(at0.last_failure_type).toBe('antibot_waf');

    const at12h = computePheromone(runs, t0 + 12 * HOUR);
    expect(at12h.friction_score).toBe(17.5);

    const at24h = computePheromone(runs, t0 + 24 * HOUR);
    expect(at24h.friction_score).toBe(8.75);
  });

  it('accelerates recovery by factor 0.7 on recent successful probes', () => {
    const t0 = 1_700_000_000_000;
    const runs = [
      { ts: t0, ok: 0, failure_type: 'http_5xx' as const, signature_hash: 'sig-500' },
      { ts: t0, ok: 1, failure_type: 'none' as const, signature_hash: null },
    ];

    const res = computePheromone(runs, t0);
    expect(res.friction_score).toBe(21); // 30 * 0.7
    expect(res.failure_rate_24h).toBe(0.5);
  });

  it('detects shared failure domains across 2+ endpoints within 30 minutes', () => {
    const now = 1_700_000_000_000;
    const groups = detectSharedFailureDomains(
      [
        {
          endpoint: { id: 'ep-a', host_ip: '104.18.1.1', provider_hint: 'cloudflare' },
          runs: [{ ts: now - 5 * 60_000, ok: 0 }],
        },
        {
          endpoint: { id: 'ep-b', host_ip: '104.18.1.2', provider_hint: 'cloudflare' },
          runs: [{ ts: now - 10 * 60_000, ok: 0 }],
        },
        {
          endpoint: { id: 'ep-c', host_ip: '99.99.99.99', provider_hint: 'vercel' },
          runs: [{ ts: now - 5 * 60_000, ok: 0 }],
        },
      ],
      now
    );

    expect(groups['ep-a']).toBe('provider:cloudflare');
    expect(groups['ep-b']).toBe('provider:cloudflare');
    expect(groups['ep-c']).toBeNull();
  });

  it('rejects poisoned community reports when independent scout probe succeeds', async () => {
    const healthyProbe = vi.fn(
      async (): Promise<ProbeResult> => ({
        run: {
          endpoint_id: 'ep-1',
          ts: Date.now(),
          ok: 1,
          http_status: 200,
          latency_ms: 40,
          failure_type: 'none',
          signature_hash: null,
          snippet: null,
          source: 'scout',
        },
        host_ip: '1.1.1.1',
        provider_hint: 'cloudflare',
      })
    );

    const res = await verifyCommunityReport(
      {
        endpoint_url: 'https://api.example.com',
        failure_type: 'http_5xx',
        created_at: Date.now(),
      },
      healthyProbe
    );

    expect(res.status).toBe('rejected');
    expect(res.reason).toBe('not_reproduced');
    expect(healthyProbe).toHaveBeenCalledTimes(1);
  });

  it('verifies community reports when reproduced by scout or matching recent incident', async () => {
    const now = 1_700_000_000_000;
    const probeFn = vi.fn();

    const viaRecent = await verifyCommunityReport(
      {
        endpoint_url: 'https://api.example.com',
        failure_type: 'timeout',
        created_at: now,
      },
      probeFn,
      {
        recentRuns: [{ ts: now - 5 * 60_000, ok: 0, failure_type: 'timeout' }],
        nowMs: now,
      }
    );

    expect(viaRecent.status).toBe('verified');
    expect(viaRecent.reason).toBe('recent_incident');
    expect(probeFn).not.toHaveBeenCalled();
  });
});
