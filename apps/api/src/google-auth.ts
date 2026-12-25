import { Body, Controller, Get, HttpCode, Injectable, Post, Req, Res, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Request, Response } from 'express';
import { IsOptional, IsString, Length, Matches } from 'class-validator';
import { AuthService } from './auth.service';
import { Config } from './config';
import { decryptSecret, digest, encryptSecret, randomToken, validToken, verifyPassword } from './crypto';
import { audit, Database, lockUser } from './database';
import { GoogleProvider, pkceChallenge } from './google-provider';
import { Sessions } from './session';
import { RateLimit } from './throttle';

class CompleteGoogleDto {
  @IsOptional() @IsString() @Length(12, 128) password?: string;
  @IsOptional() @IsString() @Matches(/^(?:\d{6}|[a-fA-F0-9]{24})$/) code?: string;
}

type GoogleProfile = ReturnType<typeof import('./google-provider').googleClaims>;
type Outcome = { kind: 'session'; credentials: Awaited<ReturnType<Sessions['create']>> } |
  { kind: 'challenge'; token: string } | { kind: 'verify'; email: string };

@Injectable()
export class GoogleAuth {
  constructor(private readonly db: Database, private readonly auth: AuthService, private readonly sessions: Sessions,
    private readonly limiter: RateLimit) {}

  async signIn(profile: GoogleProfile, device: string): Promise<Outcome> {
    // Retry unique races with concurrent registration or another Google callback.
    for (let attempt = 0; ; attempt++) {
      try {
        const result = await this.db.$transaction(async tx => {
          const identity = await tx.externalIdentity.findUnique({ where: { provider_subject: { provider: 'google', subject: profile.subject } } });
          let user = identity ? await lockUser(tx, identity.userId) : null;
          if (!identity) {
            const byEmail = await tx.user.findUnique({ where: { email: profile.email } });
            user = byEmail ? await lockUser(tx, byEmail.id) : null;
          }
          if (identity && !user) throw new UnauthorizedException();
          if (!user) {
            user = await tx.user.create({ data: {
              email: profile.email, passwordHash: null, verifiedAt: profile.emailAuthoritative ? new Date() : null,
              profile: { create: { name: profile.name || profile.email.split('@')[0].slice(0, 100) } },
              settings: { create: {} }, personalWorkspace: { create: { name: 'Cá nhân', kind: 'PERSONAL' } },
            } });
            const workspace = await tx.workspace.findUniqueOrThrow({ where: { personalOwnerId: user.id } });
            await tx.workspaceMember.create({ data: { workspaceId: workspace.id, userId: user.id, role: 'OWNER' } });
            await tx.externalIdentity.create({ data: { provider: 'google', subject: profile.subject, userId: user.id } });
            await audit(tx, user.id, 'account.created_google');
            if (!user.verifiedAt) return { kind: 'verify', email: user.email } as const;
          } else if (!user.verifiedAt) {
            if (!profile.emailAuthoritative || identity) return { kind: 'verify', email: user.email } as const;
            // An unverified password may have been planted by someone else.
            user = await tx.user.update({ where: { id: user.id }, data: {
              verifiedAt: new Date(), passwordHash: null, credentialVersion: { increment: 1 },
            } });
            await tx.emailToken.deleteMany({ where: { userId: user.id } });
            await tx.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
            await tx.externalIdentity.create({ data: { provider: 'google', subject: profile.subject, userId: user.id } });
          } else if (!identity) {
            const existing = await tx.externalIdentity.findUnique({ where: { userId_provider: { userId: user.id, provider: 'google' } } });
            if (existing) throw new UnauthorizedException();
            if (profile.emailAuthoritative) {
              await tx.externalIdentity.create({ data: { provider: 'google', subject: profile.subject, userId: user.id } });
            } else if (!user.passwordHash) {
              throw new UnauthorizedException();
            }
          }
          if (!user) throw new UnauthorizedException();
          const linked = await tx.externalIdentity.findUnique({ where: { provider_subject: { provider: 'google', subject: profile.subject } } });
          const needsPassword = !linked;
          if (needsPassword || user.totpSecret) {
            const token = randomToken();
            await tx.googleLoginChallenge.deleteMany({ where: { expiresAt: { lte: new Date() } } });
            await tx.googleLoginChallenge.create({ data: {
              digest: digest(token), userId: user.id, subject: profile.subject, needsPassword,
              credentialVersion: user.credentialVersion, expiresAt: new Date(Date.now() + 300_000),
            } });
            return { kind: 'challenge', token } as const;
          }
          await audit(tx, user.id, 'session.google_created');
          return { kind: 'session', credentials: await this.sessions.create(tx, user.id, device) } as const;
        });
        if (result.kind === 'verify') await this.auth.requestEmail(result.email, 'VERIFY');
        return result;
      } catch (error) {
        if (attempt < 2 && error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') continue;
        throw error;
      }
    }
  }

  async complete(token: string, input: CompleteGoogleDto, device: string) {
    if (!validToken(token)) throw new UnauthorizedException();
    await this.limiter.check('google-complete:' + digest(token), 8, 300_000);
    return this.db.$transaction(async tx => {
      const challenge = await tx.googleLoginChallenge.findUnique({ where: { digest: digest(token) } });
      if (!challenge || challenge.expiresAt <= new Date()) throw new UnauthorizedException();
      const user = await lockUser(tx, challenge.userId);
      if (!user || !user.verifiedAt || user.credentialVersion !== challenge.credentialVersion) throw new UnauthorizedException();
      // Re-read after acquiring the user lock so the challenge can only be consumed once.
      const active = await tx.googleLoginChallenge.findUnique({ where: { digest: digest(token) } });
      if (!active || active.expiresAt <= new Date()) throw new UnauthorizedException();
      if (active.needsPassword && (!input.password || !(await verifyPassword(user.passwordHash, input.password)))) throw new UnauthorizedException();
      await this.auth.checkFactor(tx, user, input.code);
      const linked = await tx.externalIdentity.findUnique({ where: { provider_subject: { provider: 'google', subject: active.subject } } });
      if (linked && linked.userId !== user.id) throw new UnauthorizedException();
      if (!linked) await tx.externalIdentity.create({ data: { provider: 'google', subject: active.subject, userId: user.id } });
      await tx.googleLoginChallenge.delete({ where: { digest: digest(token) } });
      await audit(tx, user.id, 'session.google_created');
      return this.sessions.create(tx, user.id, device);
    });
  }

  async challenge(token: string) {
    if (!validToken(token)) throw new UnauthorizedException();
    const row = await this.db.googleLoginChallenge.findUnique({
      where: { digest: digest(token) }, include: { user: { select: { totpSecret: true, credentialVersion: true } } },
    });
    if (!row || row.expiresAt <= new Date() || row.credentialVersion !== row.user.credentialVersion) throw new UnauthorizedException();
    return { needsPassword: row.needsPassword, needsMfa: !!row.user.totpSecret };
  }
}

@Controller('auth/google')
export class GoogleController {
  constructor(private readonly config: Config, private readonly provider: GoogleProvider, private readonly auth: GoogleAuth,
    private readonly sessions: Sessions, private readonly limiter: RateLimit) {}

