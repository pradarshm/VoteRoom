import Redis from "ioredis";
import { logger } from "@/lib/logger";

const globalForRedis = globalThis as unknown as {
  redisClient: Redis | undefined;
};

function createRedisClient(url?: string): Redis {
  const redisUrl =
    url || process.env.REDIS_URL || "redis://127.0.0.1:6379/0";
  const client = new Redis(redisUrl, {
    maxRetriesPerRequest: 2,
    enableReadyCheck: true,
    lazyConnect: false,
    retryStrategy(times) {
      if (times > 10) return Math.min(times * 500, 5000);
      return Math.min(times * 100, 2000);
    },
  });

  client.on("error", (err) => {
    logger.warn("redis_error", { message: err.message });
  });

  return client;
}

export function getRedis(): Redis {
  if (!globalForRedis.redisClient) {
    globalForRedis.redisClient = createRedisClient();
  }
  return globalForRedis.redisClient;
}

export function createRedisSubscriber(): Redis {
  return createRedisClient();
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
  degraded?: boolean;
}

// Atomic Lua fixed-window counter with TTL so increments and expiry never race.
const RATE_LIMIT_LUA = `
local current = redis.call("INCR", KEYS[1])
if current == 1 then
  redis.call("EXPIRE", KEYS[1], ARGV[1])
end
local ttl = redis.call("TTL", KEYS[1])
if ttl < 0 then
  redis.call("EXPIRE", KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {current, ttl}
`;

export async function checkRateLimit(params: {
  bucket: string;
  key: string;
  limit: number;
  windowSeconds: number;
  failOpen?: boolean;
}): Promise<RateLimitResult> {
  const { bucket, key, limit, windowSeconds, failOpen = false } = params;
  const redisKey = `vr:rl:${bucket}:${key}`;

  try {
    const redis = getRedis();
    const res = (await redis.eval(
      RATE_LIMIT_LUA,
      1,
      redisKey,
      String(windowSeconds)
    )) as [number, number];
    const current = Number(res[0]);
    const ttl = Math.max(1, Number(res[1]));
    const allowed = current <= limit;

    return {
      allowed,
      limit,
      remaining: Math.max(0, limit - current),
      retryAfterSeconds: allowed ? 0 : ttl,
    };
  } catch (err) {
    logger.error("rate_limit_redis_unavailable", {
      bucket,
      message: err instanceof Error ? err.message : "Redis unavailable",
    });
    if (failOpen) {
      return {
        allowed: true,
        limit,
        remaining: limit,
        retryAfterSeconds: 0,
        degraded: true,
      };
    }
    return {
      allowed: false,
      limit,
      remaining: 0,
      retryAfterSeconds: 10,
      degraded: true,
    };
  }
}

export function getPollChannel(pollId: string): string {
  return `vr:poll:${pollId}:update`;
}

export async function publishPollUpdate(pollId: string): Promise<void> {
  try {
    const redis = getRedis();
    // Safe invalidation signal ONLY — contains no candidate, ballot, IP, or opinion data.
    await redis.publish(
      getPollChannel(pollId),
      JSON.stringify({ type: "refresh", ts: Date.now() })
    );
  } catch (err) {
    // A failed broadcast after DB commit must NEVER turn a valid vote into an error.
    logger.warn("poll_publish_failed", {
      pollId,
      message: err instanceof Error ? err.message : "Publish error",
    });
  }
}
