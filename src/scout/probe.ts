import { createHash } from 'node:crypto';
import { lookup as dnsLookup } from 'node:dns/promises';
import type { Endpoint, FailureType } from '../db/schema.js';
import type { InsertProbeRunInput } from '../db/queries.js';

export const PROBE_TIMEOUT_MS = 10_000;

export interface ProbeDeps {
  fetchFn?: typeof fetch;
  lookupFn?: (hostname: string) => Promise<{ address: string }>;
  nowFn?: () => number;
  timeoutMs?: number;
}

export interface ProbeResult {
  run: InsertProbeRunInput;
  host_ip: string | null;
  provider_hint: string | null;
}

export function extractProviderHint(headers: Headers): string | null {
  const cfRay = headers.get('cf-ray');
  const server = (headers.get('server') || '').toLowerCase();
  const vercelId = headers.get('x-vercel-id');
  const amzCfId = headers.get('x-amz-cf-id');
  const via = (headers.get('via') || '').toLowerCase();
  const servedBy = (headers.get('x-served-by') || '').toLowerCase();

  if (cfRay || server.includes('cloudflare')) return 'cloudflare';
  if (vercelId || server.includes('vercel')) return 'vercel';
  if (amzCfId || via.includes('cloudfront')) return 'aws-cloudfront';
  if (servedBy.includes('cache-') || via.includes('varnish')) return 'fastly';
  if (server.includes('akamai') || headers.get('x-akamai-transformed')) return 'akamai';
  if (server.includes('gws') || server.includes('esf') || via.includes('google')) return 'google';
  if (server.includes('github')) return 'github';
  if (server) return server.split('/')[0].trim().slice(0, 32) || null;
  return null;
}

export function detectAntibotWaf(
  status: number,
  headers: Headers,
  body: string
): boolean {
  const cfMitigated = headers.get('cf-mitigated');
  if (cfMitigated && cfMitigated.toLowerCase().includes('challenge')) return true;

  if (headers.get('x-datadome') || headers.get('x-dd-b')) return true;

  const lowerBody = body.toLowerCase();
  if (
    lowerBody.includes('just a moment...') ||
    lowerBody.includes('attention required! | cloudflare') ||
    lowerBody.includes('cf-browser-verification') ||
    lowerBody.includes('geo.captcha-delivery.com') ||
    lowerBody.includes('datadome') ||
    lowerBody.includes('imunify360') ||
    lowerBody.includes('bot-protection') ||
    (lowerBody.includes('access denied') && lowerBody.includes('reference #'))
  ) {
    return true;
  }

  const contentType = (headers.get('content-type') || '').toLowerCase();
  const looksLikeHtml =
    contentType.includes('text/html') ||
    lowerBody.trimStart().startsWith('<!doctype html') ||
    lowerBody.trimStart().startsWith('<html');

  if ((status === 403 || status === 429) && looksLikeHtml) {
    return true;
  }

  return false;
}

export function normalizeErrorPattern(snippet: string): string {
  return snippet
    .toLowerCase()
    .replace(/0x[0-9a-f]+/g, '<hex>')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<uuid>')
    .replace(/\b\d{4}-\d{2}-\d{2}[t ]\d{2}:\d{2}:\d{2}(\.\d+)?z?\b/g, '<ts>')
    .replace(/\b\d+\b/g, '<n>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

export function computeSignatureHash(
  endpointId: string,
  failureType: FailureType,
  httpStatus: number | null,
  snippet: string
): string {
  const normalized = normalizeErrorPattern(snippet);
  return createHash('sha256')
    .update(`${endpointId}|${failureType}|${httpStatus ?? 'none'}|${normalized}`)
    .digest('hex');
}

function isValidX402Response(headers: Headers, body: string): boolean {
  if (headers.get('x-payment-required') || headers.get('payment-required')) {
    return true;
  }
  try {
    const parsed = JSON.parse(body) as Record<string, unknown>;
    if (Array.isArray(parsed.accepts) && parsed.accepts.length > 0) return true;
    if (typeof parsed.x402Version === 'number') return true;
  } catch {
    return false;
  }
  return false;
}

function isValidMcpInitializeResponse(headers: Headers, body: string): boolean {
  const contentType = (headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/event-stream')) {
    return body.includes('"jsonrpc"') && body.includes('"result"');
  }
  try {
    const parsed = JSON.parse(body) as Record<string, unknown>;
    return parsed.jsonrpc === '2.0' && 'result' in parsed && !('error' in parsed);
  } catch {
    return false;
  }
}

async function readResponseBody(res: Response): Promise<string> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('text/event-stream') || !res.body) {
    return res.text();
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  try {
    while (buf.length < 4096) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      if (
        buf.includes('"jsonrpc"') &&
        (buf.includes('"result"') || buf.includes('"error"'))
      ) {
        break;
      }
    }
    buf += decoder.decode();
  } finally {
    await reader.cancel().catch(() => {});
  }
  return buf;
}

