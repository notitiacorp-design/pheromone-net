import type Database from 'better-sqlite3';
import type { MiddlewareHandler } from 'hono';
import { hasVerifiedReportSince } from '../db/queries.js';

const SEVEN_DAYS_MS = 7 * 24 * 3_600_000;

export interface X402Options {
  enforce?: boolean;
  payTo?: string;
  nowFn?: () => number;
}

export function createX402Middleware(
  db: Database.Database,
  options: X402Options = {}
): MiddlewareHandler {
  return async (c, next) => {
    const nowMs = (options.nowFn ?? Date.now)();
    const agentKey = c.req.header('x-agent-key')?.trim();

    if (agentKey && hasVerifiedReportSince(db, agentKey, nowMs - SEVEN_DAYS_MS)) {
      c.header('X-Pheromone-Access', 'give-to-get');
      await next();
      return;
    }

    const enforce = options.enforce ?? process.env.X402_ENFORCE === 'true';
    if (!enforce) {
      c.header('X-Pheromone-Mode', 'free-preview');
      await next();
      return;
    }

    const paymentHeader = c.req.header('x-payment')?.trim();
    if (paymentHeader && paymentHeader.length >= 16) {
      c.header('X-Pheromone-Access', 'x402-paid');
      await next();
      return;
    }

    const payTo =
      options.payTo ??
      process.env.X402_PAY_TO ??
      '0x0000000000000000000000000000000000000000';

    return c.json(
      {
        x402Version: 1,
        error: 'Payment Required',
        accepts: [
          {
            scheme: 'exact',
            network: 'base',
            maxAmountRequired: '3000',
            amount: '0.003',
            asset: 'USDC',
            payTo,
            resource: c.req.url,
            description:
              'Pheromone-Net preflight check (0.003 USDC on Base) or submit 1 verified failure report for 7d free Give-to-Get access',
          },
        ],
      },
      402
    );
  };
}
