import type { CommunityReport, Endpoint, ProbeRun, ReportStatus } from '../db/schema.js';
import type { ProbeResult } from '../scout/probe.js';

export const RECENT_INCIDENT_WINDOW_MS = 15 * 60_000;

export interface VerificationResult {
  status: Extract<ReportStatus, 'verified' | 'rejected'>;
  reason: 'recent_incident' | 'reproduced_by_scout' | 'not_reproduced';
  probeResult?: ProbeResult;
}

export async function verifyCommunityReport(
  report: Pick<CommunityReport, 'endpoint_url' | 'failure_type' | 'created_at'>,
  probeFn: (endpoint: Pick<Endpoint, 'id' | 'url' | 'probe_type'>) => Promise<ProbeResult>,
  options: {
    endpoint?: Pick<Endpoint, 'id' | 'url' | 'probe_type'>;
    recentRuns?: Pick<ProbeRun, 'ts' | 'ok' | 'failure_type'>[];
    nowMs?: number;
  } = {}
): Promise<VerificationResult> {
  const nowMs = options.nowMs ?? Date.now();
  const recentWindowStart = nowMs - RECENT_INCIDENT_WINDOW_MS;

  if (options.recentRuns && options.recentRuns.length > 0) {
    const matchingRecent = options.recentRuns.some(
      (r) => r.ok === 0 && r.ts >= recentWindowStart && r.ts <= nowMs
    );
    if (matchingRecent) {
      return {
        status: 'verified',
        reason: 'recent_incident',
      };
    }
  }

  const target: Pick<Endpoint, 'id' | 'url' | 'probe_type'> = options.endpoint ?? {
    id: `community:${report.endpoint_url}`,
    url: report.endpoint_url,
    probe_type: 'http_get',
  };

  const probeResult = await probeFn(target);
  if (probeResult.run.ok === 0) {
    return {
      status: 'verified',
      reason: 'reproduced_by_scout',
      probeResult,
    };
  }

  return {
    status: 'rejected',
    reason: 'not_reproduced',
    probeResult,
  };
}
