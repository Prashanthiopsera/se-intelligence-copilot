import type { FastifyReply, FastifyRequest } from 'fastify';
import type Redis from 'ioredis';
import { TokenService } from './token.service';
import { getRedisClient } from '../redis/client';
import {
  UserClaims,
  RefreshTokenRecord,
  CookieConfig,
  COOKIE_NAMES,
  TOKEN_TTL,
} from '../types/auth.types';
import { HttpErrors } from '../errors/http-errors';

/** Cookie format: <family_id>.<raw_token>  – family_id enables O(1) Redis lookup */
const REFRESH_COOKIE_SEPARATOR = '.';

/** Redis key prefix for refresh token records */
const REDIS_KEY_PREFIX = 'refresh_tokens:';

function redisKey(familyId: string): string {
  return `${REDIS_KEY_PREFIX}${familyId}`;
}

/**
 * Base cookie attributes applied to every cookie this service sets.
 * SameSite=Strict prevents CSRF; Secure and HttpOnly prevent XSS token theft.
 */
const BASE_COOKIE_CONFIG: CookieConfig = {
  httpOnly: true,
  secure: true,
  sameSite: 'Strict',
  path: '/',
};

/**
 * Serialize a cookie value from the parsed family_id and raw refresh token.
 */
export function buildRefreshCookieValue(familyId: string, rawToken: string): string {
  return `${familyId}${REFRESH_COOKIE_SEPARATOR}${rawToken}`;
}

/**
 * Parse the refresh-token cookie value back into its parts.
 * Returns null if the value is malformed.
 */
export function parseRefreshCookieValue(
  value: string
): { familyId: string; rawToken: string } | null {
  const idx = value.indexOf(REFRESH_COOKIE_SEPARATOR);
  if (idx < 1) return null;
  const familyId = value.substring(0, idx);
  const rawToken = value.substring(idx + 1);
  if (!familyId || !rawToken) return null;
  return { familyId, rawToken };
}

/**
 * Manages the full session lifecycle: creation, validation (via middleware),
 * transparent refresh, and logout.
 */
export class SessionService {
  private readonly tokenService: TokenService;
  private readonly redis: Redis;
  private readonly domain: string | undefined;

  constructor(tokenService?: TokenService, redisClient?: Redis) {
    this.tokenService = tokenService ?? new TokenService();
    this.redis = redisClient ?? getRedisClient();
    this.domain = process.env.APP_DOMAIN;
  }

  // ─── Cookie helpers ───────────────────────────────────────────────────────

  private accessCookieOptions(maxAge?: number): CookieConfig {
    return {
      ...BASE_COOKIE_CONFIG,
      maxAge: maxAge ?? TOKEN_TTL.ACCESS,
      ...(this.domain ? { domain: this.domain } : {}),
    };
  }

  private refreshCookieOptions(maxAge?: number): CookieConfig {
    return {
      ...BASE_COOKIE_CONFIG,
      maxAge: maxAge ?? TOKEN_TTL.REFRESH,
      ...(this.domain ? { domain: this.domain } : {}),
    };
  }

  private setCookies(
    reply: FastifyReply,
    accessToken: string,
    refreshCookieValue: string
  ): void {
    const accessOpts = this.accessCookieOptions();
    const refreshOpts = this.refreshCookieOptions();

    reply.setCookie(COOKIE_NAMES.ACCESS_TOKEN, accessToken, accessOpts as Parameters<typeof reply.setCookie>[2]);
    reply.setCookie(COOKIE_NAMES.REFRESH_TOKEN, refreshCookieValue, refreshOpts as Parameters<typeof reply.setCookie>[2]);
  }

  private clearCookies(reply: FastifyReply): void {
    const clearOpts = { ...BASE_COOKIE_CONFIG, maxAge: 0 };
    reply.setCookie(COOKIE_NAMES.ACCESS_TOKEN, '', clearOpts as Parameters<typeof reply.setCookie>[2]);
    reply.setCookie(COOKIE_NAMES.REFRESH_TOKEN, '', clearOpts as Parameters<typeof reply.setCookie>[2]);
  }

  // ─── Redis helpers ────────────────────────────────────────────────────────

  private async storeRefreshRecord(record: RefreshTokenRecord): Promise<void> {
    const key = redisKey(record.family_id);
    const ttl = record.expires_at - Math.floor(Date.now() / 1000);
    if (ttl <= 0) return; // Already expired — nothing to store
    await this.redis.set(key, JSON.stringify(record), 'EX', ttl);
  }

  private async loadRefreshRecord(familyId: string): Promise<RefreshTokenRecord | null> {
    const raw = await this.redis.get(redisKey(familyId));
    if (!raw) return null;
    try {
      return JSON.parse(raw) as RefreshTokenRecord;
    } catch {
      return null;
    }
  }

  private async deleteRefreshRecord(familyId: string): Promise<void> {
    await this.redis.del(redisKey(familyId));
  }

  // ─── Public API ──────────────────────────────────────────────────────────

