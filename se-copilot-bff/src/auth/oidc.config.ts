import { Issuer, Client, generators } from 'openid-client';

export interface OidcConfig {
  issuerUrl: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  scopes: string[];
}

let oidcClient: Client | null = null;

/**
 * Loads OIDC configuration from environment variables.
 */
export function getOidcConfig(): OidcConfig {
  const issuerUrl = process.env.OIDC_ISSUER_URL ?? 'https://accounts.google.com';
  const clientId = process.env.OIDC_CLIENT_ID ?? '';
  const clientSecret = process.env.OIDC_CLIENT_SECRET ?? '';
  const redirectUri = process.env.OIDC_REDIRECT_URI ?? 'http://localhost:3000/auth/callback';
  const scopes = (process.env.OIDC_SCOPES ?? 'openid email profile').split(' ');

  if (!clientId || !clientSecret) {
    throw new Error(
      'OIDC_CLIENT_ID and OIDC_CLIENT_SECRET environment variables are required'
    );
  }

  return { issuerUrl, clientId, clientSecret, redirectUri, scopes };
}

/**
 * Discovers the OIDC provider and returns a configured openid-client Client.
 * The result is cached for the application lifetime.
 */
export async function getOidcClient(): Promise<Client> {
  if (oidcClient) {
    return oidcClient;
  }

  const config = getOidcConfig();
  const issuer = await Issuer.discover(config.issuerUrl);

  oidcClient = new issuer.Client({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    redirect_uris: [config.redirectUri],
    response_types: ['code'],
  });

  return oidcClient;
}

/**
 * Generates the PKCE code verifier and challenge pair for an authorization request.
 */
export function generatePkce(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = generators.codeVerifier();
  const codeChallenge = generators.codeChallenge(codeVerifier);
  return { codeVerifier, codeChallenge };
}
