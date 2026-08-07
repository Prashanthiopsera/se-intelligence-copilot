/**
 * Minimal Redis client interface used by the BFF services.
 * Using an interface enables full unit testing with mock implementations
 * and decouples the application from the ioredis client directly.
 */
export interface RedisClientInterface {
  /**
   * Retrieve the value stored at a key.
   * @returns The value string, or null if the key does not exist or has expired.
   */
  get(key: string): Promise<string | null>;

  /**
   * Store a value at a key with an expiry (TTL in seconds).
   * Follows the ioredis `setex` signature.
   */
  setex(key: string, seconds: number, value: string): Promise<string | null>;

  /**
   * Delete a key.
   * @returns Number of keys deleted (0 or 1).
   */
  del(key: string): Promise<number>;
}
