import { BadGatewayException, ConflictException, Inject, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { BillingPlanCode, Prisma, type Payment } from '@prisma/client';
import { digest } from '../crypto';
import { audit, Database, lockUser } from '../database';
import { RateLimit } from '../throttle';
import { Entitlements } from './entitlements';
import { PAYMENT_GATEWAY, type PaymentGateway, type ProviderSnapshot } from './payos';
import { subscriptionTerms } from './periods';

const linkTtl = 30 * 60_000;

export function paymentView(payment: Payment) {
  const { id, orderCode, planCode, planName, durationMonths, amountMinor, currency, state, createdAt, expiresAt, paidAt, refundedAt, isDemo } = payment;
  const checkoutUrl = state === 'PENDING' && expiresAt > new Date() ? payment.checkoutUrl : null;
  return { id, orderCode, planCode, planName, durationMonths, amountMinor: amountMinor.toString(), currency, state, checkoutUrl, expiresAt, createdAt, paidAt, refundedAt, isDemo };
}

@Injectable()
export class Billing {
  constructor(
    private readonly db: Database, private readonly rights: Entitlements, private readonly limiter: RateLimit,
    @Inject(PAYMENT_GATEWAY) private readonly provider: PaymentGateway,
  ) {}

  async plans() {
    const rows = await this.db.billingPlan.findMany({ where: { listed: true }, orderBy: [{ amountMinor: 'asc' }, { code: 'asc' }], include: { entitlements: true } });
    return {
      checkoutAvailable: this.provider.available,
      plans: rows.map(plan => ({
        code: plan.code, name: plan.name, amountMinor: plan.amountMinor.toString(), currency: plan.currency,
        durationMonths: plan.durationMonths, purchasable: plan.purchasable, features: plan.entitlements,
      })),
    };
  }

  async overview(userId: string) {
    const now = new Date();
    return this.db.$transaction(async tx => {
      const entitlement = await this.rights.forUser(tx, userId, now);
      const terms = await tx.subscription.findMany({
        where: { userId, revokedAt: null, endsAt: { gt: now } },
        orderBy: { startsAt: 'asc' }, select: { paymentId: true, startsAt: true, endsAt: true, planCode: true },
      });
      return { entitlement, terms, checkoutAvailable: this.provider.available };
    }, { isolationLevel: 'RepeatableRead' });
  }

  async orders(userId: string, before?: number) {
    const rows = await this.db.payment.findMany({
      where: { userId, orderCode: before ? { lt: before } : undefined }, orderBy: { orderCode: 'desc' }, take: 21,
    });
    return { items: rows.slice(0, 20).map(paymentView), nextCursor: rows.length > 20 ? rows[19].orderCode : null };
  }

  async getOrder(userId: string, id: string) {
    return paymentView(await this.owned(userId, id));
  }

  private async owned(userId: string, id: string) {
    const order = await this.db.payment.findFirst({ where: { userId, id } });
    if (!order) throw new NotFoundException();
    return order;
  }

  async checkout(userId: string, planCode: BillingPlanCode, requestKey: string) {
    await this.limiter.check('checkout:' + userId, 12, 900_000);
    if (!this.provider.available) throw new ServiceUnavailableException({ code: 'CHECKOUT_UNAVAILABLE', message: 'Payment channel is not configured' });
    const payment = await this.db.$transaction(async tx => {
      const user = await lockUser(tx, userId);
      if (!user?.verifiedAt) throw new NotFoundException();
      const existing = await tx.payment.findUnique({ where: { userId_requestKey: { userId, requestKey } } });
      if (existing) {
        if (existing.planCode !== planCode) throw new ConflictException({ code: 'REQUEST_ALREADY_USED', message: 'Checkout key already used for another plan' });
        return existing;
      }
      const plan = await tx.billingPlan.findUnique({ where: { code: planCode } });
      if (!plan?.listed || !plan.purchasable || plan.amountMinor <= 0n || plan.durationMonths <= 0 || plan.currency !== 'VND') {
        throw new ConflictException({ code: 'PLAN_UNAVAILABLE', message: 'Plan is not available for purchase' });
      }
      return tx.payment.create({ data: {
        userId, requestKey, planCode, planName: plan.name, amountMinor: plan.amountMinor, currency: plan.currency,
        durationMonths: plan.durationMonths, expiresAt: new Date(Date.now() + linkTtl),
      } });
    });
    if (payment.state !== 'PENDING' || payment.expiresAt <= new Date() || payment.checkoutUrl) return paymentView(payment);
    const upstream = await this.provider.create(payment);
    const order = await this.lockPayment(payment, async (tx, current) => {
      this.assertLink(current, upstream.linkId);
      return tx.payment.update({ where: { id: current.id }, data: { providerLinkId: upstream.linkId, checkoutUrl: upstream.checkoutUrl } });
    });
    if (upstream.snapshot) return paymentView(await this.reconcile(order, upstream.snapshot));
    return paymentView(order);
  }

  async restore(userId: string, id: string) {
    const order = await this.owned(userId, id);
    if (order.state === 'PAID' || order.state === 'REFUNDED') return paymentView(order);
    await this.limiter.check('restore:' + userId, 24, 300_000);
    return paymentView(await this.reconcile(order, await this.provider.lookup(order.orderCode)));
  }

  async cancel(userId: string, id: string) {
    const order = await this.owned(userId, id);
    if (order.state !== 'PENDING') return paymentView(order);
    await this.limiter.check('cancel-order:' + userId, 10, 900_000);
    // Resolve first so an already settled payment cannot be presented as cancelled.
    const snapshot = await this.provider.lookup(order.orderCode);
    const checked = await this.reconcile(order, snapshot);
    if (checked.state !== 'PENDING') return paymentView(checked);
    return paymentView(await this.reconcile(checked, await this.provider.cancel(checked.orderCode)));
  }

  async webhook(payload: unknown) {
    const notice = this.provider.verifyWebhook(payload);
    if (!notice.settled) return;
    const order = await this.db.payment.findUnique({ where: { orderCode: notice.orderCode } });
    if (!order) return; // The provider also sends a signed registration probe for an unknown order.
    this.assertLink(order, notice.linkId);
    const eventKey = digest(JSON.stringify([notice.orderCode, notice.linkId, notice.reference]));
    const repeated = await this.db.paymentEvent.findUnique({ where: { provider_eventKey: { provider: order.provider, eventKey } } });
    if (repeated && (order.state === 'PAID' || order.state === 'REFUNDED')) return;
    const snapshot = await this.provider.lookup(order.orderCode);
    if (snapshot.linkId !== notice.linkId) throw new BadGatewayException('Webhook link does not match the verified order');
    await this.reconcile(order, snapshot, eventKey);
  }

  private assertLink(order: Payment, linkId: string) {
    if (order.providerLinkId && order.providerLinkId !== linkId) throw new BadGatewayException('Provider link mismatch');
  }

  private lockPayment<T>(order: Payment, action: (tx: Prisma.TransactionClient, current: Payment) => Promise<T>) {
    return this.db.$transaction(async tx => {
      if (order.userId) await lockUser(tx, order.userId);
      await tx.$queryRaw`SELECT id FROM payments WHERE id = ${order.id}::uuid FOR UPDATE`;
      const current = await tx.payment.findUniqueOrThrow({ where: { id: order.id } });
      return action(tx, current);
    });
  }

  private reconcile(order: Payment, provider: ProviderSnapshot, eventKey?: string) {
    if (provider.orderCode !== order.orderCode || provider.amountMinor !== order.amountMinor) {
      throw new BadGatewayException({ code: 'PROVIDER_MISMATCH', message: 'Verified order or amount does not match' });
    }
    return this.lockPayment(order, async (tx, current) => {
      this.assertLink(current, provider.linkId);
      if (eventKey) await tx.paymentEvent.createMany({
        data: [{ provider: current.provider, paymentId: current.id, eventKey }], skipDuplicates: true,
      });
      if (current.state === 'PAID' || current.state === 'REFUNDED') return current;
      if (provider.state !== 'PAID') {
        const state = current.state === 'PENDING' ? provider.state : current.state;
        return tx.payment.update({ where: { id: current.id }, data: { state, providerLinkId: provider.linkId } });
      }
      if (provider.paidMinor !== current.amountMinor || provider.remainingMinor !== 0n ||
        !provider.paidAt || provider.paidAt.getTime() < current.createdAt.getTime() - 5 * 60_000 ||
        provider.paidAt.getTime() > Date.now() + 5 * 60_000) {
        throw new BadGatewayException({ code: 'PROVIDER_MISMATCH', message: 'Payment amount or settlement date could not be reconciled' });
      }

      const paid = await tx.payment.update({
        where: { id: current.id }, data: { state: 'PAID', paidAt: provider.paidAt, providerLinkId: provider.linkId },
      });
      if (paid.userId) {
        await this.rebuildTerms(tx, paid.userId);
        await audit(tx, paid.userId, 'billing.payment.confirmed');
      }
      return paid;
    });
  }

  private async rebuildTerms(tx: Prisma.TransactionClient, userId: string) {
    const orders = await tx.payment.findMany({
      where: { userId, state: 'PAID', paidAt: { not: null } },
      select: { id: true, orderCode: true, planCode: true, paidAt: true, durationMonths: true },
    });
    const reservations = await tx.subscription.findMany({ where: { userId, source: 'ADMIN', revokedAt: null }, select: { startsAt: true, endsAt: true } });
    const terms = subscriptionTerms(orders.flatMap(order => order.paidAt ? [{ ...order, paidAt: order.paidAt }] : []), reservations);
    for (const { order, startsAt, endsAt } of terms) {
      await tx.subscription.upsert({
        where: { paymentId: order.id },
        create: { userId, planCode: order.planCode, paymentId: order.id, startsAt, endsAt },
        update: { startsAt, endsAt },
      });
    }
  }

  async recordRefund(actorId: string, id: string, reference: string) {
    const order = await this.db.payment.findUnique({ where: { id } });
    if (!order) throw new NotFoundException();
    try {
      return await this.lockPayment(order, async (tx, current) => {
        if (current.state === 'REFUNDED' && current.refundReference === reference) return paymentView(current);
        if (current.state !== 'PAID') throw new ConflictException({ code: 'REFUND_STATE', message: 'Only a confirmed payment can be marked refunded' });
        const refundedAt = new Date();
        const updated = await tx.payment.update({
          where: { id: current.id }, data: { state: 'REFUNDED', refundedAt, refundReference: reference },
        });
        await tx.subscription.updateMany({ where: { paymentId: current.id, revokedAt: null }, data: { revokedAt: refundedAt } });
        if (current.userId) await this.rebuildTerms(tx, current.userId);
        await audit(tx, actorId, 'billing.refund.recorded');
        return paymentView(updated);
      });
    } catch (failure) {
      if (failure instanceof Prisma.PrismaClientKnownRequestError && failure.code === 'P2002') {
        throw new ConflictException({ code: 'REFUND_REFERENCE_USED', message: 'The refund reference was already recorded' });
      }
      throw failure;
    }
  }
}
