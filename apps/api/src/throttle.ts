import { CanActivate, ExecutionContext, HttpException, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { digest } from './crypto';
import { Database } from './database';

@Injectable()
export class RateLimit implements CanActivate {
  constructor(private readonly db: Database) {}

  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<Request>();
    if (req.method === 'GET' || req.method === 'HEAD') return true;
    await this.check('ip:' + (req.ip ?? 'unknown'), 60, 60_000);
    return true;
  }

  async check(scope: string, max: number, duration: number) {
    const now = new Date();
    const expiry = new Date(now.getTime() + duration);
    const [result] = await this.db.$queryRaw<{ count: number }[]>`
      INSERT INTO rate_limits (key, count, expires_at) VALUES (${digest(scope)}, 1, ${expiry})
      ON CONFLICT (key) DO UPDATE SET
        count = CASE WHEN rate_limits.expires_at <= ${now} THEN 1 ELSE LEAST(rate_limits.count, ${max}) + 1 END,
        expires_at = CASE WHEN rate_limits.expires_at <= ${now} THEN EXCLUDED.expires_at ELSE rate_limits.expires_at END
      RETURNING count`;
    if (result.count > max) throw new HttpException('Too many requests', 429);
  }
}
