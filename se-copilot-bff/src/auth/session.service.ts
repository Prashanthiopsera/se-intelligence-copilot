import jwt from 'jsonwebtoken';
import { logger } from '../logger';
import { AppRole, JwtPayload } from '../types/roles.types';
import { RoleMappingService } from './role-mapping.service';

/** Default JWT access-token lifetime: 15 minutes */
const DEFAULT_JWT_TTL_SECONDS = 900;

/** Default refresh-token lifetime: 8 hours */
const DEFAULT_REFRESH_TTL_SECONDS = 8 * 60 * 60;

export interface OidcUserInfo {
  /** Google subject identifier (immutable) */
  sub: string;
  /** Primary email address */
  email: string;
  /** Display name */
  name?: string;
  /** Groups from the OIDC ID token, if present (fast-path for role resolution) */
  groups?: string[];
}

export interface SessionToken {
  /** Signed JWT access token */
  accessToken: string;
  /** Opaque refresh token (rotate-on-use) */
  refreshToken: string;
  /** Unix timestamp (seconds) when the access token expires */
  expiresAt: number;
}

/**
 * Refresh-token record stored in Redis.
 * Carries a `roles` snapshot so the access token can be re-issued with the
 * same roles on refresh without re-querying the Directory API.
 */
export interface RefreshTokenRecord {
  userSub: string;
  email: string;
  name?: string;
  /** Snapshot of roles at session creation; updated on role-cache invalidation */
  roles: AppRole[];
  createdAt: number;
}

/**
 * Manages session JWT lifecycle.
 *
 * WO-003 change: `createSession` now calls `RoleMappingService.resolveRoles()`
 * and embeds the resulting roles array in the JWT payload.
 */
export class SessionService {
  constructor(
    private readonly jwtSecret: string,
    private readonly jwtTtlSeconds: number = DEFAULT_JWT_TTL_SECONDS,
    private readonly roleMappingService: RoleMappingService,
  ) {}

  /**
   * Creates a signed JWT session for the authenticated user.
   * Calls the role-mapping service to resolve and embed roles into the token.
   */
  async createSession(userInfo: OidcUserInfo): Promise<SessionToken> {
    const roles = await this.roleMappingService.resolveRoles(
      userInfo.sub,
      userInfo.email,
      userInfo.groups,
    );

    const payload: JwtPayload = {
      sub: userInfo.sub,
      email: userInfo.email,
      ...(userInfo.name !== undefined ? { name: userInfo.name } : {}),
      roles,
    };

    const accessToken = jwt.sign(payload, this.jwtSecret, {
      expiresIn: this.jwtTtlSeconds,
    });

    const decoded = jwt.decode(accessToken) as { exp: number };

    // Refresh token is a simple opaque token (in production, stored in Redis
    // with the RefreshTokenRecord; the record carries roles so refresh can
    // re-issue the access token without a new Directory API call).
    const refreshPayload: RefreshTokenRecord = {
      userSub: userInfo.sub,
      email: userInfo.email,
      ...(userInfo.name !== undefined ? { name: userInfo.name } : {}),
      roles,
      createdAt: Math.floor(Date.now() / 1000),
    };

    const refreshToken = jwt.sign(refreshPayload, this.jwtSecret, {
      expiresIn: DEFAULT_REFRESH_TTL_SECONDS,
    });

    logger.info('Session created', {
      operation: 'createSession',
      user_sub: userInfo.sub,
      roles,
      expires_at: decoded.exp,
    });

    return {
      accessToken,
      refreshToken,
      expiresAt: decoded.exp,
    };
  }

  /**
   * Verifies a signed JWT access token and returns its payload.
   * @throws {JsonWebTokenError | TokenExpiredError} on invalid or expired token
   */
  verifySession(accessToken: string): JwtPayload {
    return jwt.verify(accessToken, this.jwtSecret) as JwtPayload;
  }

  /**
   * Refreshes an access token from a valid refresh token.
   * Uses the roles snapshot stored in the refresh token to avoid a new
   * Directory API call for every token refresh.
   */
  async refreshSession(refreshToken: string): Promise<SessionToken> {
    const record = jwt.verify(refreshToken, this.jwtSecret) as RefreshTokenRecord;

    const payload: JwtPayload = {
      sub: record.userSub,
      email: record.email,
      ...(record.name !== undefined ? { name: record.name } : {}),
      roles: record.roles ?? [],
    };

    const newAccessToken = jwt.sign(payload, this.jwtSecret, {
      expiresIn: this.jwtTtlSeconds,
    });

    const decoded = jwt.decode(newAccessToken) as { exp: number };

    // Rotate the refresh token (new one carries the same role snapshot)
    const newRefreshToken = jwt.sign(
      { ...record, createdAt: Math.floor(Date.now() / 1000) },
      this.jwtSecret,
      { expiresIn: DEFAULT_REFRESH_TTL_SECONDS },
    );

    logger.info('Session refreshed', {
      operation: 'refreshSession',
      user_sub: record.userSub,
      roles: record.roles,
      expires_at: decoded.exp,
    });

    return {
      accessToken: newAccessToken,
      refreshToken: newRefreshToken,
      expiresAt: decoded.exp,
    };
  }

  /**
   * Destroys a user session by invalidating the role cache.
   * The refresh token is not stored here (that is handled by the HTTP layer
   * via httpOnly cookie clearing); this call ensures the next login re-fetches
   * fresh group memberships.
   */
  async destroySession(userSub: string): Promise<void> {
    await this.roleMappingService.invalidateRoleCache(userSub);
    logger.info('Session destroyed', { operation: 'destroySession', user_sub: userSub });
  }
}
