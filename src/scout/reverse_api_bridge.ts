import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import type Database from 'better-sqlite3';
import { z } from 'zod';
import { insertCommunityReport } from '../db/queries.js';
import { openDb, type FailureType } from '../db/schema.js';
import { detectAntibotWaf } from './probe.js';

const STATIC_EXT_RE =
  /\.(?:png|jpe?g|gif|webp|svg|ico|css|js|mjs|map|woff2?|ttf|eot|mp4|webm|pdf)(?:\?|$)/i;

export const ReverseApiFailureSchema = z.object({
  url: z.string().url(),
  http_status: z.number().int().min(0).max(599).optional(),
  failure_type: z
    .enum([
      'timeout',
      'http_4xx',
      'http_5xx',
      'antibot_waf',
      'schema_drift',
      'mcp_handshake_fail',
      'x402_invalid',
    ])
    .optional(),
  snippet: z.string().max(500).optional(),
  headers: z.record(z.string(), z.string()).optional(),
});

export const ReverseApiSignalSchema = z.object({
  agent_key: z.string().min(3).max(128),
  source_tool: z.literal('reverse-api-engineer').default('reverse-api-engineer'),
  target_site: z.string().max(255).optional(),
  failures: z.array(ReverseApiFailureSchema).max(200),
});

const HarHeaderSchema = z.object({
  name: z.string(),
  value: z.string(),
});

export const HarFileSchema = z.object({
  log: z.object({
    entries: z.array(
      z.object({
        request: z.object({
          method: z.string(),
          url: z.string().url(),
        }),
        response: z.object({
          status: z.number().int(),
          statusText: z.string().optional(),
          headers: z.array(HarHeaderSchema).optional(),
          content: z
            .object({
              mimeType: z.string().optional(),
              text: z.string().optional(),
            })
            .optional(),
        }),
      })
    ),
  }),
});

export type ReverseApiSignal = z.infer<typeof ReverseApiSignalSchema>;
export type HarFile = z.infer<typeof HarFileSchema>;

export interface IngestSummary {
  queued_reports: number;
  skipped_static: number;
  report_ids: number[];
}

function classifyFailure(
  status: number | undefined,
  headersRecord: Record<string, string> | undefined,
  snippet: string
): Exclude<FailureType, 'none'> {
  if (status === undefined || status === 0) return 'timeout';
  const headers = new Headers(headersRecord ?? {});
  if (detectAntibotWaf(status, headers, snippet)) return 'antibot_waf';
  if (status >= 500) return 'http_5xx';
  if (status === 402) return 'x402_invalid';
  return 'http_4xx';
}

export function extractSignalFromHar(
  harInput: unknown,
  agentKey: string,
  targetSite?: string
): { signal: ReverseApiSignal; skippedStatic: number } {
  const har = HarFileSchema.parse(harInput);
  const failures: z.infer<typeof ReverseApiFailureSchema>[] = [];
  let skippedStatic = 0;

  for (const entry of har.log.entries) {
    const url = entry.request.url;
    if (STATIC_EXT_RE.test(url)) {
      skippedStatic += 1;
      continue;
    }

    const status = entry.response.status;
    const headersObj: Record<string, string> = {};
    for (const h of entry.response.headers ?? []) {
      headersObj[h.name.toLowerCase()] = h.value;
    }
    if (entry.response.content?.mimeType && !headersObj['content-type']) {
      headersObj['content-type'] = entry.response.content.mimeType;
    }

    const rawText = entry.response.content?.text ?? entry.response.statusText ?? '';
    const snippet = rawText.slice(0, 500) || `HTTP ${status} on ${entry.request.method} ${url}`;

    const isWaf = detectAntibotWaf(status, new Headers(headersObj), rawText);
    const isFailed = status === 0 || status >= 400 || isWaf;
    if (!isFailed) continue;

    failures.push({
      url,
      http_status: status,
      failure_type: classifyFailure(status, headersObj, rawText),
      snippet: `[reverse-api-engineer] ${snippet}`.slice(0, 500),
      headers: headersObj,
    });
  }

  return {
    signal: {
      agent_key: agentKey,
      source_tool: 'reverse-api-engineer',
      target_site: targetSite,
      failures: failures.slice(0, 200),
    },
    skippedStatic,
  };
}

export function ingestReverseApiSignal(
  db: Database.Database,
  signalInput: unknown,
  skippedStatic: number = 0
): IngestSummary {
  const signal = ReverseApiSignalSchema.parse(signalInput);
  const reportIds: number[] = [];

  const tx = db.transaction(() => {
    for (const item of signal.failures) {
      const snippet = (
        item.snippet ||
        `[reverse-api-engineer] HTTP ${item.http_status ?? 'timeout'} on ${item.url}`
      ).slice(0, 500);
      const failureType =
        item.failure_type ?? classifyFailure(item.http_status, item.headers, snippet);

      const id = insertCommunityReport(db, {
        agent_key: signal.agent_key,
        endpoint_url: item.url,
        failure_type: failureType,
        snippet,
        status: 'pending',
      });
      reportIds.push(id);
    }
  });
  tx();

  return {
    queued_reports: reportIds.length,
    skipped_static: skippedStatic,
    report_ids: reportIds,
  };
}

function getArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  return idx !== -1 ? process.argv[idx + 1] : undefined;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const harPath = getArg('--har');
  const agentKey = getArg('--agent-key') || process.env.AGENT_KEY || 'reverse-api-local';
  const apiUrl = getArg('--url');
  const targetSite = getArg('--site');

  if (!harPath) {
    console.error(
      'Usage: npm run ingest:reverse-api -- --har <capture.har> [--agent-key <key>] [--url http://localhost:3000] [--site example.com]'
    );
    process.exit(1);
  }

  const rawJson = JSON.parse(readFileSync(harPath, 'utf-8')) as unknown;
  const { signal, skippedStatic } = extractSignalFromHar(rawJson, agentKey, targetSite);

  if (apiUrl) {
    const endpoint = `${apiUrl.replace(/\/+$/, '')}/api/signals/reverse-api`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(signal),
      signal: controller.signal,
    })
      .then(async (res) => {
        const data = await res.json();
        console.log(JSON.stringify({ status: res.status, skipped_static: skippedStatic, ...data }));
      })
      .catch((err) => {
        console.error(err);
        process.exit(1);
      })
      .finally(() => clearTimeout(timer));
  } else {
    const db = openDb();
    const summary = ingestReverseApiSignal(db, signal, skippedStatic);
    console.log(JSON.stringify(summary));
    db.close();
  }
}
