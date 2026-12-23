import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type Category = 'mcp' | 'ai_api' | 'x402' | 'checkout';
export type ProbeType = 'http_get' | 'mcp_init' | 'x402_head';
export type FailureType =
  | 'none'
  | 'timeout'
  | 'http_4xx'
  | 'http_5xx'
  | 'antibot_waf'
  | 'schema_drift'
  | 'mcp_handshake_fail'
  | 'x402_invalid';
export type ProbeSource = 'scout' | 'community_verified';
export type Severity = 'low' | 'medium' | 'high';
export type ReportStatus = 'pending' | 'verified' | 'rejected';

export interface Endpoint {
  id: string;
  url: string;
  name: string;
  category: Category;
  probe_type: ProbeType;
  host_ip: string | null;
  provider_hint: string | null;
  expected_auth: number;
  active: number;
}

export interface ProbeRun {
  id: number;
  endpoint_id: string;
  ts: number;
  ok: number;
  http_status: number | null;
  latency_ms: number | null;
  failure_type: FailureType;
  signature_hash: string | null;
  snippet: string | null;
  source: ProbeSource;
}

export interface Diagnosis {
  signature_hash: string;
  root_cause: string;
  workaround: string;
  severity: Severity;
  created_at: number;
}

export interface Pheromone {
  endpoint_id: string;
  friction_score: number;
  failure_rate_24h: number;
  last_failure_type: FailureType | null;
  last_workaround: string | null;
  shared_domain_group: string | null;
  updated_at: number;
}

export interface CommunityReport {
  id: number;
  agent_key: string;
  endpoint_url: string;
  failure_type: FailureType;
  snippet: string;
  status: ReportStatus;
  created_at: number;
}

export interface B2bLead {
  id: number;
  email: string;
  domain: string;
  created_at: number;
}

export function initSchema(db: Database.Database): void {
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS endpoints (
      id TEXT PRIMARY KEY,
      url TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('mcp', 'ai_api', 'x402', 'checkout')),
      probe_type TEXT NOT NULL CHECK (probe_type IN ('http_get', 'mcp_init', 'x402_head')),
      host_ip TEXT,
      provider_hint TEXT,
      expected_auth INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS probe_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      endpoint_id TEXT NOT NULL REFERENCES endpoints(id) ON DELETE CASCADE,
      ts INTEGER NOT NULL,
      ok INTEGER NOT NULL CHECK (ok IN (0, 1)),
      http_status INTEGER,
      latency_ms INTEGER,
      failure_type TEXT NOT NULL CHECK (
        failure_type IN (
          'none',
          'timeout',
          'http_4xx',
          'http_5xx',
          'antibot_waf',
          'schema_drift',
          'mcp_handshake_fail',
          'x402_invalid'
        )
      ),
      signature_hash TEXT,
      snippet TEXT,
      source TEXT NOT NULL DEFAULT 'scout' CHECK (source IN ('scout', 'community_verified'))
    );

    CREATE INDEX IF NOT EXISTS idx_probe_runs_endpoint_ts ON probe_runs(endpoint_id, ts);
    CREATE INDEX IF NOT EXISTS idx_probe_runs_signature_hash ON probe_runs(signature_hash);

    CREATE TABLE IF NOT EXISTS diagnoses (
      signature_hash TEXT PRIMARY KEY,
      root_cause TEXT NOT NULL,
      workaround TEXT NOT NULL,
      severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high')),
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pheromones (
      endpoint_id TEXT PRIMARY KEY REFERENCES endpoints(id) ON DELETE CASCADE,
      friction_score REAL NOT NULL,
      failure_rate_24h REAL NOT NULL,
      last_failure_type TEXT,
      last_workaround TEXT,
      shared_domain_group TEXT,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS community_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      agent_key TEXT NOT NULL,
      endpoint_url TEXT NOT NULL,
      failure_type TEXT NOT NULL,
      snippet TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'rejected')),
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_community_reports_status ON community_reports(status);
    CREATE INDEX IF NOT EXISTS idx_community_reports_agent_key ON community_reports(agent_key, status, created_at);

    CREATE TABLE IF NOT EXISTS b2b_leads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL,
      domain TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
  `);

  const cols = db.prepare('PRAGMA table_info(endpoints)').all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === 'expected_auth')) {
    db.exec('ALTER TABLE endpoints ADD COLUMN expected_auth INTEGER NOT NULL DEFAULT 0');
  }
}

export function openDb(dbPath: string = process.env.DB_PATH || 'data/pheromone.db'): Database.Database {
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true });
  }
  const db = new Database(dbPath);
  initSchema(db);
  return db;
}
