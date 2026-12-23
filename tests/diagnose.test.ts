import { describe, expect, it, vi } from 'vitest';
import { openDb } from '../src/db/schema.js';
import { getDiagnosis, upsertDiagnosis } from '../src/db/queries.js';
import { diagnoseFailure } from '../src/scout/diagnose.js';

describe('LLM anomaly diagnosis', () => {
  it('returns cached diagnosis without calling LLM API', async () => {
    const db = openDb(':memory:');
    upsertDiagnosis(db, {
      signature_hash: 'sig-cached',
      root_cause: 'Cached root cause',
      workaround: 'Cached workaround',
      severity: 'medium',
      created_at: 1000,
    });

    const fetchFn = vi.fn() as unknown as typeof fetch;
    const res = await diagnoseFailure(
      db,
      {
        endpoint_id: 'ep-1',
        ok: 0,
        http_status: 502,
        failure_type: 'http_5xx',
        signature_hash: 'sig-cached',
        snippet: 'Bad Gateway',
      },
      { fetchFn, apiKey: 'test-key' }
    );

    expect(res.cached).toBe(true);
    expect(res.llmCalled).toBe(false);
    expect(res.diagnosis.root_cause).toBe('Cached root cause');
    expect(fetchFn).not.toHaveBeenCalled();
    db.close();
  });

  it('calls OpenAI-compatible endpoint, validates JSON via zod, and caches result', async () => {
    const db = openDb(':memory:');
    const fetchFn = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    root_cause: 'Cloudflare Turnstile blocked headless client',
                    workaround: 'Use official REST API with bearer token',
                    severity: 'high',
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
    ) as unknown as typeof fetch;

    const budget = { used: 0, max: 5 };
    const res = await diagnoseFailure(
      db,
      {
        endpoint_id: 'ep-waf',
        ok: 0,
        http_status: 403,
        failure_type: 'antibot_waf',
        signature_hash: 'sig-new',
        snippet: 'Just a moment...',
      },
      { fetchFn, apiKey: 'test-key', budget }
    );

    expect(res.cached).toBe(false);
    expect(res.llmCalled).toBe(true);
    expect(budget.used).toBe(1);
    expect(res.diagnosis.severity).toBe('high');
    expect(getDiagnosis(db, 'sig-new')?.workaround).toBe(
      'Use official REST API with bearer token'
    );
    db.close();
  });

  it('falls back deterministically when LLM_API_KEY is absent or budget is exhausted', async () => {
    const db = openDb(':memory:');
    const fetchFn = vi.fn() as unknown as typeof fetch;

    const noKey = await diagnoseFailure(
      db,
      {
        endpoint_id: 'ep-timeout',
        ok: 0,
        http_status: null,
        failure_type: 'timeout',
        signature_hash: 'sig-timeout',
        snippet: 'AbortError',
      },
      { fetchFn, apiKey: '' }
    );

    expect(noKey.llmCalled).toBe(false);
    expect(noKey.diagnosis.severity).toBe('medium');
    expect(fetchFn).not.toHaveBeenCalled();

    const overBudget = await diagnoseFailure(
      db,
      {
        endpoint_id: 'ep-mcp',
        ok: 0,
        http_status: 500,
        failure_type: 'mcp_handshake_fail',
        signature_hash: 'sig-mcp',
        snippet: 'handshake failed',
      },
      { fetchFn, apiKey: 'test-key', budget: { used: 20, max: 20 } }
    );

    expect(overBudget.llmCalled).toBe(false);
    expect(overBudget.diagnosis.severity).toBe('high');
    db.close();
  });
});