  private cookie(name: string) { return (this.config.secure ? '__Host-' : '') + 'tichsan_google_' + name; }
  private get options() { return { httpOnly: true, secure: this.config.secure, sameSite: 'lax' as const, path: '/' }; }
  private read(req: Request, name: string) {
    const prefix = this.cookie(name) + '=';
    return req.headers.cookie?.split(';').map(x => x.trim()).find(x => x.startsWith(prefix))?.slice(prefix.length);
  }
  private redirect(res: Response, status: string) { return res.redirect(303, new URL('/auth/login?google=' + status, this.config.origin).href); }

  @Get()
  async start(@Req() req: Request, @Res() res: Response) {
    if (!this.config.googleEnabled) throw new ServiceUnavailableException('Google sign-in is not configured');
    await this.limiter.check('google-start:' + req.ip, 30, 900_000);
    const state = randomToken(), nonce = randomToken(), verifier = randomToken();
    const sealed = encryptSecret(JSON.stringify({ state, nonce, verifier, expires: Date.now() + 600_000 }), this.config.encryptionKey, 'google-oauth-v1');
    res.cookie(this.cookie('state'), sealed, { ...this.options, maxAge: 600_000 });
    return res.redirect(303, this.provider.authorizationUrl({ state, nonce, pkceChallenge: pkceChallenge(verifier) }).href);
  }

  @Get('callback')
  async callback(@Req() req: Request, @Res() res: Response) {
    const sealed = this.read(req, 'state');
    res.clearCookie(this.cookie('state'), this.options);
    try {
      if (!this.config.googleEnabled || !sealed || sealed.length > 2048 || typeof req.query.state !== 'string' ||
        typeof req.query.code !== 'string' || req.query.code.length > 4096) throw new Error('Invalid callback');
      const state = JSON.parse(decryptSecret(sealed, this.config.encryptionKey, 'google-oauth-v1')) as {
        state: string; nonce: string; verifier: string; expires: number;
      };
      if (state.expires <= Date.now() || state.state !== req.query.state) throw new Error('Invalid state');
      const profile = await this.provider.exchange({ code: req.query.code, nonce: state.nonce, pkceVerifier: state.verifier });
      const result = await this.auth.signIn(profile, req.get('user-agent') ?? 'Unknown device');
      if (result.kind === 'session') {
        this.sessions.write(res, result.credentials);
        return res.redirect(303, new URL('/workspace', this.config.origin).href);
      }
      if (result.kind === 'verify') return this.redirect(res, 'verify');
      res.cookie(this.cookie('challenge'), result.token, { ...this.options, maxAge: 300_000 });
      return this.redirect(res, 'confirm');
    } catch {
      return this.redirect(res, 'failed');
    }
  }

  @Post('complete') @HttpCode(204)
  async complete(@Body() input: CompleteGoogleDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = this.read(req, 'challenge') ?? '';
    this.sessions.write(res, await this.auth.complete(token, input, req.get('user-agent') ?? 'Unknown device'));
    res.clearCookie(this.cookie('challenge'), this.options);
  }

  @Get('challenge')
  challenge(@Req() req: Request) { return this.auth.challenge(this.read(req, 'challenge') ?? ''); }

  @Get('status')
  status() { return { enabled: this.config.googleEnabled }; }
}
