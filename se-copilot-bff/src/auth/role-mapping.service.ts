import { logger } from '../logger';
import { AppRole, RoleMappingConfig } from '../types/roles.types';
import { GoogleDirectoryClient } from './google-directory.client';
import { RedisClientInterface } from './redis-client.interface';

/** Default role-cache TTL: 5 minutes */
const DEFAULT_CACHE_TTL_SECONDS = 300;

/** Redis key prefix for cached role arrays */
const CACHE_KEY_PREFIX = 'role_cache:';

/**
 * Resolves Google Workspace group memberships to application roles,
 * caches the result in Redis, and handles API failure gracefully.
 *
 * Cache strategy:
 *   1. Check Redis for `role_cache:{userSub}` — return immediately on hit.
 *   2. On miss (or Redis unavailable), call the Directory API (or use
 *      `idTokenGroups` if already available from the OIDC ID token).
 *   3. Map the resulting group list to AppRole[] using the injected config.
 *   4. Write the resolved roles back to Redis (TTL = cacheTtlSeconds).
 *   5. On API failure, log a warning and return [] (deny-safe default).
 *
 * Logout integration: call `invalidateRoleCache(userSub)` on session destroy.
 */
export class RoleMappingService {
  constructor(
    private readonly config: RoleMappingConfig,
    private readonly directoryClient: GoogleDirectoryClient,
    private readonly redisClient: RedisClientInterface,
    private readonly cacheTtlSeconds: number = DEFAULT_CACHE_TTL_SECONDS,
  ) {}

  /**
   * Returns the application roles for the user identified by `userSub`.
   *
   * @param userSub   - Google subject identifier (immutable), used as cache key.
   * @param userEmail - Primary email address, used for Directory API queries.
   * @param idTokenGroups - Group list from the OIDC ID token (fast path; skips
   *                        Directory API call when present).
   */
  async resolveRoles(
    userSub: string,
    userEmail: string,
    idTokenGroups?: string[],
  ): Promise<AppRole[]> {
    const cacheKey = `${CACHE_KEY_PREFIX}${userSub}`;

    // --- 1. Cache check ---
    try {
      const cached = await this.redisClient.get(cacheKey);
      if (cached !== null) {
        logger.debug('Role cache hit', { operation: 'resolveRoles', user_sub: userSub });
        return JSON.parse(cached) as AppRole[];
      }
    } catch (cacheReadErr) {
      // Redis unavailable — proceed with API call (log only, do not fail)
      logger.warn('Redis unavailable for role cache read — proceeding with API call', {
        operation: 'resolveRoles',
        user_sub: userSub,
        error: String(cacheReadErr),
      });
    }

    // --- 2. Fetch groups ---
    let groups: string[];

    if (Array.isArray(idTokenGroups)) {
      // Fast path: groups already present in the ID token
      groups = idTokenGroups;
      logger.debug('Using groups from ID token', {
        operation: 'resolveRoles',
        user_sub: userSub,
        group_count: groups.length,
      });
    } else {
      // Slow path: fetch from Google Directory API (with retry/backoff in client)
      try {
        groups = await this.directoryClient.getUserGroups(userEmail);
        logger.debug('Fetched groups from Directory API', {
          operation: 'resolveRoles',
          user_sub: userSub,
          group_count: groups.length,
        });
      } catch (apiErr) {
        logger.warn(
          'Google Directory API failed — assigning empty roles (deny-safe fallback)',
          {
            operation: 'resolveRoles',
            user_sub: userSub,
            user_email: userEmail,
            error: String(apiErr),
            timestamp: new Date().toISOString(),
          },
        );
        return [];
      }
    }

    // --- 3. Map groups → roles ---
    const roles = this._mapGroupsToRoles(groups);
    logger.debug('Resolved roles', {
      operation: 'resolveRoles',
      user_sub: userSub,
      roles,
    });

    // --- 4. Cache the resolved roles ---
    try {
      await this.redisClient.setex(cacheKey, this.cacheTtlSeconds, JSON.stringify(roles));
    } catch (cacheWriteErr) {
      // Redis unavailable for write — proceed without caching
      logger.warn('Redis unavailable for role cache write', {
        operation: 'resolveRoles',
        user_sub: userSub,
        error: String(cacheWriteErr),
      });
    }

    return roles;
  }

  /**
   * Deletes the cached role entry for `userSub`.
   * Call this during session destruction (logout) so that role changes are
   * picked up immediately on the next login rather than after the TTL expires.
   */
  async invalidateRoleCache(userSub: string): Promise<void> {
    const cacheKey = `${CACHE_KEY_PREFIX}${userSub}`;
    try {
      await this.redisClient.del(cacheKey);
      logger.debug('Role cache invalidated', {
        operation: 'invalidateRoleCache',
        user_sub: userSub,
      });
    } catch (err) {
      logger.warn('Failed to invalidate role cache — stale cache may persist until TTL', {
        operation: 'invalidateRoleCache',
        user_sub: userSub,
        error: String(err),
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  /**
   * Maps an array of Google group email addresses to a deduplicated array of
   * application roles using the injected RoleMappingConfig.
   * Groups that do not appear in the config are silently ignored.
   */
  private _mapGroupsToRoles(groups: string[]): AppRole[] {
    const roleSet = new Set<AppRole>();

    for (const groupEmail of groups) {
      const mappedRoles = this.config[groupEmail];
      if (mappedRoles) {
        for (const role of mappedRoles) {
          roleSet.add(role);
        }
      }
    }

    return Array.from(roleSet);
  }
}
