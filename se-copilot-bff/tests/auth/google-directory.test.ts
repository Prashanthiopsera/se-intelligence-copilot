/**
 * Unit tests for GoogleDirectoryClient
 *
 * The `googleapis` module is mocked at module level.  All tests run without
 * real network calls and with retrySleepMs = 0 to avoid test slowness.
 *
 * IMPORTANT — jest.mock() is hoisted before variable declarations, so all
 * mock functions are defined INSIDE the factory and exported via __testMocks.
 */

import {
  GoogleDirectoryClient,
  DirectoryApiError,
} from '../../src/auth/google-directory.client';
import {
  FAKE_SERVICE_ACCOUNT_CREDENTIALS,
  DIRECTORY_RESPONSE_SINGLE_GROUP,
  DIRECTORY_RESPONSE_MULTIPLE_GROUPS,
  DIRECTORY_RESPONSE_EMPTY,
  DIRECTORY_RESPONSE_PAGE_1,
  DIRECTORY_RESPONSE_PAGE_2,
  DIRECTORY_RESPONSE_WITH_NULL_EMAIL,
  DIRECTORY_RESPONSE_NO_GROUPS_KEY,
  makeGaxiosError,
} from '../fixtures/role-mapping-fixtures';

// ---------------------------------------------------------------------------
// Module mock — all mock fns defined inside the factory to survive hoisting
// ---------------------------------------------------------------------------

jest.mock('googleapis', () => {
  // These jest.fn() calls are valid inside the factory (jest is a global)
  const groupsListFn = jest.fn();
  const adminFactoryFn = jest.fn(() => ({
    groups: { list: groupsListFn },
  }));
  const JWTConstructor = jest.fn().mockImplementation(
    (opts: unknown) => ({ ...(opts as object), _type: 'mock-jwt' }),
  );

  return {
    google: {
      auth: { JWT: JWTConstructor },
      admin: adminFactoryFn,
    },
    // Expose mocks so tests can configure & inspect them
    __testMocks: {
      groupsList: groupsListFn,
      adminFactory: adminFactoryFn,
      JWT: JWTConstructor,
    },
  };
});

// Access mock references after jest has processed the mock
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { __testMocks } = require('googleapis') as {
  __testMocks: {
    groupsList: jest.Mock;
    adminFactory: jest.Mock;
    JWT: jest.Mock;
  };
};
const { groupsList: mockGroupsList, adminFactory: mockAdminFactory, JWT: MockJWT } = __testMocks;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const USER_EMAIL = 'user@company.com';
const CREDS = FAKE_SERVICE_ACCOUNT_CREDENTIALS;

