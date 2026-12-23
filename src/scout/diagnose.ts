import type Database from 'better-sqlite3';
import { z } from 'zod';
import { getDiagnosis, upsertDiagnosis } from '../db/queries.js';
import type { Diagnosis, FailureType, ProbeRun, Severity } from '../db/schema.js';

const DiagnosisPayloadSchema = z.object({
  root_cause: z.string().min(1).max(300),
  workaround: z.string().min(1).max(300),
  severity: z.enum(['low', 'medium', 'high']),
});

const OpenAiChatResponseSchema = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({
          content: z.string().nullable().optional(),
        }),
      })
    )
    .min(1),
});

export interface DiagnoseBudget {
  used: number;
  max: number;
}

export interface DiagnoseOptions {
  fetchFn?: typeof fetch;
  budget?: DiagnoseBudget;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  nowMs?: number;
}

export interface DiagnoseResult {
  diagnosis: Diagnosis;
  cached: boolean;
  llmCalled: boolean;
}

const FALLBACK_BY_TYPE: Record<
  FailureType,
  { root_cause: string; workaround: string; severity: Severity }
> = {
  none: {
    root_cause: 'No failure detected',
    workaround: 'Proceed normally',
    severity: 'low',
  },
  timeout: {
    root_cause: 'Endpoint exceeded 10s request timeout',
    workaround: 'Retry with exponential backoff or route to a fallback provider',
    severity: 'medium',
  },
  http_4xx: {
    root_cause: 'Client error or authentication/rate-limit rejection (HTTP 4xx)',
    workaround: 'Verify auth headers, request schema, and rate-limit backoff',
    severity: 'low',
  },
  http_5xx: {
    root_cause: 'Upstream server failure (HTTP 5xx)',
    workaround: 'Pause retries briefly and failover to an alternate endpoint',
    severity: 'high',
  },
  antibot_waf: {
    root_cause: 'WAF or anti-bot HTML challenge intercepted automated request',
    workaround: 'Use an official authenticated API endpoint instead of scraping edge URLs',
    severity: 'high',
  },
  schema_drift: {
    root_cause: 'Response payload deviated from expected schema',
    workaround: 'Inspect updated response fields and relax strict client parsing',
    severity: 'medium',
  },
  mcp_handshake_fail: {
    root_cause: 'MCP JSON-RPC initialize handshake failed or returned invalid payload',
    workaround: 'Check MCP transport headers (SSE/Streamable HTTP) and protocolVersion',
    severity: 'high',
  },
  x402_invalid: {
    root_cause: 'HTTP 402 response missing valid x402 payment requirements',
    workaround: 'Verify x402 facilitator compatibility or skip automated payment flow',
    severity: 'medium',
  },
};

export function deterministicFallbackDiagnosis(
  signatureHash: string,
  failureType: FailureType,
  nowMs: number = Date.now()
): Diagnosis {
  const tpl = FALLBACK_BY_TYPE[failureType] ?? FALLBACK_BY_TYPE.http_5xx;
  return {
    signature_hash: signatureHash,
    root_cause: tpl.root_cause,
    workaround: tpl.workaround,
    severity: tpl.severity,
    created_at: nowMs,
  };
}

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  return JSON.parse(candidate);
}

export async function diagnoseFailure(
  db: Database.Database,
  run: Pick<ProbeRun, 'endpoint_id' | 'ok' | 'http_status' | 'failure_type' | 'signature_hash' | 'snippet'>,
  options: DiagnoseOptions = {}
): Promise<DiagnoseResult> {
  const nowMs = options.nowMs ?? Date.now();
  const sig = run.signature_hash || `${run.endpoint_id}:${run.failure_type}`;

  const cached = getDiagnosis(db, sig);
  if (cached) {
    return { diagnosis: cached, cached: true, llmCalled: false };
  }

  const maxCalls = Number(process.env.MAX_LLM_CALLS_PER_RUN ?? 20);
  const budget = options.budget ?? { used: 0, max: Number.isFinite(maxCalls) ? maxCalls : 20 };
  const apiKey = options.apiKey ?? process.env.LLM_API_KEY;
  const baseUrl = (options.baseUrl ?? process.env.LLM_BASE_URL ?? 'https://api.deepseek.com/v1').replace(/\/+$/, '');
  const model = options.model ?? process.env.LLM_MODEL ?? 'deepseek-chat';
  const fetchFn = options.fetchFn ?? fetch;

  if (!apiKey || budget.used >= budget.max) {
    return {
      diagnosis: deterministicFallbackDiagnosis(sig, run.failure_type, nowMs),
      cached: false,
      llmCalled: false,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);

  try {
    budget.used += 1;
    const response = await fetchFn(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: 200,
        messages: [
          {
            role: 'system',
            content:
              'Return strict JSON only: {"root_cause":string,"workaround":string,"severity":"low"|"medium"|"high"}. Be concise.',
          },
          {
            role: 'user',
            content: JSON.stringify({
              endpoint_id: run.endpoint_id,
              failure_type: run.failure_type,
              http_status: run.http_status,
              snippet: (run.snippet ?? '').slice(0, 350),
            }),
          },
        ],
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      return {
        diagnosis: deterministicFallbackDiagnosis(sig, run.failure_type, nowMs),
        cached: false,
        llmCalled: true,
      };
    }

    const body = OpenAiChatResponseSchema.parse(await response.json());
    const content = body.choices[0]?.message?.content;
    if (!content) {
      return {
        diagnosis: deterministicFallbackDiagnosis(sig, run.failure_type, nowMs),
        cached: false,
        llmCalled: true,
      };
    }

    const parsed = DiagnosisPayloadSchema.parse(extractJsonObject(content));
    const diagnosis: Diagnosis = {
      signature_hash: sig,
      root_cause: parsed.root_cause,
      workaround: parsed.workaround,
      severity: parsed.severity,
      created_at: nowMs,
    };

    upsertDiagnosis(db, diagnosis);
    return { diagnosis, cached: false, llmCalled: true };
  } catch {
    return {
      diagnosis: deterministicFallbackDiagnosis(sig, run.failure_type, nowMs),
      cached: false,
      llmCalled: true,
    };
  } finally {
    clearTimeout(timer);
  }
}
