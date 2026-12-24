import type Database from 'better-sqlite3';
import type {
  B2bLead,
  Category,
  CommunityReport,
  Diagnosis,
  Endpoint,
  FailureType,
  Pheromone,
  ProbeRun,
  ProbeSource,
  ProbeType,
  ReportStatus,
  Severity,
} from './schema.js';

export interface UpsertEndpointInput {
  id: string;
  url: string;
  name: string;
  category: Category;
  probe_type: ProbeType;
  host_ip?: string | null;
  provider_hint?: string | null;
  expected_auth?: number;
  active?: number;
}

export interface InsertProbeRunInput {
  endpoint_id: string;
  ts: number;
  ok: number;
  http_status?: number | null;
  latency_ms?: number | null;
  failure_type: FailureType;
  signature_hash?: string | null;
  snippet?: string | null;
  source?: ProbeSource;
}

export interface UpsertPheromoneInput {
  endpoint_id: string;
  friction_score: number;
  failure_rate_24h: number;
  last_failure_type?: FailureType | null;
  last_workaround?: string | null;
  shared_domain_group?: string | null;
  updated_at: number;
}

export interface UpsertDiagnosisInput {
  signature_hash: string;
  root_cause: string;
  workaround: string;
  severity: Severity;
  created_at?: number;
}

export interface InsertCommunityReportInput {
  agent_key: string;
  endpoint_url: string;
  failure_type: FailureType;
  snippet: string;
  status?: ReportStatus;
  created_at?: number;
}

export interface InsertB2bLeadInput {
  email: string;
  domain: string;
  created_at?: number;
}

export interface IndexEntry {
  endpoint_id: string;
  url: string;
  name: string;
  category: Category;
  probe_type: ProbeType;
  host_ip: string | null;
  provider_hint: string | null;
  expected_auth: number;
  friction_score: number;
  failure_rate_24h: number;
  last_failure_type: FailureType | null;
  last_workaround: string | null;
  last_http_status: number | null;
  last_snippet: string | null;
  shared_domain_group: string | null;
  updated_at: number | null;
}

export function upsertEndpoint(db: Database.Database, input: UpsertEndpointInput): void {
  const stmt = db.prepare(`
    INSERT INTO endpoints (id, url, name, category, probe_type, host_ip, provider_hint, expected_auth, active)
    VALUES (@id, @url, @name, @category, @probe_type, @host_ip, @provider_hint, @expected_auth, @active)
    ON CONFLICT(id) DO UPDATE SET
      url = excluded.url,
      name = excluded.name,
      category = excluded.category,
      probe_type = excluded.probe_type,
      host_ip = COALESCE(excluded.host_ip, endpoints.host_ip),
      provider_hint = COALESCE(excluded.provider_hint, endpoints.provider_hint),
      expected_auth = excluded.expected_auth,
      active = excluded.active
  `);
  stmt.run({
    id: input.id,
    url: input.url,
    name: input.name,
    category: input.category,
    probe_type: input.probe_type,
    host_ip: input.host_ip ?? null,
    provider_hint: input.provider_hint ?? null,
    expected_auth: input.expected_auth ?? 0,
    active: input.active ?? 1,
  });
}

export function getActiveEndpoints(db: Database.Database): Endpoint[] {
  return db
    .prepare('SELECT * FROM endpoints WHERE active = 1 ORDER BY id ASC')
    .all() as Endpoint[];
}

export function getEndpointById(db: Database.Database, id: string): Endpoint | undefined {
  return db.prepare('SELECT * FROM endpoints WHERE id = ?').get(id) as Endpoint | undefined;
}

export function getEndpointByUrl(db: Database.Database, url: string): Endpoint | undefined {
  return db.prepare('SELECT * FROM endpoints WHERE url = ?').get(url) as Endpoint | undefined;
}