/** Creates a client with zero retry delays for fast tests */
function makeClient(): GoogleDirectoryClient {
  return new GoogleDirectoryClient(CREDS, { retrySleepMs: 0 });
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('GoogleDirectoryClient', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // -------------------------------------------------------------------------
  // Constructor & auth initialisation
  // -------------------------------------------------------------------------

  describe('constructor', () => {
    it('initialises JWT auth with correct service account email', () => {
      makeClient();
      expect(MockJWT).toHaveBeenCalledWith(
        expect.objectContaining({ email: CREDS.clientEmail }),
      );
    });

    it('initialises JWT auth with correct private key', () => {
      makeClient();
      expect(MockJWT).toHaveBeenCalledWith(
        expect.objectContaining({ key: CREDS.privateKey }),
      );
    });

    it('initialises JWT auth with delegated admin as subject', () => {
      makeClient();
      expect(MockJWT).toHaveBeenCalledWith(
        expect.objectContaining({ subject: CREDS.delegatedAdminEmail }),
      );
    });

    it('initialises JWT auth with correct Directory API scope', () => {
      makeClient();
      expect(MockJWT).toHaveBeenCalledWith(
        expect.objectContaining({
          scopes: expect.arrayContaining([
            'https://www.googleapis.com/auth/admin.directory.group.readonly',
          ]),
        }),
      );
    });

    it('uses a provided auth override instead of creating JWT', async () => {
      jest.clearAllMocks();
      mockGroupsList.mockResolvedValueOnce(DIRECTORY_RESPONSE_EMPTY);
      const mockAuth = { _custom: true };
      new GoogleDirectoryClient(CREDS, { auth: mockAuth, retrySleepMs: 0 });
      // JWT constructor should NOT have been called
      expect(MockJWT).not.toHaveBeenCalled();
    });

    it('creates the admin SDK with the correct API version', async () => {
      mockGroupsList.mockResolvedValueOnce(DIRECTORY_RESPONSE_EMPTY);
      const client = makeClient();
      await client.getUserGroups(USER_EMAIL);
      expect(mockAdminFactory).toHaveBeenCalledWith(
        expect.objectContaining({ version: 'directory_v1' }),
      );
    });
  });

  // -------------------------------------------------------------------------
  // Happy-path group fetching
  // -------------------------------------------------------------------------

  describe('getUserGroups — successful responses', () => {
    it('returns a single group email', async () => {
      mockGroupsList.mockResolvedValueOnce(DIRECTORY_RESPONSE_SINGLE_GROUP);
      const groups = await makeClient().getUserGroups(USER_EMAIL);
      expect(groups).toEqual(['se-team@company.com']);
    });

    it('returns multiple group emails', async () => {
      mockGroupsList.mockResolvedValueOnce(DIRECTORY_RESPONSE_MULTIPLE_GROUPS);
      const groups = await makeClient().getUserGroups(USER_EMAIL);
      expect(groups).toEqual(['se-team@company.com', 'se-managers@company.com']);
    });

    it('returns an empty array when user belongs to no groups', async () => {
      mockGroupsList.mockResolvedValueOnce(DIRECTORY_RESPONSE_EMPTY);
      const groups = await makeClient().getUserGroups(USER_EMAIL);
      expect(groups).toEqual([]);
    });

    it('returns an empty array when response has no groups key', async () => {
      mockGroupsList.mockResolvedValueOnce(DIRECTORY_RESPONSE_NO_GROUPS_KEY);
      const groups = await makeClient().getUserGroups(USER_EMAIL);
      expect(groups).toEqual([]);
    });

    it('filters out group entries with null email', async () => {
      mockGroupsList.mockResolvedValueOnce(DIRECTORY_RESPONSE_WITH_NULL_EMAIL);
      const groups = await makeClient().getUserGroups(USER_EMAIL);
      expect(groups).toEqual(['se-team@company.com']);
    });
  });

  // -------------------------------------------------------------------------
  // Pagination
  // -------------------------------------------------------------------------

  describe('getUserGroups — pagination', () => {
    it('fetches all pages and merges results', async () => {
      mockGroupsList
        .mockResolvedValueOnce(DIRECTORY_RESPONSE_PAGE_1)
        .mockResolvedValueOnce(DIRECTORY_RESPONSE_PAGE_2);

      const groups = await makeClient().getUserGroups(USER_EMAIL);
      expect(groups).toEqual(['se-team@company.com', 'se-managers@company.com']);
    });

    it('passes pageToken to the second call', async () => {
      mockGroupsList
        .mockResolvedValueOnce(DIRECTORY_RESPONSE_PAGE_1)
        .mockResolvedValueOnce(DIRECTORY_RESPONSE_PAGE_2);

      await makeClient().getUserGroups(USER_EMAIL);

      expect(mockGroupsList).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ pageToken: 'next-page-token-abc123' }),
      );
    });

    it('makes two API calls for a two-page response', async () => {
      mockGroupsList
        .mockResolvedValueOnce(DIRECTORY_RESPONSE_PAGE_1)
        .mockResolvedValueOnce(DIRECTORY_RESPONSE_PAGE_2);

      await makeClient().getUserGroups(USER_EMAIL);
      expect(mockGroupsList).toHaveBeenCalledTimes(2);
    });
  });

  // -------------------------------------------------------------------------
  // Error handling — 403
  // -------------------------------------------------------------------------

  describe('getUserGroups — 403 Forbidden', () => {
    it('throws DirectoryApiError with status 403', async () => {
      mockGroupsList.mockRejectedValueOnce(makeGaxiosError(403, 'Insufficient Permission'));
      await expect(makeClient().getUserGroups(USER_EMAIL)).rejects.toThrow(DirectoryApiError);
    });

    it('includes the status code 403 in the thrown error', async () => {
      mockGroupsList.mockRejectedValueOnce(makeGaxiosError(403, 'Insufficient Permission'));
      await expect(makeClient().getUserGroups(USER_EMAIL)).rejects.toMatchObject({
        statusCode: 403,
      });
    });

    it('does NOT retry on 403 — only one API call made', async () => {
      mockGroupsList.mockRejectedValue(makeGaxiosError(403, 'Insufficient Permission'));
      await expect(makeClient().getUserGroups(USER_EMAIL)).rejects.toThrow(DirectoryApiError);
      expect(mockGroupsList).toHaveBeenCalledTimes(1);
    });
  });

  // -------------------------------------------------------------------------
  // Error handling — 429
  // -------------------------------------------------------------------------

  describe('getUserGroups — 429 Too Many Requests', () => {
    it('retries and succeeds on second attempt after 429', async () => {
      mockGroupsList
        .mockRejectedValueOnce(makeGaxiosError(429, 'Rate Limited'))
        .mockResolvedValueOnce(DIRECTORY_RESPONSE_SINGLE_GROUP);

      const groups = await makeClient().getUserGroups(USER_EMAIL);
      expect(groups).toEqual(['se-team@company.com']);
    });

    it('retries and succeeds on third attempt after two 429s', async () => {
      mockGroupsList
        .mockRejectedValueOnce(makeGaxiosError(429, 'Rate Limited'))
        .mockRejectedValueOnce(makeGaxiosError(429, 'Rate Limited'))
        .mockResolvedValueOnce(DIRECTORY_RESPONSE_SINGLE_GROUP);

      const groups = await makeClient().getUserGroups(USER_EMAIL);
      expect(groups).toEqual(['se-team@company.com']);
    });

    it('throws DirectoryApiError with status 429 after 3 consecutive rate-limit failures', async () => {
      mockGroupsList.mockRejectedValue(makeGaxiosError(429, 'Rate Limited'));

      await expect(makeClient().getUserGroups(USER_EMAIL)).rejects.toMatchObject({
        statusCode: 429,
      });
    });

    it('makes exactly 3 attempts before giving up on persistent 429', async () => {
      mockGroupsList.mockRejectedValue(makeGaxiosError(429, 'Rate Limited'));
      await expect(makeClient().getUserGroups(USER_EMAIL)).rejects.toThrow(DirectoryApiError);
      expect(mockGroupsList).toHaveBeenCalledTimes(3);
    });
  });

  // -------------------------------------------------------------------------
  // Error handling — 5xx
  // -------------------------------------------------------------------------

  describe('getUserGroups — 5xx Server Errors', () => {
    it('retries once on 500 and succeeds', async () => {
      mockGroupsList
        .mockRejectedValueOnce(makeGaxiosError(500, 'Internal Server Error'))
        .mockResolvedValueOnce(DIRECTORY_RESPONSE_SINGLE_GROUP);

      const groups = await makeClient().getUserGroups(USER_EMAIL);
      expect(groups).toEqual(['se-team@company.com']);
    });

    it('retries once on 502 and succeeds', async () => {
      mockGroupsList
        .mockRejectedValueOnce(makeGaxiosError(502, 'Bad Gateway'))
        .mockResolvedValueOnce(DIRECTORY_RESPONSE_SINGLE_GROUP);

      const groups = await makeClient().getUserGroups(USER_EMAIL);
      expect(groups).toEqual(['se-team@company.com']);
    });

    it('retries once on 503 and succeeds', async () => {
      mockGroupsList
        .mockRejectedValueOnce(makeGaxiosError(503, 'Service Unavailable'))
        .mockResolvedValueOnce(DIRECTORY_RESPONSE_SINGLE_GROUP);

      const groups = await makeClient().getUserGroups(USER_EMAIL);
      expect(groups).toEqual(['se-team@company.com']);
    });

    it('throws DirectoryApiError with the 5xx status after 2 consecutive failures', async () => {
      mockGroupsList.mockRejectedValue(makeGaxiosError(500, 'Internal Server Error'));

      await expect(makeClient().getUserGroups(USER_EMAIL)).rejects.toMatchObject({
        statusCode: 500,
      });
    });

    it('makes exactly 2 attempts before giving up on persistent 5xx', async () => {
      mockGroupsList.mockRejectedValue(makeGaxiosError(500, 'Internal Server Error'));
      await expect(makeClient().getUserGroups(USER_EMAIL)).rejects.toThrow(DirectoryApiError);
      expect(mockGroupsList).toHaveBeenCalledTimes(2);
    });
  });

  // -------------------------------------------------------------------------
  // Non-transient errors
  // -------------------------------------------------------------------------

  describe('getUserGroups — non-transient errors', () => {
    it('re-throws unknown errors immediately without retry', async () => {
      const unknownErr = new Error('DNS resolution failed');
      mockGroupsList.mockRejectedValue(unknownErr);

      await expect(makeClient().getUserGroups(USER_EMAIL)).rejects.toThrow('DNS resolution failed');
      expect(mockGroupsList).toHaveBeenCalledTimes(1);
    });
  });
});
