/** Adapter boundary for an externally registered OIDC client. */
export interface IdentityProvider {
  readonly name: 'google' | 'apple';
  authorizationUrl(input: { state: string; nonce: string; pkceChallenge: string }): URL;
  exchange(input: { code: string; nonce: string; pkceVerifier: string }): Promise<{
    issuer: string;
    subject: string;
    email?: string;
    emailVerified: boolean;
    emailAuthoritative: boolean;
    name?: string;
  }>;
}
