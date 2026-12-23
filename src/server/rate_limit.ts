import type { MiddlewareHandler } from 'hono';

export interface RateLimitOptions {
  windowMs: number;
  maxRequests: number;
  nowFn?: () => number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

export function createRateLimitMiddleware(
  options: RateLimitOptions
): MiddlewareHandler {
  const buckets = new Map<string, Bucket>();
  const nowFn = options.nowFn ?? Date.now;

  return async (c, next) => {
    const now = nowFn();
    const cfIp = c.req.header('cf-connecting-ip')?.trim();
    const xff = c.req.header('x-forwarded-for')?.split(',')[0]?.trim();
    const key = cfIp || xff || 'local';

    if (buckets.size > 5000) {
      for (const [k, b] of buckets.entries()) {
        if (b.resetAt <= now) buckets.delete(k);
      }
    }

    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + options.windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;
    const remaining = Math.max(0, options.maxRequests - bucket.count);
    c.header('X-RateLimit-Limit', String(options.maxRequests));
    c.header('X-RateLimit-Remaining', String(remaining));

    if (bucket.count > options.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      c.header('Retry-After', String(retryAfterSec));
      return c.json({ error: 'Too many requests, please retry later.' }, 429);
    }

    await next();
  };
}
