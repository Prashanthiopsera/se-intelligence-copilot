import { google } from 'googleapis';
import { logger } from '../logger';
import { GoogleServiceAccountCredentials } from '../types/roles.types';

/** Scopes required for listing group memberships via the Admin SDK */
const DIRECTORY_SCOPES = [
  'https://www.googleapis.com/auth/admin.directory.group.readonly',
];

/**
 * Structured error thrown by GoogleDirectoryClient on unrecoverable API failures.
 */
export class DirectoryApiError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly context: { userEmail: string; attempt: number },
  ) {
    super(message);
    this.name = 'DirectoryApiError';
  }
}

/**
 * Options for GoogleDirectoryClient.
 */
export interface GoogleDirectoryClientOptions {
  /**
   * Base delay in milliseconds used for exponential backoff on 429 responses.
   * Defaults to 100 ms. Pass 0 in unit tests to skip delays.
   */
  retrySleepMs?: number;
  /**
   * Pre-configured auth client (for integration tests / dependency injection).
   * When provided the credentials-based JWT auth is NOT created.
   */
  auth?: unknown;
}

/**
 * Wraps the Google Admin SDK Directory API.
 *
 * Retry behaviour:
 *   - 403 Forbidden   → thrown immediately (no retry)
 *   - 429 Too Many    → up to 3 total attempts with exponential backoff
 *   - 5xx Server Err  → 1 retry (2 total attempts)
 *   - Other errors    → thrown immediately
 */
export class GoogleDirectoryClient {
  private readonly auth: unknown;
  private readonly retrySleepMs: number;

  constructor(
    private readonly credentials: GoogleServiceAccountCredentials,
    options: GoogleDirectoryClientOptions = {},
  ) {
    this.retrySleepMs = options.retrySleepMs ?? 100;

    if (options.auth) {
      this.auth = options.auth;
    } else {
      this.auth = new google.auth.JWT({
        email: credentials.clientEmail,
        key: credentials.privateKey,
        scopes: DIRECTORY_SCOPES,
        subject: credentials.delegatedAdminEmail,
      });
    }
  }

  /**
   * Fetches all Google Workspace group emails that `userEmail` belongs to,
   * handling pagination automatically.
   *
   * @throws {DirectoryApiError} on unrecoverable API errors
   */
  async getUserGroups(userEmail: string): Promise<string[]> {
    let attempts429 = 0;
    let attempts5xx = 0;

    // eslint-disable-next-line no-constant-condition
    while (true) {
      try {
        return await this._fetchAllGroups(userEmail);
      } catch (err: unknown) {
        const status = this._extractStatus(err);

        if (status === 403) {
          logger.error('Google Directory API: insufficient permissions', {
            operation: 'getUserGroups',
            user_email: userEmail,
            service_account: this.credentials.clientEmail,
            required_scopes: DIRECTORY_SCOPES,
            error_code: 403,
          });
          throw new DirectoryApiError(
            `Google Directory API: insufficient permissions for ${userEmail}. ` +
              `Service account: ${this.credentials.clientEmail}. ` +
              `Required scopes: ${DIRECTORY_SCOPES.join(', ')}`,
            403,
            { userEmail, attempt: attempts429 + attempts5xx },
          );
        }

        if (status === 429) {
          attempts429 += 1;
          if (attempts429 >= 3) {
            logger.error('Google Directory API: rate limit exceeded after max retries', {
              operation: 'getUserGroups',
              user_email: userEmail,
              attempts: attempts429,
              error_code: 429,
            });
            throw new DirectoryApiError(
              `Google Directory API: rate limit exceeded for ${userEmail} after ${attempts429} attempts`,
              429,
              { userEmail, attempt: attempts429 },
            );
          }
          const delay = Math.pow(2, attempts429) * this.retrySleepMs;
          logger.warn('Google Directory API: rate limited, retrying', {
            operation: 'getUserGroups',
            user_email: userEmail,
            attempt: attempts429,
            delay_ms: delay,
          });
          await this._sleep(delay);
          continue;
        }

        if (typeof status === 'number' && status >= 500) {
          attempts5xx += 1;
          if (attempts5xx >= 2) {
            logger.error('Google Directory API: server error after retry', {
              operation: 'getUserGroups',
              user_email: userEmail,
              error_code: status,
              attempts: attempts5xx,
            });
            throw new DirectoryApiError(
              `Google Directory API: server error ${status} for ${userEmail} after ${attempts5xx} attempts`,
              status,
              { userEmail, attempt: attempts5xx },
            );
          }
          logger.warn('Google Directory API: server error, retrying once', {
            operation: 'getUserGroups',
            user_email: userEmail,
            error_code: status,
          });
          await this._sleep(this.retrySleepMs * 5);
          continue;
        }

        // Unexpected error — propagate immediately
        throw err;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  /**
   * Executes the paginated groups.list call until all pages are retrieved.
   */
  private async _fetchAllGroups(userEmail: string): Promise<string[]> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const admin = google.admin({ version: 'directory_v1', auth: this.auth as any });
    const groups: string[] = [];
    let pageToken: string | undefined;

    do {
      const response = await admin.groups.list({
        userKey: userEmail,
        ...(pageToken ? { pageToken } : {}),
      });

      const data = response.data;
      if (data.groups) {
        for (const group of data.groups) {
          if (group.email) {
            groups.push(group.email);
          }
        }
      }
      pageToken = data.nextPageToken ?? undefined;
    } while (pageToken);

    return groups;
  }

  /** Extracts a numeric HTTP status code from a gaxios / googleapis error. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private _extractStatus(err: unknown): number | undefined {
    if (err !== null && typeof err === 'object') {
      const e = err as Record<string, unknown>;
      // gaxios errors expose status on response
      if (e['response'] && typeof e['response'] === 'object') {
        const resp = e['response'] as Record<string, unknown>;
        if (typeof resp['status'] === 'number') return resp['status'];
      }
      // Some errors expose code directly
      if (typeof e['code'] === 'number') return e['code'];
    }
    return undefined;
  }

  private _sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}
