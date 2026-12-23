import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type Database from 'better-sqlite3';
import { getPheromoneIndex, type IndexEntry } from '../db/queries.js';

export interface SnapshotItem {
  endpoint_id: string;
  name: string;
  url: string;
  category: IndexEntry['category'];
  expected_auth: boolean;
  friction_score: number;
  failure_rate_24h: number;
  last_failure_type: IndexEntry['last_failure_type'];
  shared_domain_group: string | null;
}

export interface FrictionSnapshot {
  generated_at: string;
  total: number;
  active_friction: number;
  public_healthy: number;
  auth_healthy: number;
  items: SnapshotItem[];
}

export interface SnapshotDeltaItem {
  endpoint_id: string;
  name: string;
  url: string;
  category: IndexEntry['category'];
  prev_score: number;
  curr_score: number;
  delta: number;
  last_failure_type: IndexEntry['last_failure_type'];
}

export interface SnapshotDiff {
  newly_degraded: SnapshotDeltaItem[];
  recovered: SnapshotDeltaItem[];
  persistent: SnapshotDeltaItem[];
}

export function buildSnapshot(
  db: Database.Database,
  nowMs: number = Date.now()
): FrictionSnapshot {
  const entries = getPheromoneIndex(db);
  const items: SnapshotItem[] = entries.map((e) => ({
    endpoint_id: e.endpoint_id,
    name: e.name,
    url: e.url,
    category: e.category,
    expected_auth: e.expected_auth === 1,
    friction_score: e.friction_score,
    failure_rate_24h: e.failure_rate_24h,
    last_failure_type: e.last_failure_type,
    shared_domain_group: e.shared_domain_group,
  }));

  const activeFriction = items.filter((i) => i.friction_score > 0).length;
  const publicHealthy = items.filter((i) => !i.expected_auth && i.friction_score === 0).length;
  const authHealthy = items.filter((i) => i.expected_auth && i.friction_score === 0).length;

  return {
    generated_at: new Date(nowMs).toISOString(),
    total: items.length,
    active_friction: activeFriction,
    public_healthy: publicHealthy,
    auth_healthy: authHealthy,
    items,
  };
}

export function writeSnapshot(
  db: Database.Database,
  outDir: string = resolve(process.cwd(), 'reports/snapshots'),
  nowMs: number = Date.now()
): { path: string; snapshot: FrictionSnapshot } {
  const snapshot = buildSnapshot(db, nowMs);
  mkdirSync(outDir, { recursive: true });
  const stamp = snapshot.generated_at.replace(/[:.]/g, '-');
  const filePath = join(outDir, `snapshot_${stamp}.json`);
  writeFileSync(filePath, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf-8');
  return { path: filePath, snapshot };
}

export function diffSnapshots(
  prev: FrictionSnapshot,
  curr: FrictionSnapshot,
  threshold: number = 1
): SnapshotDiff {
  const prevMap = new Map(prev.items.map((item) => [item.endpoint_id, item]));
  const newly_degraded: SnapshotDeltaItem[] = [];
  const recovered: SnapshotDeltaItem[] = [];
  const persistent: SnapshotDeltaItem[] = [];

  for (const item of curr.items) {
    const old = prevMap.get(item.endpoint_id);
    const prevScore = old?.friction_score ?? 0;
    const currScore = item.friction_score;
    const delta = Number((currScore - prevScore).toFixed(2));

    const entry: SnapshotDeltaItem = {
      endpoint_id: item.endpoint_id,
      name: item.name,
      url: item.url,
      category: item.category,
      prev_score: prevScore,
      curr_score: currScore,
      delta,
      last_failure_type: item.last_failure_type,
    };

    if (prevScore < threshold && currScore >= threshold) {
      newly_degraded.push(entry);
    } else if (prevScore >= threshold && currScore < threshold) {
      recovered.push(entry);
    } else if (prevScore >= threshold && currScore >= threshold) {
      persistent.push(entry);
    }
  }

  newly_degraded.sort((a, b) => b.curr_score - a.curr_score);
  recovered.sort((a, b) => a.delta - b.delta);
  persistent.sort((a, b) => b.curr_score - a.curr_score);

  return { newly_degraded, recovered, persistent };
}

export function formatSnapshotDiffMarkdown(
  prev: FrictionSnapshot,
  curr: FrictionSnapshot
): string {
  const diff = diffSnapshots(prev, curr);
  const lines: string[] = [
    `## Delta (${prev.generated_at.slice(0, 10)} → ${curr.generated_at.slice(0, 10)})`,
    '',
    `- **Newly degraded**: ${diff.newly_degraded.length}`,
    `- **Recovered (decay / fixed)**: ${diff.recovered.length}`,
    `- **Persistent friction**: ${diff.persistent.length}`,
  ];

  if (diff.newly_degraded.length > 0) {
    lines.push('', '### Newly Degraded');
    for (const d of diff.newly_degraded) {
      lines.push(
        `- [${d.name}](${d.url}) (\`${d.category}\`): ${d.prev_score} → **${d.curr_score}** (\`${d.last_failure_type ?? 'unknown'}\`)`
      );
    }
  }

  if (diff.recovered.length > 0) {
    lines.push('', '### Recovered');
    for (const r of diff.recovered) {
      lines.push(
        `- [${r.name}](${r.url}) (\`${r.category}\`): ${r.prev_score} → **${r.curr_score}**`
      );
    }
  }

  return lines.join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [prevPath, currPath] = process.argv.slice(2);
  if (!prevPath || !currPath) {
    console.error('Usage: tsx src/engine/snapshot.ts <prev.json> <curr.json>');
    process.exit(1);
  }
  const prev = JSON.parse(readFileSync(prevPath, 'utf-8')) as FrictionSnapshot;
  const curr = JSON.parse(readFileSync(currPath, 'utf-8')) as FrictionSnapshot;
  console.log(formatSnapshotDiffMarkdown(prev, curr));
}