export function updateEndpointNetworkInfo(
  db: Database.Database,
  id: string,
  hostIp: string | null,
  providerHint: string | null
): void {
  db.prepare(
    'UPDATE endpoints SET host_ip = COALESCE(?, host_ip), provider_hint = COALESCE(?, provider_hint) WHERE id = ?'
  ).run(hostIp, providerHint, id);
}

export function insertProbeRun(db: Database.Database, input: InsertProbeRunInput): number {
  const snippet = input.snippet ? input.snippet.slice(0, 500) : null;
  const result = db
    .prepare(`
      INSERT INTO probe_runs (
        endpoint_id, ts, ok, http_status, latency_ms, failure_type, signature_hash, snippet, source
      ) VALUES (
        @endpoint_id, @ts, @ok, @http_status, @latency_ms, @failure_type, @signature_hash, @snippet, @source
      )
    `)
    .run({
      endpoint_id: input.endpoint_id,
      ts: input.ts,
      ok: input.ok,
      http_status: input.http_status ?? null,
      latency_ms: input.latency_ms ?? null,
      failure_type: input.failure_type,
      signature_hash: input.signature_hash ?? null,
      snippet,
      source: input.source ?? 'scout',
    });
  return Number(result.lastInsertRowid);
}

export function getRecentProbeRuns(
  db: Database.Database,
  endpointId: string,
  hours: number = 72,
  nowMs: number = Date.now()
): ProbeRun[] {
  const sinceMs = nowMs - hours * 3_600_000;
  return db
    .prepare(
      'SELECT * FROM probe_runs WHERE endpoint_id = ? AND ts >= ? ORDER BY ts ASC'
    )
    .all(endpointId, sinceMs) as ProbeRun[];
}

export function getAllRecentProbeRuns(
  db: Database.Database,
  hours: number = 72,
  nowMs: number = Date.now()
): ProbeRun[] {
  const sinceMs = nowMs - hours * 3_600_000;
  return db
    .prepare('SELECT * FROM probe_runs WHERE ts >= ? ORDER BY ts ASC')
    .all(sinceMs) as ProbeRun[];
}

export function upsertPheromone(db: Database.Database, input: UpsertPheromoneInput): void {
  db.prepare(`
    INSERT INTO pheromones (
      endpoint_id, friction_score, failure_rate_24h, last_failure_type,
      last_workaround, shared_domain_group, updated_at
    ) VALUES (
      @endpoint_id, @friction_score, @failure_rate_24h, @last_failure_type,
      @last_workaround, @shared_domain_group, @updated_at
    )
    ON CONFLICT(endpoint_id) DO UPDATE SET
      friction_score = excluded.friction_score,
      failure_rate_24h = excluded.failure_rate_24h,
      last_failure_type = excluded.last_failure_type,
      last_workaround = excluded.last_workaround,
      shared_domain_group = excluded.shared_domain_group,
      updated_at = excluded.updated_at
  `).run({
    endpoint_id: input.endpoint_id,
    friction_score: input.friction_score,
    failure_rate_24h: input.failure_rate_24h,
    last_failure_type: input.last_failure_type ?? null,
    last_workaround: input.last_workaround ?? null,
    shared_domain_group: input.shared_domain_group ?? null,
    updated_at: input.updated_at,
  });
}

export function getPheromoneByEndpointId(
  db: Database.Database,
  endpointId: string
): Pheromone | undefined {
  return db
    .prepare('SELECT * FROM pheromones WHERE endpoint_id = ?')
    .get(endpointId) as Pheromone | undefined;
}

