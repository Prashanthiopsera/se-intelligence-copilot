/**
 * Server-side storage for ephemeral PKCE state during the OAuth 2.0 Authorization Code flow.
 *
 * Each login initiation stores a (state → PkceState) entry with a short TTL.
 * The entry is consumed exactly once on callback to prevent replay attacks.
 *
 * Security properties:
 * - State keys are cryptographically random (see pkce.service.ts generateState()).
 * - TTL ensures stale entries are automatically expired (default: 5 minutes).
 * - Entries are deleted immediately upon first retrieval (one-time use).
 */

import { PkceState } from '../types/auth.types';

/** Maximum lifetime of a PKCE state entry in seconds (5 minutes). */
export const STATE_TTL_SECONDS = 300;

/** Redis key prefix to namespace PKCE entries and avoid collisions. */
const KEY_PREFIX = 'bff:pkce:';

/**
 * Minimal Redis client interface required by RedisPkceStateStore.
 * Compatible with ioredis v5 and any compliant client that implements these methods.
 */
export interface RedisClientInterface {
  set(
    key: string,
    value: string,
    expiryMode: 'EX',
    time: number,
  ): Promise<string | null>;
  get(key: string): Promise<string | null>;
  del(...keys: string[]): Promise<number>;
}

/**
 * Interface for PKCE state persistence. Allows test doubles to be injected.
 */
export interface PkceStateStore {
  /**
   * Persists PKCE state keyed by the opaque state parameter.
   * @param state  The state parameter sent to the authorization endpoint.
   * @param value  The PKCE verifier, nonce, and metadata to store.
   * @param ttl    Time-to-live in seconds (defaults to STATE_TTL_SECONDS).
   */
  set(state: string, value: PkceState, ttl?: number): Promise<void>;

  /**
   * Retrieves PKCE state for the given state key.
   * Returns null if the key has expired or does not exist.
   * @param state  The state parameter received on callback.
   */
  get(state: string): Promise<PkceState | null>;

  /**
   * Deletes the PKCE state entry (called after successful or failed retrieval).
   * @param state  The state parameter to invalidate.
   */
  delete(state: string): Promise<void>;
}

/**
 * Redis-backed implementation of PkceStateStore using ioredis.
 * Each entry has an absolute TTL; expired entries are automatically cleaned up by Redis.
 */
export class RedisPkceStateStore implements PkceStateStore {
  constructor(private readonly redis: RedisClientInterface) {}

  async set(state: string, value: PkceState, ttl: number = STATE_TTL_SECONDS): Promise<void> {
    const key = KEY_PREFIX + state;
    await this.redis.set(key, JSON.stringify(value), 'EX', ttl);
  }

  async get(state: string): Promise<PkceState | null> {
    const key = KEY_PREFIX + state;
    const raw = await this.redis.get(key);
    if (raw === null) {
      return null;
    }
    return JSON.parse(raw) as PkceState;
  }

  async delete(state: string): Promise<void> {
    const key = KEY_PREFIX + state;
    await this.redis.del(key);
  }
}
