import { CanActivate, ConflictException, ExecutionContext, ForbiddenException, Injectable, NotFoundException, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { BillingPlanCode, Prisma, type Subscription } from '@prisma/client';
import { audit, Database, lockUser } from '../database';
import { digest } from '../crypto';
import { currentDay, dateKey } from '../finance/money';
import type { SignedIn } from '../session';
import type { AdminOrdersQuery, AdminPeopleQuery, GrantSubscriptionDto, PlanEditDto } from './dto';

const permissionMetadata = Symbol('billingPermission');
type BillingPermission = 'BILLING_READ' | 'BILLING_WRITE' | 'BILLING_REFUND';
export const BillingPermission = (permission: BillingPermission) => SetMetadata(permissionMetadata, permission);
const demoFilter = (dataSet?: string) => dataSet === 'DEMO' ? true : dataSet === 'LIVE' ? false : undefined;
const activeAt = (now: Date) => ({ revokedAt: null, startsAt: { lte: now }, endsAt: { gt: now } });
const customer = { id: true, email: true, isDemo: true, profile: { select: { name: true } } } as const;
function subscriptionView<T extends Subscription>(row: T, now = new Date()) {
  return { ...row, status: row.revokedAt ? 'REVOKED' : row.startsAt > now ? 'SCHEDULED' : row.endsAt <= now ? 'EXPIRED' : 'ACTIVE' };
}
function monthRange(month: string) {
  const [year, number] = month.split('-').map(Number);
  const start = new Date(Date.UTC(year, number - 1, 1) - 7 * 3600000);
  const end = new Date(Date.UTC(year, number, 1) - 7 * 3600000);
  return { gte: start, lt: end };
}
@Injectable()
export class BillingAdminGuard implements CanActivate {
  constructor(private readonly db: Database, private readonly reflector: Reflector) {}
  async canActivate(context: ExecutionContext) {
    const permission = this.reflector.get<BillingPermission>(permissionMetadata, context.getHandler());
    const req = context.switchToHttp().getRequest<SignedIn>();
    if (!permission || !req.auth) return false;
    const user = await this.db.user.findFirst({
      where: { id: req.auth.userId, verifiedAt: { not: null }, role: { permissions: { some: { permissionKey: permission } } } },
      select: { totpSecret: true },
    });
    if (!user) throw new ForbiddenException({ code: 'BILLING_FORBIDDEN', message: 'Billing permission required' });
    if (!user.totpSecret) throw new ForbiddenException({ code: 'ADMIN_MFA_REQUIRED', message: 'Enable 2FA before accessing billing administration' });
    return true;
  }
}
@Injectable()
export class BillingAdmin {
  constructor(private readonly db: Database) {}
  async stats(month?: string, dataSet?: string) {
    const label = month ?? dateKey(currentDay()).slice(0, 7), range = monthRange(label), now = new Date();
    const isDemo = demoFilter(dataSet);
    return this.db.$transaction(async tx => {
      const gross = await tx.payment.aggregate({ where: { currency: 'VND', isDemo, paidAt: range }, _sum: { amountMinor: true }, _count: true });
      const refunds = await tx.payment.aggregate({ where: { currency: 'VND', isDemo, refundedAt: range }, _sum: { amountMinor: true }, _count: true });
      const users = await tx.user.count({ where: { isDemo } });
      const premium = await tx.user.count({ where: { isDemo, subscriptions: { some: activeAt(now) } } });
      const demoPayments = await tx.payment.count({ where: { isDemo: true, paidAt: range } });
      const captured = gross._sum.amountMinor ?? 0n, returned = refunds._sum.amountMinor ?? 0n;
      return { month: label, currency: 'VND', users, premium, grossMinor: captured.toString(), returnedMinor: returned.toString(),
        netMinor: (captured - returned).toString(), paymentCount: gross._count, refundCount: refunds._count, demoPayments, dataSet: dataSet ?? 'ALL' };
    }, { isolationLevel: 'RepeatableRead' });
  }
  async plans() {
    const rows = await this.db.billingPlan.findMany({ orderBy: [{ amountMinor: 'asc' }, { code: 'asc' }], include: { entitlements: true } });
    return rows.map(row => ({ ...row, amountMinor: row.amountMinor.toString() }));
  }
  async updatePlan(actorId: string, code: BillingPlanCode, input: PlanEditDto) {
    return this.db.$transaction(async tx => {
      const plan = await tx.billingPlan.findUniqueOrThrow({ where: { code } });
      if (!plan.purchasable) throw new ConflictException({ code: 'PLAN_UNAVAILABLE', message: 'The plan cannot be activated in this release' });
      const updated = await tx.billingPlan.update({ where: { code }, data: { amountMinor: BigInt(input.amountMinor), listed: input.listed } });
      await audit(tx, actorId, 'billing.plan.updated.' + code.toLowerCase());
      return { ...updated, amountMinor: updated.amountMinor.toString() };
    });
  }
  async orders(filters: AdminOrdersQuery) {
    const search = filters.search?.trim();
    const rows = await this.db.payment.findMany({
      where: { orderCode: filters.before ? { lt: filters.before } : undefined, state: filters.state, isDemo: demoFilter(filters.dataSet),
        createdAt: filters.month ? monthRange(filters.month) : undefined,
        ...(search ? { OR: [
          { user: { email: { contains: search, mode: 'insensitive' } } },
          { user: { profile: { name: { contains: search, mode: 'insensitive' } } } },
          ...(/^[1-9][0-9]{0,8}$/.test(search) ? [{ orderCode: Number(search) }] : []),
        ] } : {}),
      }, orderBy: { orderCode: 'desc' }, take: 21,
      select: { id: true, orderCode: true, planName: true, planCode: true, userId: true, currency: true,
        amountMinor: true, state: true, createdAt: true, paidAt: true, refundedAt: true, refundReference: true, isDemo: true,
        user: { select: customer } },
    });
    return { items: rows.slice(0, 20).map(row => ({ ...row, amountMinor: row.amountMinor.toString() })), nextCursor: rows.length > 20 ? rows[19].orderCode : null };
  }
  async people(filters: AdminPeopleQuery) {
    const now = new Date(), search = filters.search?.trim();
    const rows = await this.db.user.findMany({
      where: { id: filters.after ? { gt: filters.after } : undefined, isDemo: demoFilter(filters.dataSet),
        ...(search ? { OR: [{ email: { contains: search, mode: 'insensitive' } }, { profile: { name: { contains: search, mode: 'insensitive' } } }] } : {}),
        ...(filters.tier ? { subscriptions: filters.tier === 'FREE' ? { none: activeAt(now) } : { some: activeAt(now) } } : {}),
      }, orderBy: { id: 'asc' }, take: 21,
      select: { ...customer, roleKey: true, verifiedAt: true, createdAt: true,
        subscriptions: { where: activeAt(now), orderBy: { endsAt: 'desc' }, take: 1, select: { planCode: true, endsAt: true } },
        _count: { select: { paymentOrders: true, subscriptions: true } } },
    });
    return { items: rows.slice(0, 20).map(({ subscriptions, ...row }) => ({ ...row,
      planCode: subscriptions[0]?.planCode ?? 'FREE', validUntil: subscriptions[0]?.endsAt ?? null })),
      nextCursor: rows.length > 20 ? rows[19].id : null };
  }
  async subscriptions(filters: AdminPeopleQuery) {
    const now = new Date(), search = filters.search?.trim();
    const state: Prisma.SubscriptionWhereInput = filters.status === 'ACTIVE' ? activeAt(now)
      : filters.status === 'REVOKED' ? { revokedAt: { not: null } }
      : filters.status === 'EXPIRED' ? { revokedAt: null, endsAt: { lte: now } }
      : filters.status === 'SCHEDULED' ? { revokedAt: null, startsAt: { gt: now } } : {};
    const rows = await this.db.subscription.findMany({
      where: { ...state, id: filters.after ? { gt: filters.after } : undefined, planCode: filters.planCode,
        user: { isDemo: demoFilter(filters.dataSet), ...(search ? { OR: [{ email: { contains: search, mode: 'insensitive' } },
          { profile: { name: { contains: search, mode: 'insensitive' } } }] } : {}) },
      }, orderBy: { id: 'asc' }, take: 21,
      include: { user: { select: customer }, plan: { select: { name: true } }, payment: { select: { orderCode: true, isDemo: true } } },
    });
    return { items: rows.slice(0, 20).map(row => subscriptionView(row, now)), nextCursor: rows.length > 20 ? rows[19].id : null };
  }
  async grant(actorId: string, input: GrantSubscriptionDto) {
    const reason = input.reason.trim();
    if (reason.length < 4 || input.planCode === 'FREE') throw new ConflictException({ code: 'GRANT_INPUT', message: 'Select a Premium plan and supply a reason' });
    const hash = digest(JSON.stringify([actorId, input.userId, input.planCode, input.days, reason]));
    return this.db.$transaction(async tx => {
      if (!await lockUser(tx, input.userId)) throw new NotFoundException();
      const prior = await tx.subscription.findUnique({ where: { adminRequestKey: input.requestId } });
      if (prior) {
        if (prior.adminRequestHash !== hash) throw new ConflictException({ code: 'REQUEST_ALREADY_USED', message: 'The request ID has different input' });
        return subscriptionView(prior);
      }
      const plan = await tx.billingPlan.findUniqueOrThrow({ where: { code: input.planCode } });
      if (!plan.purchasable) throw new ConflictException({ code: 'PLAN_UNAVAILABLE', message: 'The plan is not available' });
      const last = await tx.subscription.findFirst({ where: { userId: input.userId, revokedAt: null }, orderBy: { endsAt: 'desc' } });
      const now = new Date(), startsAt = last && last.endsAt > now ? last.endsAt : now;
      const row = await tx.subscription.create({ data: { userId: input.userId, planCode: input.planCode, source: 'ADMIN',
        startsAt, endsAt: new Date(startsAt.getTime() + input.days * 86400000), adminRequestKey: input.requestId, adminRequestHash: hash, grantReason: reason } });
      await audit(tx, actorId, 'billing.subscription.granted');
      return subscriptionView(row);
    });
  }
  async revoke(actorId: string, id: string, reason: string) {
    if (reason.trim().length < 4) throw new ConflictException('Supply a reason');
    return this.db.$transaction(async tx => {
      const item = await tx.subscription.findUnique({ where: { id } });
      if (!item) throw new NotFoundException();
      await lockUser(tx, item.userId);
      const row = await tx.subscription.findUniqueOrThrow({ where: { id } });
      if (row.revokedAt) return subscriptionView(row);
      const updated = await tx.subscription.update({ where: { id }, data: { revokedAt: new Date(), revokeReason: reason.trim() } });
      await audit(tx, actorId, 'billing.subscription.revoked');
      return subscriptionView(updated);
    });
  }
  activity() {
    return this.db.auditLog.findMany({ where: { action: { startsWith: 'billing.' } }, take: 40,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { id: true, action: true, actorId: true, createdAt: true } });
  }
}
