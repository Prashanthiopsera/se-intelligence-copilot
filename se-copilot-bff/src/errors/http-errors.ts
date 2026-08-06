/**
 * Structured error response body sent to the client.
 */
export interface ErrorResponse {
  status: number;
  error_code: string;
  message: string;
}

/**
 * Base HTTP error class.  Carry a machine-readable error_code alongside the
 * human-readable message so the SPA can branch on the code without parsing text.
 */
export class HttpError extends Error {
  public readonly status: number;
  public readonly error_code: string;

  constructor(status: number, error_code: string, message: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.error_code = error_code;
  }

  toResponse(): ErrorResponse {
    return { status: this.status, error_code: this.error_code, message: this.message };
  }
}

/**
 * Factory helpers — one per error scenario defined in the WO API contracts.
 */
export const HttpErrors = {
  /** No session cookie present on the request */
  sessionRequired: (): HttpError =>
    new HttpError(401, 'SESSION_REQUIRED', 'Session required'),

  /** Cookie present but JWT is malformed or signature invalid */
  invalidToken: (): HttpError =>
    new HttpError(401, 'INVALID_TOKEN', 'Invalid token'),

  /** Access JWT expired and no refresh token is present */
  sessionExpired: (): HttpError =>
    new HttpError(401, 'SESSION_EXPIRED', 'Session expired'),

  /** Refresh token has passed its 8-hour TTL */
  refreshTokenExpired: (): HttpError =>
    new HttpError(401, 'REFRESH_TOKEN_EXPIRED', 'Refresh token expired'),

  /** Replay of a previously rotated token — entire family revoked */
  tokenReplayDetected: (): HttpError =>
    new HttpError(401, 'TOKEN_REPLAY_DETECTED', 'Token replay detected — session revoked'),

  /** Redis is unavailable; refresh cannot be completed */
  sessionRefreshUnavailable: (): HttpError =>
    new HttpError(401, 'SESSION_REFRESH_UNAVAILABLE', 'Session refresh unavailable — please re-authenticate'),

  /** POST /auth/logout called with no active session */
  noActiveSession: (): HttpError =>
    new HttpError(401, 'NO_ACTIVE_SESSION', 'No active session to terminate'),

  /** Generic refresh failure with caller-supplied reason */
  refreshFailed: (reason: string): HttpError =>
    new HttpError(401, 'REFRESH_FAILED', reason),

  /** Generic 500 */
  internalServerError: (message = 'Internal server error'): HttpError =>
    new HttpError(500, 'INTERNAL_SERVER_ERROR', message),
};
