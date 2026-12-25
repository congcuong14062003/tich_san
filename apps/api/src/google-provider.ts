import { Injectable } from '@nestjs/common';
import { createHash, createPublicKey, verify, type JsonWebKey } from 'node:crypto';
import { Config } from './config';
import type { IdentityProvider } from './identity-provider';

type Claims = {
  iss?: unknown; aud?: unknown; azp?: unknown; exp?: unknown; iat?: unknown;
  nonce?: unknown; sub?: unknown; email?: unknown; email_verified?: unknown; hd?: unknown; name?: unknown;
};

export function googleClaims(payload: Claims, clientId: string, nonce: string, now = Math.floor(Date.now() / 1000)) {
  if (!['https://accounts.google.com', 'accounts.google.com'].includes(String(payload.iss)) ||
    payload.aud !== clientId || (payload.azp !== undefined && payload.azp !== clientId) ||
    typeof payload.exp !== 'number' || payload.exp <= now ||
    typeof payload.iat !== 'number' || payload.iat > now + 60 ||
    payload.nonce !== nonce || typeof payload.sub !== 'string' || !/^[A-Za-z0-9_-]{1,255}$/.test(payload.sub) ||
    payload.email_verified !== true || typeof payload.email !== 'string') throw new Error('Invalid Google identity');
  const email = payload.email.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Invalid Google email');
  return {
    issuer: 'https://accounts.google.com', subject: payload.sub, email, emailVerified: true,
    emailAuthoritative: email.endsWith('@gmail.com') || (typeof payload.hd === 'string' && !!payload.hd),
    name: typeof payload.name === 'string' ? payload.name.trim().slice(0, 100) : undefined,
  };
}

@Injectable()
export class GoogleProvider implements IdentityProvider {
  readonly name = 'google' as const;
  private keys?: { expires: number; values: (JsonWebKey & { kid?: string; alg?: string; use?: string })[] };
  constructor(private readonly config: Config) {}

  authorizationUrl(input: { state: string; nonce: string; pkceChallenge: string }) {
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.search = new URLSearchParams({
      client_id: this.config.googleClientId, redirect_uri: this.config.googleRedirectUri,
      response_type: 'code', scope: 'openid email profile', state: input.state, nonce: input.nonce,
      code_challenge: input.pkceChallenge, code_challenge_method: 'S256',
    }).toString();
    return url;
  }

  private async publicKeys() {
    if (this.keys && this.keys.expires > Date.now()) return this.keys.values;
    const response = await fetch('https://www.googleapis.com/oauth2/v3/certs', { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('Google keys unavailable');
    const body = await response.json() as { keys?: (JsonWebKey & { kid?: string; alg?: string; use?: string })[] };
    if (!Array.isArray(body.keys)) throw new Error('Invalid Google keys');
    const seconds = Math.min(3600, Number(response.headers.get('cache-control')?.match(/max-age=(\d+)/)?.[1] ?? 300));
    this.keys = { values: body.keys, expires: Date.now() + seconds * 1000 };
    return body.keys;
  }

  async exchange(input: { code: string; nonce: string; pkceVerifier: string }) {
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', signal: AbortSignal.timeout(8000),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: input.code, client_id: this.config.googleClientId, client_secret: this.config.googleClientSecret,
        redirect_uri: this.config.googleRedirectUri, grant_type: 'authorization_code', code_verifier: input.pkceVerifier,
      }),
    });
    if (!response.ok) throw new Error('Google exchange failed');
    const body = await response.json() as { id_token?: unknown };
    if (typeof body.id_token !== 'string' || body.id_token.length > 16000) throw new Error('Invalid Google token');
    const parts = body.id_token.split('.');
    if (parts.length !== 3) throw new Error('Invalid Google token');
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString()) as { alg?: string; kid?: string };
    if (header.alg !== 'RS256' || typeof header.kid !== 'string') throw new Error('Invalid Google token');
    const key = (await this.publicKeys()).find(k => k.kid === header.kid && k.kty === 'RSA' && (!k.use || k.use === 'sig') && (!k.alg || k.alg === 'RS256'));
    if (!key || !verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), createPublicKey({ key, format: 'jwk' }), Buffer.from(parts[2], 'base64url'))) {
      throw new Error('Invalid Google signature');
    }
    return googleClaims(JSON.parse(Buffer.from(parts[1], 'base64url').toString()) as Claims, this.config.googleClientId, input.nonce);
  }
}

export const pkceChallenge = (verifier: string) => createHash('sha256').update(verifier).digest('base64url');
