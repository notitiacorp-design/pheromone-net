import { pathToFileURL } from 'node:url';
import type Database from 'better-sqlite3';
import {
  getActiveEndpoints,
  getDiagnosis,
  getEndpointByUrl,
  getPendingCommunityReports,
  getRecentProbeRuns,
  insertProbeRun,
  updateCommunityReportStatus,
  updateEndpointNetworkInfo,
  upsertPheromone,
} from '../db/queries.js';
import { openDb } from '../db/schema.js';
import { seedEndpoints } from '../db/seed.js';
import {
  computePheromone,
  detectSharedFailureDomains,
} from '../engine/pheromone.js';
import { writeSnapshot } from '../engine/snapshot.js';
import { verifyCommunityReport } from '../engine/verify.js';
import {
  deterministicFallbackDiagnosis,
  diagnoseFailure,
  type DiagnoseBudget,
} from './diagnose.js';
import { probeEndpoint, type ProbeDeps } from './probe.js';

export interface ScoutRunSummary {
  probed: number;
  failed: number;
  llm_calls: number;
  reports_verified: number;
  reports_rejected: number;
  duration_ms: number;
}

async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  let idx = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (idx < items.length) {
      const current = items[idx++];
      await worker(current);
    }
  });
  await Promise.all(runners);
}

export async function runScoutOnce(
  db: Database.Database,
  options: {
    concurrency?: number;
    probeDeps?: ProbeDeps;
    maxLlmCalls?: number;
  } = {}
): Promise<ScoutRunSummary> {
  const startedAt = Date.now();
  const concurrency = Math.max(1, options.concurrency ?? 10);

  let endpoints = getActiveEndpoints(db);
  if (endpoints.length === 0) {
    seedEndpoints(db);
    endpoints = getActiveEndpoints(db);
  }

  const maxEnv = Number(process.env.MAX_LLM_CALLS_PER_RUN ?? 20);
  const budget: DiagnoseBudget = {
    used: 0,
    max: options.maxLlmCalls ?? (Number.isFinite(maxEnv) ? maxEnv : 20),
  };

  let probed = 0;
  let failed = 0;
  let llmCalls = 0;
  const fallbackWorkarounds = new Map<string, string>();

  await runWithConcurrency(endpoints, concurrency, async (ep) => {
    const result = await probeEndpoint(ep, options.probeDeps);
    probed += 1;

    updateEndpointNetworkInfo(db, ep.id, result.host_ip, result.provider_hint);
    insertProbeRun(db, result.run);

    if (result.run.ok === 0) {
      failed += 1;
      const diagRes = await diagnoseFailure(
        db,
        {
          endpoint_id: ep.id,
          ok: 0,
          http_status: result.run.http_status ?? null,
          failure_type: result.run.failure_type,
          signature_hash: result.run.signature_hash ?? null,
          snippet: result.run.snippet ?? null,
        },
        { budget }
      );
      if (diagRes.llmCalled) llmCalls += 1;
      fallbackWorkarounds.set(ep.id, diagRes.diagnosis.workaround);
    }
  });

  // Process pending community reports with anti-poisoning verification
  const pendingReports = getPendingCommunityReports(db);
  let reportsVerified = 0;
  let reportsRejected = 0;

  for (const report of pendingReports) {
    const tracked = getEndpointByUrl(db, report.endpoint_url);
    const recentRuns = tracked ? getRecentProbeRuns(db, tracked.id, 1) : [];

    const verification = await verifyCommunityReport(
      report,
      (target) => probeEndpoint(target, options.probeDeps),
      {
        endpoint: tracked,
        recentRuns,
      }
    );

    updateCommunityReportStatus(db, report.id, verification.status);

    if (verification.status === 'verified') {
      reportsVerified += 1;
      if (tracked && verification.probeResult) {
        insertProbeRun(db, {
          ...verification.probeResult.run,
          endpoint_id: tracked.id,
          source: 'community_verified',
        });
      }
    } else {
      reportsRejected += 1;
    }
  }

  // Recompute pheromones and shared failure domains across all active endpoints
  const refreshedEndpoints = getActiveEndpoints(db);
  const nowMs = Date.now();
  const endpointsWithRuns = refreshedEndpoints.map((endpoint) => ({
    endpoint,
    runs: getRecentProbeRuns(db, endpoint.id, 72, nowMs),
  }));

  const sharedGroups = detectSharedFailureDomains(endpointsWithRuns, nowMs);

  const tx = db.transaction(() => {
    for (const { endpoint, runs } of endpointsWithRuns) {
      const computed = computePheromone(runs, nowMs);
      let workaround: string | null = null;

      if (computed.last_failure_signature_hash) {
        const cached = getDiagnosis(db, computed.last_failure_signature_hash);
        if (cached) workaround = cached.workaround;
      }
      if (!workaround && fallbackWorkarounds.has(endpoint.id)) {
        workaround = fallbackWorkarounds.get(endpoint.id) ?? null;
      }
      if (!workaround && computed.last_failure_type) {
        workaround = deterministicFallbackDiagnosis(
          computed.last_failure_signature_hash ?? endpoint.id,
          computed.last_failure_type,
          nowMs
        ).workaround;
      }

      upsertPheromone(db, {
        endpoint_id: endpoint.id,
        friction_score: computed.friction_score,
        failure_rate_24h: computed.failure_rate_24h,
        last_failure_type: computed.last_failure_type,
        last_workaround: workaround,
        shared_domain_group: sharedGroups[endpoint.id] ?? null,
        updated_at: nowMs,
      });
    }
  });
  tx();

  return {
    probed,
    failed,
    llm_calls: llmCalls,
    reports_verified: reportsVerified,
    reports_rejected: reportsRejected,
    duration_ms: Date.now() - startedAt,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const once = process.argv.includes('--once');
  const shouldSnapshot = process.argv.includes('--snapshot');
  const db = openDb();

  runScoutOnce(db)
    .then((summary) => {
      const snapshotInfo = shouldSnapshot ? writeSnapshot(db) : null;
      console.log(
        JSON.stringify(
          snapshotInfo ? { ...summary, snapshot_path: snapshotInfo.path } : summary
        )
      );
      db.close();
      if (once) process.exit(0);
    })
    .catch((err) => {
      console.error(err);
      db.close();
      process.exit(1);
    });
}
