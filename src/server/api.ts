import type Database from 'better-sqlite3';
import { Hono } from 'hono';
import { z } from 'zod';
import {
  getEndpointByUrl,
  getPheromoneByEndpointId,
  getPheromoneIndex,
  insertB2bLead,
  insertCommunityReport,
} from '../db/queries.js';
import type { Category } from '../db/schema.js';
import {
  extractSignalFromHar,
  HarFileSchema,
  ingestReverseApiSignal,
  ReverseApiSignalSchema,
} from '../scout/reverse_api_bridge.js';
import { createRateLimitMiddleware } from './rate_limit.js';
import { createX402Middleware, type X402Options } from './x402.js';

const CategoryQuerySchema = z.enum(['mcp', 'ai_api', 'x402', 'checkout']).optional();

const PreflightQuerySchema = z.object({
  url: z.string().url(),
});

const CommunityReportBodySchema = z.object({
  agent_key: z.string().min(3).max(128),
  endpoint_url: z.string().url(),
  failure_type: z.enum([
    'timeout',
    'http_4xx',
    'http_5xx',
    'antibot_waf',
    'schema_drift',
    'mcp_handshake_fail',
    'x402_invalid',
  ]),
  snippet: z.string().min(1).max(500),
});

const AlertSignupBodySchema = z.object({
  email: z.string().email().max(254),
  domain: z.string().min(3).max(253),
});

export type PreflightStatus = 'clear' | 'caution' | 'avoid';

export function scoreToStatus(score: number): PreflightStatus {
  if (score >= 50) return 'avoid';
  if (score >= 20) return 'caution';
  return 'clear';
}

export function generateWeeklyMarkdown(db: Database.Database): string {
  const entries = getPheromoneIndex(db);
  const failing = entries.filter((e) => e.friction_score > 0);
  const topFriction = failing.slice(0, 12);
  const authExpectedHealthy = entries.filter(
    (e) => e.expected_auth === 1 && e.friction_score === 0
  );
  const publicHealthy = entries.filter(
    (e) => e.expected_auth === 0 && e.friction_score === 0
  );
  const dateStr = new Date().toISOString().slice(0, 10);

  const lines: string[] = [
    `# Pheromone-Net — Weekly Agent Friction Report (${dateStr})`,
    '',
    `Monitored endpoints: **${entries.length}** | Active friction: **${failing.length}** | Public healthy: **${publicHealthy.length}** | Auth required (expected): **${authExpectedHealthy.length}**`,
    '',
    '## Top Friction Endpoints (Real Failures & Drift)',
    '',
  ];

  if (topFriction.length === 0) {
    lines.push('_No active friction detected across monitored endpoints._');
  } else {
    lines.push(
      '| Rank | Endpoint | Category | Friction | 24h Fail Rate | Last Failure | Shared Domain | Workaround |',
      '| --- | --- | --- | ---: | ---: | --- | --- | --- |'
    );
    topFriction.forEach((e, idx) => {
      const failPct = `${Math.round(e.failure_rate_24h * 100)}%`;
      const failure = e.last_failure_type ?? 'none';
      const shared = e.shared_domain_group ?? '—';
      const workaround = (e.last_workaround ?? 'None recorded').replace(/\|/g, '\\|');
      lines.push(
        `| ${idx + 1} | [${e.name}](${e.url}) | \`${e.category}\` | **${e.friction_score.toFixed(1)}/100** | ${failPct} | \`${failure}\` | ${shared} | ${workaround} |`
      );
    });
  }

  if (authExpectedHealthy.length > 0) {
    lines.push(
      '',
      '## Auth Required (Expected 401/403 — Healthy)',
      '',
      'These endpoints returned their expected unauthenticated `401`/`403` without WAF challenges, `5xx`, or timeouts:',
      '',
      authExpectedHealthy
        .map((e) => `- [${e.name}](${e.url}) (\`${e.category}\`)`)
        .join('\n')
    );
  }

  lines.push(
    '',
    '---',
    '_Generated automatically by Pheromone-Net (stigmergic failure oracle for AI agents)._'
  );

  return lines.join('\n');
}

