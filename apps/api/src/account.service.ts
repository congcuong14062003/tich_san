import { ConflictException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { Prisma, User } from '@prisma/client';
import { AuthService } from './auth.service';
import { Config } from './config';
import { decryptSecret, digest, encryptSecret, hashPassword, newRecoveryCode, newTotpSecret, totpStep, verifyPassword } from './crypto';
import { audit, Database, lockUser } from './database';
import { ChangePasswordDto, ConfirmDto, ProfileDto } from './dto';
import { RateLimit } from './throttle';
import { jsonMoney } from './finance/money';

const accountSelect = {
  id: true, email: true, verifiedAt: true, roleKey: true, isDemo: true, createdAt: true, totpSecret: true, passwordHash: true,
  profile: { select: { name: true } }, settings: { select: { locale: true, currency: true } },
  role: { select: { permissions: { select: { permissionKey: true } } } },
} as const;

@Injectable()
export class AccountService {
  constructor(
    private readonly db: Database, private readonly config: Config,
    private readonly auth: AuthService, private readonly limiter: RateLimit,
  ) {}

  async get(userId: string, db: Prisma.TransactionClient = this.db) {
    const user = await db.user.findUnique({ where: { id: userId }, select: accountSelect });
    if (!user) throw new NotFoundException();
    const { totpSecret, passwordHash, role, ...record } = user;
    return { ...record, hasPassword: !!passwordHash, mfaEnabled: !!totpSecret, permissions: role.permissions.map(row => row.permissionKey).sort() };
  }

  async update(userId: string, input: ProfileDto) {
    return this.db.$transaction(async tx => {
      if (!(await lockUser(tx, userId))) throw new NotFoundException();
      await tx.userProfile.update({ where: { userId }, data: { name: input.name } });
      await tx.userSettings.update({ where: { userId }, data: { locale: input.locale, currency: input.currency } });
      return this.get(userId, tx);
    });
  }

  async listSessions(userId: string, sessionId: string) {
    const rows = await this.db.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, device: true, createdAt: true, updatedAt: true, expiresAt: true },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    });
    return rows.map(session => ({ ...session, current: session.id === sessionId }));
  }

  async revoke(userId: string, sessionId: string) {
    await this.db.$transaction(async tx => {
      if (!(await lockUser(tx, userId))) throw new NotFoundException();
      const change = await tx.session.updateMany({
        where: { id: sessionId, userId, revokedAt: null }, data: { revokedAt: new Date() },
      });
      if (!change.count) throw new NotFoundException();
      await audit(tx, userId, 'session.revoked');
    });
  }

  private async confirm<T>(userId: string, sessionId: string, input: ConfirmDto, callback: (tx: Prisma.TransactionClient, user: User) => Promise<T>) {
    await this.limiter.check('reauth:' + userId, 10, 900_000);
    const before = await this.db.user.findUnique({ where: { id: userId } });
    if (!before || !(await verifyPassword(before.passwordHash, input.password))) {
      throw new UnauthorizedException('Invalid credentials');
    }
    return this.db.$transaction(async tx => {
      const user = await lockUser(tx, userId);
      const session = await tx.session.findFirst({ where: { id: sessionId, userId, revokedAt: null, expiresAt: { gt: new Date() } } });
      if (!user || !session || user.credentialVersion !== before.credentialVersion) throw new UnauthorizedException('Invalid credentials');
      await this.auth.checkFactor(tx, user, input.code);
      return callback(tx, user);
    });
  }

  async changePassword(userId: string, sessionId: string, input: ChangePasswordDto) {
    await this.confirm(userId, sessionId, input, async tx => {
      await this.auth.changeCredentials(tx, userId, await hashPassword(input.newPassword));
      await audit(tx, userId, 'account.password_changed');
    });
  }

  async setup(userId: string, sessionId: string, input: ConfirmDto) {
    return this.confirm(userId, sessionId, input, async (tx, user) => {
      if (user.totpSecret) throw new ConflictException('Two-factor authentication is already enabled');
      const secret = newTotpSecret();
      await tx.user.update({
        where: { id: userId },
        data: { totpPending: encryptSecret(secret, this.config.encryptionKey, userId), totpPendingUntil: new Date(Date.now() + 600_000) },
      });
      return { secret };
    });
  }

  async enable(userId: string, sessionId: string, code: string) {
    await this.limiter.check('totp-setup:' + userId, 8, 600_000);
    return this.db.$transaction(async tx => {
      const user = await lockUser(tx, userId);
      const session = await tx.session.findFirst({ where: { id: sessionId, userId, revokedAt: null, expiresAt: { gt: new Date() } } });
      if (!session || !user?.totpPending || !user.totpPendingUntil || user.totpPendingUntil <= new Date() || user.totpSecret) {
        throw new ConflictException('Set up an authenticator first');
      }
      const step = totpStep(decryptSecret(user.totpPending, this.config.encryptionKey, userId), code);
      if (step === null) throw new UnauthorizedException({ code: 'MFA_INVALID', message: 'Invalid authenticator code' });
      const recoveryCodes = Array.from({ length: 8 }, newRecoveryCode);
      await tx.recoveryCode.createMany({ data: recoveryCodes.map(code => ({ digest: digest(code), userId })) });
      await tx.user.update({
        where: { id: userId },
        data: {
          totpSecret: user.totpPending, totpPending: null, totpPendingUntil: null,
          lastTotpStep: step, credentialVersion: { increment: 1 },
        },
      });
      await tx.session.updateMany({ where: { userId, id: { not: sessionId }, revokedAt: null }, data: { revokedAt: new Date() } });
      await audit(tx, userId, 'account.mfa_enabled');
      return { recoveryCodes };
    });
  }

  async disable(userId: string, sessionId: string, input: ConfirmDto) {
    await this.confirm(userId, sessionId, input, async (tx, user) => {
      if (!user.totpSecret) return;
      await tx.recoveryCode.deleteMany({ where: { userId } });
      await tx.user.update({
        where: { id: userId },
        data: { totpSecret: null, lastTotpStep: null, credentialVersion: { increment: 1 } },
      });
      await tx.session.updateMany({ where: { userId, id: { not: sessionId }, revokedAt: null }, data: { revokedAt: new Date() } });
      await audit(tx, userId, 'account.mfa_disabled');
    });
  }

  async export(userId: string) {
    return this.db.$transaction(async tx => {
      const account = await this.get(userId, tx);
      const workspaces = await tx.workspaceMember.findMany({
        where: { userId },
        select: { role: true, createdAt: true, workspace: { select: { id: true, name: true, kind: true } } },
      });
      const sessions = await tx.session.findMany({
        where: { userId }, select: { id: true, device: true, createdAt: true, expiresAt: true, revokedAt: true },
      });
      const activity = await tx.auditLog.findMany({ where: { actorId: userId }, select: { action: true, createdAt: true } });
      const personal = await tx.workspace.findUnique({ where: { personalOwnerId: userId }, select: { id: true } });
      const finance = personal ? {
        workspaceId: personal.id,
        wallets: await tx.wallet.findMany({ where: { workspaceId: personal.id } }),
        transactions: await tx.ledgerTransaction.findMany({
          where: { workspaceId: personal.id }, omit: { requestHash: true }, include: { entries: true },
        }),
        assets: await tx.asset.findMany({ where: { workspaceId: personal.id }, include: { valuations: true } }),
        debts: await tx.debt.findMany({ where: { workspaceId: personal.id } }),
        portfolios: await tx.portfolio.findMany({ where: { workspaceId: personal.id }, include: {
          holdings: { include: { prices: true, lots: true, trades: { omit: { requestHash: true } } } },
        } }),
        savingsPlans: await tx.savingsPlan.findMany({ where: { workspaceId: personal.id }, include: { contributions: true } }),
        goals: await tx.financialGoal.findMany({ where: { workspaceId: personal.id }, include: { contributions: true } }),
        receipts: await tx.receiptAttachment.findMany({ where: { workspaceId: personal.id }, omit: { content: true } }),
        categories: await tx.flowCategory.findMany({ where: { workspaceId: personal.id } }),
        budgets: await tx.budget.findMany({ where: { workspaceId: personal.id } }),
        routines: await tx.routine.findMany({ where: { workspaceId: personal.id }, include: { runs: true } }),
        templates: await tx.quickTemplate.findMany({ where: { workspaceId: personal.id } }),
        preferences: await tx.flowPreferences.findUnique({ where: { workspaceId: personal.id } }),
        checkins: await tx.financeCheckin.findMany({ where: { workspaceId: personal.id } }),
        actions: await tx.financeAction.findMany({ where: { workspaceId: personal.id }, omit: { requestHash: true } }),
      } : null;
      const billing = {
        payments: await tx.payment.findMany({
          where: { userId }, select: {
            id: true, orderCode: true, planCode: true, planName: true, amountMinor: true, currency: true, state: true,
            paidAt: true, refundedAt: true, createdAt: true, refundReference: true,
          },
        }),
        subscriptions: await tx.subscription.findMany({
          where: { userId }, select: { paymentId: true, planCode: true, startsAt: true, endsAt: true, revokedAt: true, source: true, grantReason: true, revokeReason: true },
        }),
      };
      const assistant = await tx.aiRequest.findMany({ where: { userId }, select: {
        requestId: true, workspaceId: true, month: true, state: true, answer: true,
        inputTokens: true, outputTokens: true, createdAt: true,
      } });
      return jsonMoney({ exportedAt: new Date(), account, workspaces, sessions, activity, finance, billing, assistant });
    }, { isolationLevel: 'RepeatableRead' });
  }

  async delete(userId: string, sessionId: string, input: ConfirmDto) {
    await this.confirm(userId, sessionId, input, async tx => {
      await audit(tx, userId, 'account.deleted');
      await tx.user.delete({ where: { id: userId } });
    });
  }
}