export function getPheromoneIndex(
  db: Database.Database,
  category?: Category
): IndexEntry[] {
  const baseQuery = `
    SELECT
      e.id AS endpoint_id,
      e.url,
      e.name,
      e.category,
      e.probe_type,
      e.host_ip,
      e.provider_hint,
      e.expected_auth,
      COALESCE(p.friction_score, 0) AS friction_score,
      COALESCE(p.failure_rate_24h, 0) AS failure_rate_24h,
      p.last_failure_type,
      p.last_workaround,
      (
        SELECT r.http_status
        FROM probe_runs r
        WHERE r.endpoint_id = e.id AND r.ok = 0
        ORDER BY r.ts DESC
        LIMIT 1
      ) AS last_http_status,
      (
        SELECT r.snippet
        FROM probe_runs r
        WHERE r.endpoint_id = e.id AND r.ok = 0
        ORDER BY r.ts DESC
        LIMIT 1
      ) AS last_snippet,
      p.shared_domain_group,
      p.updated_at
    FROM endpoints e
    LEFT JOIN pheromones p ON p.endpoint_id = e.id
    WHERE e.active = 1
  `;

  if (category) {
    return db
      .prepare(`${baseQuery} AND e.category = ? ORDER BY friction_score DESC, e.name ASC`)
      .all(category) as IndexEntry[];
  }
  return db
    .prepare(`${baseQuery} ORDER BY friction_score DESC, e.name ASC`)
    .all() as IndexEntry[];
}

export function getDiagnosis(
  db: Database.Database,
  signatureHash: string
): Diagnosis | undefined {
  return db
    .prepare('SELECT * FROM diagnoses WHERE signature_hash = ?')
    .get(signatureHash) as Diagnosis | undefined;
}

export function upsertDiagnosis(db: Database.Database, input: UpsertDiagnosisInput): void {
  db.prepare(`
    INSERT INTO diagnoses (signature_hash, root_cause, workaround, severity, created_at)
    VALUES (@signature_hash, @root_cause, @workaround, @severity, @created_at)
    ON CONFLICT(signature_hash) DO UPDATE SET
      root_cause = excluded.root_cause,
      workaround = excluded.workaround,
      severity = excluded.severity
  `).run({
    signature_hash: input.signature_hash,
    root_cause: input.root_cause,
    workaround: input.workaround,
    severity: input.severity,
    created_at: input.created_at ?? Date.now(),
  });
}

export function insertCommunityReport(
  db: Database.Database,
  input: InsertCommunityReportInput
): number {
  const result = db
    .prepare(`
      INSERT INTO community_reports (
        agent_key, endpoint_url, failure_type, snippet, status, created_at
      ) VALUES (
        @agent_key, @endpoint_url, @failure_type, @snippet, @status, @created_at
      )
    `)
    .run({
      agent_key: input.agent_key,
      endpoint_url: input.endpoint_url,
      failure_type: input.failure_type,
      snippet: input.snippet.slice(0, 500),
      status: input.status ?? 'pending',
      created_at: input.created_at ?? Date.now(),
    });
  return Number(result.lastInsertRowid);
}

export function getPendingCommunityReports(db: Database.Database): CommunityReport[] {
  return db
    .prepare("SELECT * FROM community_reports WHERE status = 'pending' ORDER BY created_at ASC")
    .all() as CommunityReport[];
}

export function updateCommunityReportStatus(
  db: Database.Database,
  id: number,
  status: ReportStatus
): void {
  db.prepare('UPDATE community_reports SET status = ? WHERE id = ?').run(status, id);
}

export function hasVerifiedReportSince(
  db: Database.Database,
  agentKey: string,
  sinceMs: number
): boolean {
  const row = db
    .prepare(
      "SELECT 1 AS found FROM community_reports WHERE agent_key = ? AND status = 'verified' AND created_at >= ? LIMIT 1"
    )
    .get(agentKey, sinceMs) as { found: number } | undefined;
  return Boolean(row?.found);
}

export function insertB2bLead(db: Database.Database, input: InsertB2bLeadInput): number {
  const result = db
    .prepare(`
      INSERT INTO b2b_leads (email, domain, created_at)
      VALUES (@email, @domain, @created_at)
    `)
    .run({
      email: input.email,
      domain: input.domain,
      created_at: input.created_at ?? Date.now(),
    });
  return Number(result.lastInsertRowid);
}

export function getB2bLeads(db: Database.Database): B2bLead[] {
  return db.prepare('SELECT * FROM b2b_leads ORDER BY created_at DESC').all() as B2bLead[];
}
