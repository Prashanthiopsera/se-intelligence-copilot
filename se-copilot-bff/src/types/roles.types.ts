/**
 * Application roles derived from Google Workspace group memberships.
 * These correspond to the five application roles in the SE Intelligence Copilot.
 */
export enum AppRole {
  SE = 'SE',
  SE_Manager = 'SE_Manager',
  Pre_Sales_Leader = 'Pre_Sales_Leader',
  Compliance_Officer = 'Compliance_Officer',
  Admin = 'Admin',
}

/**
 * Maps Google Workspace group email addresses to one or more application roles.
 * Example:
 *   {
 *     "se-team@company.com": ["SE"],
 *     "se-managers@company.com": ["SE_Manager", "SE"]
 *   }
 */
export type RoleMappingConfig = Record<string, AppRole[]>;

/**
 * JWT payload containing user identity and resolved application roles.
 */
export interface JwtPayload {
  /** Google subject identifier (immutable user ID) */
  sub: string;
  /** User's primary email address */
  email: string;
  /** Display name from Google profile */
  name?: string;
  /** Resolved application roles (empty array if user has no mapped groups) */
  roles: AppRole[];
  /** Issued-at timestamp (seconds since epoch) */
  iat?: number;
  /** Expiration timestamp (seconds since epoch) */
  exp?: number;
}

/**
 * Google service account credentials for domain-wide delegation.
 * These must be loaded from secrets manager at runtime — never hardcoded.
 */
export interface GoogleServiceAccountCredentials {
  clientEmail: string;
  privateKey: string;
  /** Admin account to impersonate for domain-wide delegation */
  delegatedAdminEmail: string;
}
