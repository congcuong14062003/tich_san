import { Injectable } from '@nestjs/common';

const hours = 60 * 60 * 1000;

@Injectable()
export class Config {
  readonly accessLifetime = hours / 4;
  readonly sessionLifetime = 30 * 24 * hours;
  readonly origin: URL;
  readonly secure: boolean;
  readonly encryptionKey: Buffer;
  readonly port = Number(process.env.PORT ?? 4000);
  readonly trustProxy = process.env.TRUST_PROXY === '1' || process.env.VERCEL === '1' ? 1 : false;
  readonly docsEnabled = process.env.ENABLE_API_DOCS === 'true';
  readonly smtpUrl = process.env.SMTP_URL;
  readonly mailFrom = process.env.MAIL_FROM ?? 'TichSan <account@tichsan.test>';
  readonly googleClientId = process.env.GOOGLE_CLIENT_ID?.trim() ?? '';
  readonly googleClientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() ?? '';
  readonly googleEnabled = !!(this.googleClientId && this.googleClientSecret);
  get googleRedirectUri() { return new URL('/api/v1/auth/google/callback', this.origin).href; }

  constructor() {
    const previewHost = process.env.VERCEL_ENV === 'preview' ? process.env.VERCEL_URL : undefined;
    this.origin = new URL(previewHost ? 'https://' + previewHost : process.env.APP_ORIGIN ?? 'http://localhost:3000');
    this.secure = this.origin.protocol === 'https:';
    if (!['http:', 'https:'].includes(this.origin.protocol) ||
      this.origin.href !== this.origin.origin + '/' || this.origin.username || this.origin.password) {
      throw new Error('APP_ORIGIN must be an HTTP(S) origin');
    }
    if (process.env.NODE_ENV === 'production' && (!this.secure || !this.smtpUrl || !process.env.MAIL_FROM)) {
      throw new Error('Production requires an HTTPS APP_ORIGIN, SMTP_URL and MAIL_FROM');
    }
    const key = process.env.AUTH_ENCRYPTION_KEY ?? '';
    if (!/^[0-9a-f]{64}$/i.test(key)) throw new Error('AUTH_ENCRYPTION_KEY requires 32 bytes encoded in hex');
    this.encryptionKey = Buffer.from(key, 'hex');
  }
}
