import { pathToFileURL } from 'node:url';
import type Database from 'better-sqlite3';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import {
  getEndpointByUrl,
  getPheromoneByEndpointId,
  hasVerifiedReportSince,
  insertCommunityReport,
} from '../db/queries.js';
import { openDb } from '../db/schema.js';
import { scoreToStatus } from './api.js';

const SEVEN_DAYS_MS = 7 * 24 * 3_600_000;

export function createMcpServer(db: Database.Database): McpServer {
  const server = new McpServer({
    name: 'pheromone-net',
    version: '1.0.0',
  });

  server.tool(
    'check_endpoint',
    'Check the current stigmergic friction state, known failure cause, and concrete workaround for an endpoint URL before calling it.',
    {
      url: z.string().url().describe('Target endpoint URL to inspect'),
      agent_key: z
        .string()
        .min(3)
        .max(128)
        .optional()
        .describe('Optional agent key for Give-to-Get credit status'),
    },
    async ({ url, agent_key }) => {
      const endpoint = getEndpointByUrl(db, url);
      const pheromone = endpoint ? getPheromoneByEndpointId(db, endpoint.id) : undefined;
      const score = pheromone?.friction_score ?? 0;
      const status = scoreToStatus(score);
      const giveToGetActive = agent_key
        ? hasVerifiedReportSince(db, agent_key, Date.now() - SEVEN_DAYS_MS)
        : false;

      const payload = {
        url,
        tracked: Boolean(endpoint),
        status,
        friction_score: score,
        last_failure_type: pheromone?.last_failure_type ?? null,
        workaround: pheromone?.last_workaround ?? null,
        shared_domain_group: pheromone?.shared_domain_group ?? null,
        give_to_get_active: giveToGetActive,
      };

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(payload, null, 2),
          },
        ],
      };
    }
  );

  server.tool(
    'report_failure',
    'Report an endpoint failure to Pheromone-Net. Once independently verified by the scout swarm, your agent_key earns 7 days of free Give-to-Get preflight access.',
    {
      url: z.string().url().describe('Failing endpoint URL'),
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
        .describe('Classified failure type'),
      snippet: z.string().min(1).max(500).describe('Error message or response excerpt (max 500 chars)'),
      agent_key: z.string().min(3).max(128).describe('Your agent identifier for Give-to-Get credit'),
    },
    async ({ url, failure_type, snippet, agent_key }) => {
      const id = insertCommunityReport(db, {
        agent_key,
        endpoint_url: url,
        failure_type,
        snippet,
        status: 'pending',
      });

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                report_id: id,
                status: 'pending',
                message:
                  'Failure report recorded. Independent scout verification will promote it to verified and unlock 7-day Give-to-Get credit for this agent_key.',
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = openDb();
  const server = createMcpServer(db);
  const transport = new StdioServerTransport();

  server.connect(transport).catch((err) => {
    console.error(err);
    db.close();
    process.exit(1);
  });
}
