import type { Endpoint, FailureType, ProbeRun } from '../db/schema.js';

export const HALF_LIFE_HOURS = 12;
export const HALF_LIFE_MS = HALF_LIFE_HOURS * 3_600_000;
export const SUCCESS_RECOVERY_FACTOR = 0.7;
export const SHARED_DOMAIN_WINDOW_MS = 30 * 60_000;

export const FAILURE_WEIGHTS: Record<FailureType, number> = {
  none: 0,
  timeout: 15,
  http_4xx: 20,
  http_5xx: 30,
  antibot_waf: 35,
  schema_drift: 25,
  mcp_handshake_fail: 35,
  x402_invalid: 30,
};

export interface ComputedPheromone {
  friction_score: number;
  failure_rate_24h: number;
  last_failure_type: FailureType | null;
  last_failure_signature_hash: string | null;
}

export function computePheromone(
  runs: Pick<ProbeRun, 'ts' | 'ok' | 'failure_type' | 'signature_hash'>[],
  nowMs: number = Date.now()
): ComputedPheromone {
  if (runs.length === 0) {
    return {
      friction_score: 0,
      failure_rate_24h: 0,
      last_failure_type: null,
      last_failure_signature_hash: null,
    };
  }

  const sorted = [...runs]
    .filter((r) => r.ts <= nowMs)
    .sort((a, b) => a.ts - b.ts);

  if (sorted.length === 0) {
    return {
      friction_score: 0,
      failure_rate_24h: 0,
      last_failure_type: null,
      last_failure_signature_hash: null,
    };
  }

  let score = 0;
  let prevTs = sorted[0].ts;
  let lastFailureType: FailureType | null = null;
  let lastFailureSig: string | null = null;

  for (const run of sorted) {
    const dtHours = Math.max(0, run.ts - prevTs) / 3_600_000;
    if (dtHours > 0 && score > 0) {
      score *= Math.pow(0.5, dtHours / HALF_LIFE_HOURS);
    }

    if (run.ok === 0) {
      const weight = FAILURE_WEIGHTS[run.failure_type] ?? 20;
      score = Math.min(100, score + weight);
      lastFailureType = run.failure_type;
      lastFailureSig = run.signature_hash ?? null;
    } else {
      score *= SUCCESS_RECOVERY_FACTOR;
    }

    prevTs = run.ts;
  }

  const tailHours = Math.max(0, nowMs - prevTs) / 3_600_000;
  if (tailHours > 0 && score > 0) {
    score *= Math.pow(0.5, tailHours / HALF_LIFE_HOURS);
  }

  const clampedScore = Math.max(0, Math.min(100, Number(score.toFixed(2))));

  const window24hStart = nowMs - 24 * 3_600_000;
  const runs24h = sorted.filter((r) => r.ts >= window24hStart);
  const failures24h = runs24h.filter((r) => r.ok === 0).length;
  const failureRate24h =
    runs24h.length > 0 ? Number((failures24h / runs24h.length).toFixed(4)) : 0;

  return {
    friction_score: clampedScore,
    failure_rate_24h: failureRate24h,
    last_failure_type: lastFailureType,
    last_failure_signature_hash: lastFailureSig,
  };
}

export interface EndpointWithRuns {
  endpoint: Pick<Endpoint, 'id' | 'host_ip' | 'provider_hint'>;
  runs: Pick<ProbeRun, 'ts' | 'ok'>[];
}

export function detectSharedFailureDomains(
  endpointsWithRuns: EndpointWithRuns[],
  nowMs: number = Date.now()
): Record<string, string | null> {
  const windowStart = nowMs - SHARED_DOMAIN_WINDOW_MS;
  const byIp = new Map<string, Set<string>>();
  const byProvider = new Map<string, Set<string>>();
  const result: Record<string, string | null> = {};

  for (const item of endpointsWithRuns) {
    result[item.endpoint.id] = null;
    const hasRecentFailure = item.runs.some(
      (r) => r.ok === 0 && r.ts >= windowStart && r.ts <= nowMs
    );
    if (!hasRecentFailure) continue;

    if (item.endpoint.host_ip) {
      let set = byIp.get(item.endpoint.host_ip);
      if (!set) {
        set = new Set<string>();
        byIp.set(item.endpoint.host_ip, set);
      }
      set.add(item.endpoint.id);
    }

    if (item.endpoint.provider_hint) {
      const key = item.endpoint.provider_hint.toLowerCase();
      let set = byProvider.get(key);
      if (!set) {
        set = new Set<string>();
        byProvider.set(key, set);
      }
      set.add(item.endpoint.id);
    }
  }

  for (const [provider, ids] of byProvider.entries()) {
    if (ids.size >= 2) {
      for (const id of ids) {
        result[id] = `provider:${provider}`;
      }
    }
  }

  for (const [ip, ids] of byIp.entries()) {
    if (ids.size >= 2) {
      for (const id of ids) {
        result[id] = `ip:${ip}`;
      }
    }
  }

  return result;
}
