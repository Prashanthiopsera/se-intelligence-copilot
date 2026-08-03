/**
 * Structured HTTP error classes for the SE Intelligence Copilot BFF.
 *
 * Policy A10 compliance:
 * - toJSON() NEVER includes stack traces, raw tokens, or client_secret.
 * - Error messages are actionable for the caller but do not expose internals.
 * - All error responses use the { status, error_code, message } shape.
 */

import { AuthError } from '../types/auth.types';

/**
 * Raised when an authentication attempt fails (wrong/expired credentials, token
 * validation failure, state mismatch, etc.).  Maps to HTTP 401 Unauthorized.
 */
export class AuthenticationError extends Error {
  public readonly status: number = 401;
  public readonly errorCode: string;

  constructor(
    message: string,
    errorCode: string = 'AUTHENTICATION_FAILED',
  ) {
    super(message);
    this.name = 'AuthenticationError';
    this.errorCode = errorCode;
    // Ensure correct prototype chain for instanceof checks after transpilation.
    Object.setPrototypeOf(this, AuthenticationError.prototype);
  }

  /**
   * Returns a safe, structured JSON representation of this error.
   * Stack traces and internal state are intentionally excluded.
   */
  toJSON(): AuthError {
    return {
      status: this.status,
      error_code: this.errorCode,
      message: this.message,
    };
  }
}

/**
 * Raised when the authenticated user lacks permission to access a resource.
 * Maps to HTTP 403 Forbidden.
 */
export class AuthorizationError extends Error {
  public readonly status: number = 403;
  public readonly errorCode: string;

  constructor(
    message: string,
    errorCode: string = 'AUTHORIZATION_FAILED',
  ) {
    super(message);
    this.name = 'AuthorizationError';
    this.errorCode = errorCode;
    Object.setPrototypeOf(this, AuthorizationError.prototype);
  }

  toJSON(): AuthError {
    return {
      status: this.status,
      error_code: this.errorCode,
      message: this.message,
    };
  }
}

/**
 * Raised when the upstream Google OIDC provider is unreachable or returns an error.
 * Maps to HTTP 503 Service Unavailable. Triggers an operational alert.
 */
export class IdentityProviderError extends Error {
  public readonly status: number = 503;
  public readonly errorCode: string = 'IDENTITY_PROVIDER_UNAVAILABLE';

  constructor(
    message: string = 'The identity provider is temporarily unavailable. Please try again.',
  ) {
    super(message);
    this.name = 'IdentityProviderError';
    Object.setPrototypeOf(this, IdentityProviderError.prototype);
  }

  toJSON(): AuthError {
    return {
      status: this.status,
      error_code: this.errorCode,
      message: this.message,
    };
  }
}
