/**
 * OIDC configuration loaded from environment variables.
 * All variables are required — missing values will throw at startup
 * to prevent silent auth misconfiguration.
 */

function requireEnv(key: string): string {
  const value = import.meta.env[key] as string | undefined
  if (!value) {
    throw new Error(
      `Missing required environment variable: ${key}. ` +
        'Ensure VITE_OIDC_ISSUER, VITE_OIDC_CLIENT_ID, and VITE_OIDC_REDIRECT_URI are set.',
    )
  }
  return value
}

export interface OidcConfig {
  issuer: string
  clientId: string
  redirectUri: string
  scopes: string[]
  authorizationEndpoint: string
}

export function getOidcConfig(): OidcConfig {
  const issuer = requireEnv('VITE_OIDC_ISSUER')
  const clientId = requireEnv('VITE_OIDC_CLIENT_ID')
  const redirectUri = requireEnv('VITE_OIDC_REDIRECT_URI')

  return {
    issuer,
    clientId,
    redirectUri,
    scopes: ['openid', 'email', 'profile'],
    authorizationEndpoint: `${issuer}/o/oauth2/v2/auth`,
  }
}