export function createApiApp(
  db: Database.Database,
  options: { x402?: X402Options } = {}
): Hono {
  const app = new Hono();

  app.get('/health', (c) => {
    const items = getPheromoneIndex(db);
    const activeFriction = items.filter((e) => e.friction_score > 0).length;
    const latestMs = items.reduce((max, e) => Math.max(max, e.updated_at ?? 0), 0);
    return c.json({
      status: 'ok',
      endpoints: items.length,
      active_friction: activeFriction,
      last_updated_utc: latestMs > 0 ? new Date(latestMs).toISOString() : null,
      uptime_s: Math.floor(process.uptime()),
    });
  });

  app.get('/api/index', (c) => {
    const rawCategory = c.req.query('category');
    const parsed = CategoryQuerySchema.safeParse(rawCategory || undefined);
    if (!parsed.success) {
      return c.json({ error: 'Invalid category filter' }, 400);
    }
    const items = getPheromoneIndex(db, parsed.data as Category | undefined);
    return c.json({ count: items.length, items });
  });

  app.use('/api/preflight', createX402Middleware(db, options.x402));

  app.get('/api/preflight', (c) => {
    const parsed = PreflightQuerySchema.safeParse({ url: c.req.query('url') });
    if (!parsed.success) {
      return c.json({ error: 'Valid url query parameter is required' }, 400);
    }

    const endpoint = getEndpointByUrl(db, parsed.data.url);
    if (!endpoint) {
      return c.json({
        status: 'clear' as PreflightStatus,
        friction_score: 0,
        last_failure_type: null,
        workaround: null,
        shared_domain_group: null,
        tracked: false,
      });
    }

    const pheromone = getPheromoneByEndpointId(db, endpoint.id);
    const score = pheromone?.friction_score ?? 0;

    return c.json({
      status: scoreToStatus(score),
      friction_score: score,
      last_failure_type: pheromone?.last_failure_type ?? null,
      workaround: pheromone?.last_workaround ?? null,
      shared_domain_group: pheromone?.shared_domain_group ?? null,
      tracked: true,
    });
  });

  const reportLimiter = createRateLimitMiddleware({
    windowMs: 15 * 60_000,
    maxRequests: 30,
  });
  const signupLimiter = createRateLimitMiddleware({
    windowMs: 15 * 60_000,
    maxRequests: 5,
  });

  app.post('/api/report', reportLimiter, async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'Invalid JSON body' }, 400);
    }

    const parsed = CommunityReportBodySchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Validation failed', details: parsed.error.flatten() }, 400);
    }

    const id = insertCommunityReport(db, {
      agent_key: parsed.data.agent_key,
      endpoint_url: parsed.data.endpoint_url,
      failure_type: parsed.data.failure_type,
      snippet: parsed.data.snippet,
      status: 'pending',
    });

    return c.json(
      {
        id,
        status: 'pending',
        message: 'Report queued for independent scout verification.',
      },
      202
    );
  });

  app.post('/api/signals/reverse-api', reportLimiter, async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'Invalid JSON body' }, 400);
    }

    const harCheck = HarFileSchema.safeParse(body);
    if (harCheck.success) {
      const agentKey =
        c.req.header('x-agent-key')?.trim() || 'reverse-api-engineer';
      const { signal, skippedStatic } = extractSignalFromHar(
        harCheck.data,
        agentKey
      );
      const summary = ingestReverseApiSignal(db, signal, skippedStatic);
      return c.json(
        {
          ...summary,
          status: 'pending',
          message:
            'Reverse API Engineer HAR failures queued for independent scout verification.',
        },
        202
      );
    }

    const signalCheck = ReverseApiSignalSchema.safeParse(body);
    if (!signalCheck.success) {
      return c.json(
        { error: 'Invalid Reverse API signal or HAR payload', details: signalCheck.error.flatten() },
        400
      );
    }

    const summary = ingestReverseApiSignal(db, signalCheck.data);
    return c.json(
      {
        ...summary,
        status: 'pending',
        message:
          'Reverse API Engineer failures queued for independent scout verification.',
      },
      202
    );
  });

  app.post('/api/alerts/signup', signupLimiter, async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'Invalid JSON body' }, 400);
    }

    const parsed = AlertSignupBodySchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Validation failed', details: parsed.error.flatten() }, 400);
    }

    const id = insertB2bLead(db, {
      email: parsed.data.email.trim().toLowerCase(),
      domain: parsed.data.domain.trim().toLowerCase(),
    });

    return c.json({ id, ok: true }, 201);
  });

  app.get('/api/report/weekly.md', (c) => {
    const md = generateWeeklyMarkdown(db);
    return c.text(md, 200, {
      'Content-Type': 'text/markdown; charset=utf-8',
    });
  });

  return app;
}
