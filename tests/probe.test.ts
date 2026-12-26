import { describe, expect, it, vi } from 'vitest';
import {
  computeSignatureHash,
  extractProviderHint,
  probeEndpoint,
} from '../src/scout/probe.js';

const mockLookup = vi.fn(async () => ({ address: '104.18.1.1' }));

describe('deterministic probes', () => {
  it('succeeds on healthy http_get and extracts host_ip and provider_hint', async () => {
    const fetchFn = vi.fn(
      async () =>
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: {
            'content-type': 'application/json',
            'cf-ray': '8a1b2c3d-CDG',
          },
        })
    ) as unknown as typeof fetch;

    const result = await probeEndpoint(
      { id: 'openai-models', url: 'https://api.openai.com/v1/models', probe_type: 'http_get' },
      { fetchFn, lookupFn: mockLookup, nowFn: () => 1_700_000_000_000 }
    );

    expect(result.run.ok).toBe(1);
    expect(result.run.failure_type).toBe('none');
    expect(result.run.http_status).toBe(200);
    expect(result.run.signature_hash).toBeNull();
    expect(result.host_ip).toBe('104.18.1.1');
    expect(result.provider_hint).toBe('cloudflare');
  });

  it('detects Cloudflare / WAF challenge on 403 HTML response', async () => {
    const fetchFn = vi.fn(
      async () =>
        new Response('<!DOCTYPE html><html><title>Just a moment...</title></html>', {
          status: 403,
          headers: {
            'content-type': 'text/html',
            'cf-mitigated': 'challenge',
            'cf-ray': 'abc123-FRA',
          },
        })
    ) as unknown as typeof fetch;

    const result = await probeEndpoint(
      { id: 'waf-ep', url: 'https://protected.example.com/api', probe_type: 'http_get' },
      { fetchFn, lookupFn: mockLookup, nowFn: () => 1_700_000_000_000 }
    );

    expect(result.run.ok).toBe(0);
    expect(result.run.failure_type).toBe('antibot_waf');
    expect(result.run.signature_hash).toBeTruthy();
  });

  it('validates MCP JSON-RPC initialize handshake', async () => {
    const okFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            result: { protocolVersion: '2024-11-05', capabilities: {} },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
    ) as unknown as typeof fetch;

    const okRes = await probeEndpoint(
      { id: 'mcp-1', url: 'https://mcp.example.com/mcp', probe_type: 'mcp_init' },
      { fetchFn: okFetch, lookupFn: mockLookup }
    );
    expect(okRes.run.ok).toBe(1);

    const badFetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32600, message: 'Bad' } }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
    ) as unknown as typeof fetch;

    const badRes = await probeEndpoint(
      { id: 'mcp-1', url: 'https://mcp.example.com/mcp', probe_type: 'mcp_init' },
      { fetchFn: badFetch, lookupFn: mockLookup }
    );
    expect(badRes.run.ok).toBe(0);
    expect(badRes.run.failure_type).toBe('mcp_handshake_fail');
  });

  it('validates x402 402 responses and flags invalid 402 payloads', async () => {
    const valid402 = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ x402Version: 1, accepts: [{ network: 'base', maxAmountRequired: '3000' }] }),
          { status: 402, headers: { 'content-type': 'application/json' } }
        )
    ) as unknown as typeof fetch;

    const okRes = await probeEndpoint(
      { id: 'x402-1', url: 'https://x402.example.com/pay', probe_type: 'x402_head' },
      { fetchFn: valid402, lookupFn: mockLookup }
    );
    expect(okRes.run.ok).toBe(1);

    const broken402 = vi.fn(
      async () =>
        new Response('Payment required but no JSON', {
          status: 402,
          headers: { 'content-type': 'text/plain' },
        })
    ) as unknown as typeof fetch;

    const badRes = await probeEndpoint(
      { id: 'x402-1', url: 'https://x402.example.com/pay', probe_type: 'x402_head' },
      { fetchFn: broken402, lookupFn: mockLookup }
    );
    expect(badRes.run.ok).toBe(0);
    expect(badRes.run.failure_type).toBe('x402_invalid');
  });

  it('handles timeouts via AbortController deterministically', async () => {
    const abortFetch = vi.fn(async () => {
      const err = new Error('The operation was aborted');
      err.name = 'AbortError';
      throw err;
    }) as unknown as typeof fetch;

    const result = await probeEndpoint(
      { id: 'slow-ep', url: 'https://slow.example.com', probe_type: 'http_get' },
      { fetchFn: abortFetch, lookupFn: mockLookup }
    );
    expect(result.run.ok).toBe(0);
    expect(result.run.failure_type).toBe('timeout');
  });

  it('produces stable signature hashes across variable IDs/timestamps', () => {
    const h1 = computeSignatureHash(
      'ep-1',
      'http_5xx',
      502,
      'Error 502 request 550e8400-e29b-41d4-a716-446655440000 at 2026-12-23T12:00:00Z'
    );
    const h2 = computeSignatureHash(
      'ep-1',
      'http_5xx',
      502,
      'Error 502 request 11111111-2222-3333-4444-555555555555 at 2026-12-23T14:30:00Z'
    );
    expect(h1).toBe(h2);
    expect(extractProviderHint(new Headers({ 'x-vercel-id': 'cdg1::abc' }))).toBe('vercel');
    expect(extractProviderHint(new Headers({ 'x-amz-cf-id': 'xyz' }))).toBe('aws-cloudfront');
  });

  it('treats non-WAF 401/403 as healthy when expected_auth is true, but still flags WAF and 5xx', async () => {
    const json401 = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: { 'content-type': 'application/json' },
        })
    ) as unknown as typeof fetch;

    const okRes = await probeEndpoint(
      {
        id: 'openai-models',
        url: 'https://api.openai.com/v1/models',
        probe_type: 'http_get',
        expected_auth: 1,
      },
      { fetchFn: json401, lookupFn: mockLookup }
    );
    expect(okRes.run.ok).toBe(1);
    expect(okRes.run.http_status).toBe(401);
    expect(okRes.run.failure_type).toBe('none');

    const waf403 = vi.fn(
      async () =>
        new Response('<!DOCTYPE html><html><title>Just a moment...</title></html>', {
          status: 403,
          headers: { 'content-type': 'text/html', 'cf-mitigated': 'challenge' },
        })
    ) as unknown as typeof fetch;

    const wafRes = await probeEndpoint(
      {
        id: 'openai-models',
        url: 'https://api.openai.com/v1/models',
        probe_type: 'http_get',
        expected_auth: 1,
      },
      { fetchFn: waf403, lookupFn: mockLookup }
    );
    expect(wafRes.run.ok).toBe(0);
    expect(wafRes.run.failure_type).toBe('antibot_waf');
  });

  it('sends MCP 2025-03-26 header/version, handles open SSE streams, and flags Imunify360 WAF', async () => {
    let seenHeaders: Record<string, string> = {};
    let seenBody = '';
    const openSseFetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      seenHeaders = (init?.headers ?? {}) as Record<string, string>;
      seenBody = String(init?.body ?? '');
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            new TextEncoder().encode(
              'event: message\ndata: {"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2025-03-26","capabilities":{}}}\n\n'
            )
          );
          // Intentionally left open to simulate persistent SSE server
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
      });
    }) as unknown as typeof fetch;

    const sseRes = await probeEndpoint(
      { id: 'mcp-gitmcp-docs', url: 'https://gitmcp.io/docs', probe_type: 'mcp_init' },
      { fetchFn: openSseFetch, lookupFn: mockLookup, timeoutMs: 1000 }
    );
    expect(seenHeaders['MCP-Protocol-Version']).toBe('2025-03-26');
    expect(JSON.parse(seenBody).params.protocolVersion).toBe('2025-03-26');
    expect(sseRes.run.ok).toBe(1);
    expect(sseRes.run.failure_type).toBe('none');

    const imunifyFetch = vi.fn(
      async () =>
        new Response(
          '{ "message": "Access denied by Imunify360 bot-protection. IPs used for automation should be whitelisted" }',
          { status: 403, headers: { 'content-type': 'application/json' } }
        )
    ) as unknown as typeof fetch;

    const wafRes = await probeEndpoint(
      { id: 'mcp-agentbit', url: 'https://agentbit.app/mcp', probe_type: 'mcp_init' },
      { fetchFn: imunifyFetch, lookupFn: mockLookup }
    );
    expect(wafRes.run.ok).toBe(0);
    expect(wafRes.run.failure_type).toBe('antibot_waf');
  });
});