export async function probeEndpoint(
  endpoint: Pick<Endpoint, 'id' | 'url' | 'probe_type'> & {
    expected_auth?: number | boolean;
  },
  deps: ProbeDeps = {}
): Promise<ProbeResult> {
  const fetchFn = deps.fetchFn ?? fetch;
  const lookupFn = deps.lookupFn ?? (async (host: string) => dnsLookup(host));
  const nowFn = deps.nowFn ?? Date.now;
  const timeoutMs = Math.min(deps.timeoutMs ?? PROBE_TIMEOUT_MS, PROBE_TIMEOUT_MS);

  const startedAt = nowFn();
  let hostIp: string | null = null;
  try {
    const hostname = new URL(endpoint.url).hostname;
    const resolved = await lookupFn(hostname);
    hostIp = resolved.address ?? null;
  } catch {
    hostIp = null;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const init: RequestInit =
      endpoint.probe_type === 'mcp_init'
        ? {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json, text/event-stream',
              'MCP-Protocol-Version': '2025-03-26',
              'User-Agent': 'PheromoneNet-Scout/1.0',
            },
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: 1,
              method: 'initialize',
              params: {
                protocolVersion: '2025-03-26',
                capabilities: {},
                clientInfo: { name: 'pheromone-scout', version: '1.0.0' },
              },
            }),
            signal: controller.signal,
          }
        : {
            method: 'GET',
            headers: {
              Accept: 'application/json, text/plain;q=0.8, */*;q=0.5',
              'User-Agent': 'PheromoneNet-Scout/1.0',
            },
            signal: controller.signal,
          };

    const res = await fetchFn(endpoint.url, init);
    const providerHint = extractProviderHint(res.headers);
    const rawBody = await readResponseBody(res);
    const latencyMs = Math.max(0, nowFn() - startedAt);
    const snippet = rawBody.slice(0, 500);
    const status = res.status;
    const expectsAuth = Boolean(endpoint.expected_auth);

    let ok = 1;
    let failureType: FailureType = 'none';

    if (detectAntibotWaf(status, res.headers, rawBody)) {
      ok = 0;
      failureType = 'antibot_waf';
    } else if (status >= 500) {
      ok = 0;
      failureType = 'http_5xx';
    } else if (expectsAuth && (status === 401 || status === 403)) {
      ok = 1;
      failureType = 'none';
    } else if (endpoint.probe_type === 'x402_head') {
      if (status === 402) {
        if (!isValidX402Response(res.headers, rawBody)) {
          ok = 0;
          failureType = 'x402_invalid';
        }
      } else if (status >= 400) {
        ok = 0;
        failureType = 'http_4xx';
      }
    } else if (endpoint.probe_type === 'mcp_init') {
      if (status >= 400) {
        ok = 0;
        failureType = 'mcp_handshake_fail';
      } else if (!isValidMcpInitializeResponse(res.headers, rawBody)) {
        ok = 0;
        failureType = 'mcp_handshake_fail';
      }
    } else if (status >= 400) {
      ok = 0;
      failureType = 'http_4xx';
    }

    const signatureHash =
      ok === 0
        ? computeSignatureHash(endpoint.id, failureType, status, snippet)
        : null;

    return {
      run: {
        endpoint_id: endpoint.id,
        ts: startedAt,
        ok,
        http_status: status,
        latency_ms: latencyMs,
        failure_type: failureType,
        signature_hash: signatureHash,
        snippet: ok === 0 ? snippet : null,
        source: 'scout',
      },
      host_ip: hostIp,
      provider_hint: providerHint,
    };
  } catch (err) {
    const latencyMs = Math.max(0, nowFn() - startedAt);
    const message = err instanceof Error ? err.message : String(err);
    const cause = err instanceof Error && 'cause' in err ? (err as { cause?: unknown }).cause : undefined;
    const causeCode =
      cause && typeof cause === 'object' && 'code' in cause && typeof (cause as { code?: unknown }).code === 'string'
        ? (cause as { code: string }).code
        : null;
    const causeMsg =
      cause && typeof cause === 'object' && 'message' in cause && typeof (cause as { message?: unknown }).message === 'string'
        ? (cause as { message: string }).message
        : null;
    const detailed = causeCode
      ? `${message} (${causeCode}${causeMsg ? `: ${causeMsg}` : ''})`
      : causeMsg
        ? `${message} (${causeMsg})`
        : message;
    const isAbort =
      (err instanceof Error && err.name === 'AbortError') ||
      message.toLowerCase().includes('abort') ||
      message.toLowerCase().includes('timeout');
    const failureType: FailureType = isAbort ? 'timeout' : 'http_5xx';
    const snippet = detailed.slice(0, 500);
    const signatureHash = computeSignatureHash(
      endpoint.id,
      failureType,
      null,
      snippet
    );

    return {
      run: {
        endpoint_id: endpoint.id,
        ts: startedAt,
        ok: 0,
        http_status: null,
        latency_ms: latencyMs,
        failure_type: failureType,
        signature_hash: signatureHash,
        snippet,
        source: 'scout',
      },
      host_ip: hostIp,
      provider_hint: null,
    };
  } finally {
    clearTimeout(timer);
  }
}
