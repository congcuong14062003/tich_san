import { BadRequestException, ForbiddenException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { EmailPurpose, Prisma, User, type SessionChannel } from '@prisma/client';
import { Config } from './config';
import { decryptSecret, digest, hashPassword, randomToken, totpStep, verifyPassword } from './crypto';
import { audit, Database, lockUser } from './database';
import { LoginDto, RegisterDto, ResetDto } from './dto';
import { ACCOUNT_MAIL, type AccountMail } from './mail';
import { Sessions } from './session';
import { RateLimit } from './throttle';

@Injectable()
export class AuthService {
  private fakeHash?: Promise<string>;

  constructor(
    private readonly db: Database, private readonly config: Config, private readonly sessions: Sessions,
    private readonly limiter: RateLimit, @Inject(ACCOUNT_MAIL) private readonly mail: AccountMail,
  ) {}

  async register(input: RegisterDto) {
    await this.limiter.check('register:' + input.email, 4, 900_000);
    const passwordHash = await hashPassword(input.password);
    try {
      const user = await this.db.$transaction(async tx => {
        const created = await tx.user.create({
          data: {
            email: input.email, passwordHash, profile: { create: { name: input.name } }, settings: { create: {} },
            personalWorkspace: { create: { name: 'Cá nhân', kind: 'PERSONAL' } },
          },
          include: { personalWorkspace: true },
        });
        if (!created.personalWorkspace) throw new Error('Personal workspace was not created');
        await tx.workspaceMember.create({
          data: { workspaceId: created.personalWorkspace.id, userId: created.id, role: 'OWNER' },
        });
        await audit(tx, created.id, 'account.created');
        return created;
      });
      await this.issueEmail(user, 'VERIFY');
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
    }
  }

  async requestEmail(email: string, purpose: EmailPurpose) {
    await this.limiter.check('mail:' + purpose + ':' + email, 4, 900_000);
    const user = await this.db.user.findUnique({ where: { email } });
    if (user) await this.issueEmail(user, purpose);
  }

  private async issueEmail(user: User, purpose: EmailPurpose) {
    const token = randomToken();
    const issued = await this.db.$transaction(async tx => {
      const current = await lockUser(tx, user.id);
      if (!current || (purpose === 'VERIFY' ? !!current.verifiedAt : !current.verifiedAt)) return false;
      const duration = purpose === 'VERIFY' ? 24 * 3600_000 : 30 * 60_000;
      await tx.emailToken.create({
        data: { digest: digest(token), purpose, userId: user.id, expiresAt: new Date(Date.now() + duration) },
      });
      return true;
    });
    // Finish SMTP delivery inside the invocation before Vercel can suspend it.
    if (issued) await this.mail.send(user.email, purpose, token);
  }

  private async consumeEmail(token: string, purpose: EmailPurpose, handle: (tx: Prisma.TransactionClient, user: User) => Promise<void>) {
    const tokenHash = digest(token);
    const record = await this.db.emailToken.findUnique({ where: { digest: tokenHash } });
    if (!record || record.purpose !== purpose) throw new BadRequestException('Link is invalid or expired');
    await this.db.$transaction(async tx => {
      const user = await lockUser(tx, record.userId);
      const consumed = await tx.emailToken.deleteMany({
        where: { digest: tokenHash, purpose, expiresAt: { gt: new Date() } },
      });
      if (!user || !consumed.count) throw new BadRequestException('Link is invalid or expired');
      await tx.emailToken.deleteMany({ where: { userId: user.id, purpose } });
      await handle(tx, user);
    });
  }

  async verifyEmail(token: string) {
    await this.consumeEmail(token, 'VERIFY', async (tx, user) => {
      await tx.user.update({ where: { id: user.id }, data: { verifiedAt: new Date() } });
      await audit(tx, user.id, 'account.verified');
    });
  }

  async reset(input: ResetDto) {
    const passwordHash = await hashPassword(input.password);
    await this.consumeEmail(input.token, 'RESET', async (tx, user) => {
      await this.changeCredentials(tx, user.id, passwordHash);
      await audit(tx, user.id, 'account.password_reset');
    });
  }

  async changeCredentials(tx: Prisma.TransactionClient, userId: string, passwordHash: string) {
    await tx.user.update({ where: { id: userId }, data: { passwordHash, credentialVersion: { increment: 1 }, totpPending: null, totpPendingUntil: null } });
    await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    await tx.emailToken.deleteMany({ where: { userId, purpose: 'RESET' } });
  }

  async checkFactor(tx: Prisma.TransactionClient, user: User, code?: string) {
    if (!user.totpSecret) return;
    if (!code) throw new UnauthorizedException({ code: 'MFA_REQUIRED', message: 'Enter an authenticator or recovery code' });
    if (/^\d{6}$/.test(code)) {
      const step = totpStep(decryptSecret(user.totpSecret, this.config.encryptionKey, user.id), code);
      if (step !== null && (user.lastTotpStep === null || user.lastTotpStep < step)) {
        await tx.user.update({ where: { id: user.id }, data: { lastTotpStep: step } });
        return;
      }
    } else {
      const result = await tx.recoveryCode.deleteMany({ where: { userId: user.id, digest: digest(code.toLowerCase()) } });
      if (result.count) return;
    }
    throw new UnauthorizedException({ code: 'MFA_INVALID', message: 'Invalid or previously used code' });
  }

  async login(input: LoginDto, device: string, channel: SessionChannel = 'WEB') {
    await this.limiter.check('login:' + input.email, 10, 900_000);
    const user = await this.db.user.findUnique({ where: { email: input.email } });
    const passwordHash = user?.passwordHash ?? await (this.fakeHash ??= hashPassword(randomToken()));
    if (!(await verifyPassword(passwordHash, input.password)) || !user?.passwordHash) throw new UnauthorizedException('Invalid credentials');
    if (!user.verifiedAt) throw new ForbiddenException({ code: 'EMAIL_UNVERIFIED', message: 'Verify your email first' });
    return this.db.$transaction(async tx => {
      const current = await lockUser(tx, user.id);
      if (!current || current.credentialVersion !== user.credentialVersion) throw new UnauthorizedException('Invalid credentials');
      await this.checkFactor(tx, current, input.code);
      await audit(tx, user.id, 'session.created');
      return this.sessions.create(tx, user.id, device, channel);
    });
  }
}