  /**
   * Creates a new session after successful OIDC authentication.
   * Signs an access JWT, generates a refresh token, persists the refresh record
   * in Redis, and sets both httpOnly cookies on the response.
   */
  async createSession(reply: FastifyReply, userClaims: UserClaims): Promise<void> {
    const now = Math.floor(Date.now() / 1000);

    // Sign the access JWT
    const accessToken = await this.tokenService.signAccessToken(userClaims);

    // Generate refresh token and its family
    const rawRefreshToken = this.tokenService.generateRefreshToken();
    const familyId = this.tokenService.generateFamilyId();
    const tokenHash = this.tokenService.hashRefreshToken(rawRefreshToken);

    const record: RefreshTokenRecord = {
      token_hash: tokenHash,
      family_id: familyId,
      user_sub: userClaims.sub,
      user_email: userClaims.email,
      user_name: userClaims.name,
      expires_at: now + TOKEN_TTL.REFRESH,
      rotated_from: null,
      created_at: now,
    };

    await this.storeRefreshRecord(record);

    const refreshCookieValue = buildRefreshCookieValue(familyId, rawRefreshToken);
    this.setCookies(reply, accessToken, refreshCookieValue);
  }

  /**
   * Rotates the refresh token and issues a new access JWT.
   *
   * Security properties:
   *  • Old refresh token is invalidated immediately.
   *  • Previous token hash is kept for TOKEN_TTL.REFRESH_GRACE seconds to
   *    handle concurrent requests that arrive with the same refresh token.
   *  • Replay of any token that does not match the current or grace-window hash
   *    triggers full family revocation and a TOKEN_REPLAY_DETECTED error.
   *
   * @throws HttpError on any failure (expired, replay, Redis unavailable, etc.)
   */
  async refreshSession(req: FastifyRequest, reply: FastifyReply): Promise<void> {
    const cookies = (req as FastifyRequest & { cookies: Record<string, string> }).cookies;
    const refreshCookie = cookies?.[COOKIE_NAMES.REFRESH_TOKEN];

    if (!refreshCookie) {
      throw HttpErrors.sessionRequired();
    }

    const parsed = parseRefreshCookieValue(refreshCookie);
    if (!parsed) {
      throw HttpErrors.invalidToken();
    }

    const { familyId, rawToken } = parsed;
    const now = Math.floor(Date.now() / 1000);

    let record: RefreshTokenRecord | null;
    try {
      record = await this.loadRefreshRecord(familyId);
    } catch (redisErr) {
      throw HttpErrors.sessionRefreshUnavailable();
    }

    if (!record) {
      // Family not found — token either expired naturally or was already revoked
      throw HttpErrors.refreshTokenExpired();
    }

    if (record.expires_at < now) {
      await this.deleteRefreshRecord(familyId);
      throw HttpErrors.refreshTokenExpired();
    }

    const matchesCurrent = this.tokenService.verifyRefreshToken(rawToken, record.token_hash);
    const withinGrace =
      record.previous_token_hash !== undefined &&
      record.rotated_at !== undefined &&
      now - record.rotated_at <= TOKEN_TTL.REFRESH_GRACE &&
      this.tokenService.verifyRefreshToken(rawToken, record.previous_token_hash);

    if (!matchesCurrent && !withinGrace) {
      // Token replay detected — revoke the entire family
      await this.deleteRefreshRecord(familyId);
      // TODO WO-008: emit audit event TOKEN_REPLAY_DETECTED
      throw HttpErrors.tokenReplayDetected();
    }

    if (withinGrace && !matchesCurrent) {
      // Still within the grace window: re-issue the access JWT from stored claims
      // but do NOT rotate the refresh token again (avoid double-rotation loop)
      const accessToken = await this.tokenService.signAccessToken({
        sub: record.user_sub,
        email: record.user_email,
        name: record.user_name,
        roles: [],
      });
      const currentRefreshCookieValue = buildRefreshCookieValue(familyId, rawToken);
      this.setCookies(reply, accessToken, currentRefreshCookieValue);
      return;
    }

    // Normal rotation path: generate a new refresh token
    const newRawToken = this.tokenService.generateRefreshToken();
    const newTokenHash = this.tokenService.hashRefreshToken(newRawToken);

    const updatedRecord: RefreshTokenRecord = {
      ...record,
      token_hash: newTokenHash,
      rotated_from: record.token_hash,
      previous_token_hash: record.token_hash,
      rotated_at: now,
    };

    try {
      await this.storeRefreshRecord(updatedRecord);
    } catch {
      throw HttpErrors.sessionRefreshUnavailable();
    }

    const userClaims: UserClaims = {
      sub: record.user_sub,
      email: record.user_email,
      name: record.user_name,
      roles: [],
    };
    const newAccessToken = await this.tokenService.signAccessToken(userClaims);
    const newRefreshCookieValue = buildRefreshCookieValue(familyId, newRawToken);
    this.setCookies(reply, newAccessToken, newRefreshCookieValue);
  }

  /**
   * Terminates the session by revoking the refresh token in Redis and
   * clearing both cookies with Max-Age=0.
   *
   * @throws HttpError(401, NO_ACTIVE_SESSION) if no refresh-token cookie is present.
   */
  async destroySession(req: FastifyRequest, reply: FastifyReply): Promise<void> {
    const cookies = (req as FastifyRequest & { cookies: Record<string, string> }).cookies;
    const refreshCookie = cookies?.[COOKIE_NAMES.REFRESH_TOKEN];

    if (!refreshCookie) {
      throw HttpErrors.noActiveSession();
    }

    const parsed = parseRefreshCookieValue(refreshCookie);
    if (parsed) {
      try {
        await this.deleteRefreshRecord(parsed.familyId);
      } catch {
        // Best-effort: log but do not block logout
        // In production, surface this via the structured logger
      }
    }

    this.clearCookies(reply);
  }
}
