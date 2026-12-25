import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import type { Prisma, SessionChannel } from '@prisma/client';
import type { Request, Response } from 'express';
import { Config } from './config';
import { digest, randomToken, validToken } from './crypto';
import { Database } from './database';

export type SignedIn = Request & { auth: { userId: string; sessionId: string; channel: SessionChannel } };
type Credentials = { access: string; refresh: string; expiresAt: Date };

@Injectable()
export class Sessions implements CanActivate {
  private readonly accessName: string;
  private readonly refreshName: string;

  constructor(private readonly db: Database, private readonly config: Config) {
    const prefix = config.secure ? '__Host-' : '';
    this.accessName = prefix + 'tichsan_access';
    this.refreshName = prefix + 'tichsan_refresh';
  }

  private read(req: Request, name: string) {
    const pair = req.headers.cookie?.split(';').map(item => item.trim()).find(item => item.startsWith(name + '='));
    const value = pair?.slice(name.length + 1);
    return validToken(value) ? value : undefined;
  }

  private get options() {
    return { httpOnly: true, secure: this.config.secure, sameSite: 'lax' as const, path: '/' };
  }

  write(res: Response, credentials: Credentials) {
    res.cookie(this.accessName, credentials.access, { ...this.options, maxAge: this.config.accessLifetime });
    res.cookie(this.refreshName, credentials.refresh, { ...this.options, expires: credentials.expiresAt });
  }

  clear(res: Response) {
    res.clearCookie(this.accessName, this.options);
    res.clearCookie(this.refreshName, this.options);
  }

  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<SignedIn>();
    const bearer = req.get('authorization')?.match(/^Bearer ([\w-]{43})$/i)?.[1];
    const channel = bearer && req.headers.cookie === undefined && req.headers.origin === undefined ? 'MOBILE' : 'WEB';
    const token = channel === 'MOBILE' ? bearer : this.read(req, this.accessName);
    const session = token && await this.db.session.findFirst({
      where: { channel, accessDigest: digest(token), revokedAt: null, accessExpiresAt: { gt: new Date() }, expiresAt: { gt: new Date() } },
      select: { id: true, userId: true },
    });
    if (!session) throw new UnauthorizedException({ code: 'SESSION_REQUIRED', message: 'Sign in required' });
    req.auth = { userId: session.userId, sessionId: session.id, channel };
    return true;
  }

  async create(tx: Prisma.TransactionClient, userId: string, device: string, channel: SessionChannel = 'WEB') {
    const access = randomToken();
    const refresh = randomToken();
    const expiresAt = new Date(Date.now() + this.config.sessionLifetime);
    await tx.session.create({
      data: {
        userId, channel, expiresAt, device: device.slice(0, 255), accessDigest: digest(access),
        refreshDigest: digest(refresh), accessExpiresAt: new Date(Date.now() + this.config.accessLifetime),
      },
    });
    return { access, refresh, expiresAt };
  }

  async refresh(req: Request) {
    return this.rotate(this.read(req, this.refreshName), 'WEB');
  }

  refreshMobile(refresh: string, requestId: string) {
    return this.rotate(refresh, 'MOBILE', requestId);
  }

  private async rotate(refresh: string | undefined, channel: SessionChannel, requestId?: string) {
    if (!validToken(refresh)) throw new UnauthorizedException({ code: 'SESSION_REQUIRED', message: 'Session expired' });
    const refreshDigest = digest(refresh);
    const derive = (purpose: string) => requestId
      ? createHmac('sha256', this.config.encryptionKey).update(JSON.stringify(['mobile-session-v1', purpose, refresh, requestId])).digest('base64url')
      : randomToken();
    const access = derive('access');
    const rotated = derive('refresh');
    const result = await this.db.$transaction(async tx => {
      const current = await tx.session.findUnique({ where: { refreshDigest }, select: { id: true } });
      const used = current ? null : await tx.usedRefreshToken.findUnique({ where: { digest: refreshDigest } });
      const sessionId = current?.id ?? used?.sessionId;
      if (!sessionId) return null;
      await tx.$queryRaw`SELECT id FROM sessions WHERE id = ${sessionId}::uuid FOR UPDATE`;
      const session = await tx.session.findUnique({ where: { id: sessionId } });
      if (!session || session.channel !== channel || session.revokedAt || session.expiresAt <= new Date()) return null;

      if (session.refreshDigest !== refreshDigest) {
        const replay = used ?? await tx.usedRefreshToken.findUnique({ where: { digest: refreshDigest } });
        if (requestId && replay?.requestId === requestId) {
          return session.refreshDigest === digest(rotated) && session.accessDigest === digest(access)
            ? { access, refresh: rotated, expiresAt: session.expiresAt } : null;
        }
        await tx.session.update({ where: { id: sessionId }, data: { revokedAt: new Date() } });
        return null;
      }

      await tx.usedRefreshToken.create({ data: { digest: refreshDigest, sessionId, requestId } });
      await tx.session.update({
        where: { id: sessionId }, data: {
          accessDigest: digest(access), refreshDigest: digest(rotated),
          accessExpiresAt: new Date(Date.now() + this.config.accessLifetime),
        },
      });
      return { access, refresh: rotated, expiresAt: session.expiresAt };
    });
    if (!result) throw new UnauthorizedException({ code: 'SESSION_REQUIRED', message: 'Session expired' });
    return result;
  }

  async logout(req: Request) {
    const access = this.read(req, this.accessName);
    const refresh = this.read(req, this.refreshName);
    await this.revoke('WEB', access, refresh);
  }

  logoutMobile(refresh: string) {
    return this.revoke('MOBILE', undefined, refresh);
  }

  private async revoke(channel: SessionChannel, access?: string, refresh?: string) {
    if (!access && !refresh) return;
    await this.db.$transaction(async tx => {
      const OR: Prisma.SessionWhereInput[] = [];
      if (access) OR.push({ accessDigest: digest(access) });
      if (refresh) OR.push({ refreshDigest: digest(refresh) }, { usedTokens: { some: { digest: digest(refresh) } } });
      const revoked = await tx.session.updateMany({ where: { channel, revokedAt: null, OR }, data: { revokedAt: new Date() } });
      if (!revoked.count && refresh) {
        // A refresh committed while the first update waited for the session row.
        await tx.session.updateMany({ where: { channel, revokedAt: null, usedTokens: { some: { digest: digest(refresh) } } }, data: { revokedAt: new Date() } });
      }
    });
  }
}
