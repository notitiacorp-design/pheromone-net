import { describe, expect, it } from 'vitest';
import { openDb } from '../src/db/schema.js';
import {
  getPendingCommunityReports,
  getPheromoneByEndpointId,
  upsertEndpoint,
} from '../src/db/queries.js';
import {
  extractSignalFromHar,
  ingestReverseApiSignal,
} from '../src/scout/reverse_api_bridge.js';
import { createApiApp } from '../src/server/api.js';

describe('Reverse API Engineer signal bridge', () => {
  const sampleHar = {
    log: {
      entries: [
        {
          request: { method: 'GET', url: 'https://store.steampowered.com/static/logo.png' },
          response: { status: 404, statusText: 'Not Found' },
        },
        {
          request: { method: 'GET', url: 'https://api.steampowered.com/ISteamChartsService/GetMostPlayedGames/v1/' },
          response: {
            status: 200,
            headers: [{ name: 'content-type', value: 'application/json' }],
            content: { mimeType: 'application/json', text: '{"response":{"ranks":[]}}' },
          },
        },
        {
          request: { method: 'GET', url: 'https://target.example.com/api/v2/prices' },
          response: {
            status: 403,
            headers: [
              { name: 'content-type', value: 'text/html' },
              { name: 'cf-mitigated', value: 'challenge' },
            ],
            content: {
              mimeType: 'text/html',
              text: '<!DOCTYPE html><html><title>Just a moment...</title></html>',
            },
          },
        },
        {
          request: { method: 'POST', url: 'https://target.example.com/api/v2/search' },
          response: {
            status: 502,
            statusText: 'Bad Gateway',
            content: { mimeType: 'text/plain', text: 'upstream timeout' },
          },
        },
      ],
    },
  };

  it('extracts API failures from HAR, skips static assets, and classifies WAF', () => {
    const { signal, skippedStatic } = extractSignalFromHar(
      sampleHar,
      'rae-agent-1',
      'target.example.com'
    );

    expect(skippedStatic).toBe(1);
    expect(signal.failures).toHaveLength(2);
    expect(signal.failures[0].failure_type).toBe('antibot_waf');
    expect(signal.failures[1].failure_type).toBe('http_5xx');
  });

  it('queues reports as pending without mutating pheromones directly (anti-poisoning)', () => {
    const db = openDb(':memory:');
    upsertEndpoint(db, {
      id: 'target-prices',
      url: 'https://target.example.com/api/v2/prices',
      name: 'Target Prices API',
      category: 'checkout',
      probe_type: 'http_get',
    });

    const { signal, skippedStatic } = extractSignalFromHar(sampleHar, 'rae-agent-1');
    const summary = ingestReverseApiSignal(db, signal, skippedStatic);

    expect(summary.queued_reports).toBe(2);
    expect(getPendingCommunityReports(db)).toHaveLength(2);
    expect(getPheromoneByEndpointId(db, 'target-prices')).toBeUndefined();
    db.close();
  });

  it('accepts HAR payloads on POST /api/signals/reverse-api', async () => {
    const db = openDb(':memory:');
    const app = createApiApp(db, { x402: { enforce: false } });

    const res = await app.request('/api/signals/reverse-api', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Agent-Key': 'rae-agent-99',
      },
      body: JSON.stringify(sampleHar),
    });

    expect(res.status).toBe(202);
    const body = (await res.json()) as { queued_reports: number; skipped_static: number; status: string };
    expect(body.queued_reports).toBe(2);
    expect(body.skipped_static).toBe(1);
    expect(body.status).toBe('pending');
    expect(getPendingCommunityReports(db)).toHaveLength(2);
    db.close();
  });
});
