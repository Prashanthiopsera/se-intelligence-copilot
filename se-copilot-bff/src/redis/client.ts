import Redis from 'ioredis';

let redisClient: Redis | null = null;

/**
 * Returns a singleton Redis client.
 * Configuration is driven entirely by environment variables:
 *   REDIS_URL   — full redis[s]:// URL (takes precedence)
 *   REDIS_HOST  — hostname (default: 127.0.0.1)
 *   REDIS_PORT  — port     (default: 6379)
 *   REDIS_PASSWORD — optional auth password
 */
export function getRedisClient(): Redis {
  if (redisClient) {
    return redisClient;
  }

  const url = process.env.REDIS_URL;

  if (url) {
    redisClient = new Redis(url, { lazyConnect: true, enableReadyCheck: false });
  } else {
    redisClient = new Redis({
      host: process.env.REDIS_HOST ?? '127.0.0.1',
      port: parseInt(process.env.REDIS_PORT ?? '6379', 10),
      password: process.env.REDIS_PASSWORD,
      lazyConnect: true,
      enableReadyCheck: false,
    });
  }

  return redisClient;
}

/**
 * Replaces the module-level singleton — used by tests to inject a mock or
 * an ioredis-mock instance without touching process.env.
 */
export function setRedisClient(client: Redis): void {
  redisClient = client;
}

/**
 * Closes the active connection and clears the singleton (test teardown).
 */
export async function closeRedisClient(): Promise<void> {
  if (redisClient) {
    await redisClient.quit().catch(() => redisClient?.disconnect());
    redisClient = null;
  }
}
