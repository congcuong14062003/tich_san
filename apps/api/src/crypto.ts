import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { Algorithm, hash, verify } from '@node-rs/argon2';
import { Secret, TOTP } from 'otpauth';

const argon = { algorithm: Algorithm.Argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 };

export const hashPassword = (password: string) => hash(password, argon);
export const verifyPassword = (passwordHash: string | null, password: string) =>
  passwordHash ? verify(passwordHash, password) : Promise.resolve(false);
export const randomToken = () => randomBytes(32).toString('base64url');
export const digest = (token: string) => createHash('sha256').update(token, 'utf8').digest('hex');
export const validToken = (token?: string): token is string => typeof token === 'string' && /^[\w-]{43}$/.test(token);
export const newTotpSecret = () => new Secret({ size: 20 }).base32;
export const newRecoveryCode = () => randomBytes(12).toString('hex');

export function encryptSecret(secret: string, key: Buffer, userId: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(userId));
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
}

export function decryptSecret(value: string, key: Buffer, userId: string) {
  const input = Buffer.from(value, 'base64url');
  const cipher = createDecipheriv('aes-256-gcm', key, input.subarray(0, 12));
  cipher.setAAD(Buffer.from(userId));
  cipher.setAuthTag(input.subarray(12, 28));
  return Buffer.concat([cipher.update(input.subarray(28)), cipher.final()]).toString('utf8');
}

export function totpStep(secret: string, code: string, timestamp = Date.now()) {
  const totp = new TOTP({ secret: Secret.fromBase32(secret), algorithm: 'SHA1', digits: 6, period: 30 });
  const offset = totp.validate({ token: code, window: 1, timestamp });
  return offset === null ? null : BigInt(Math.floor(timestamp / 30000) + offset);
}
