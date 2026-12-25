import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { BillingFeature, Prisma } from '@prisma/client';

@Injectable()
export class Entitlements {
  async forUser(tx: Prisma.TransactionClient, userId: string, now = new Date()) {
    const active = await tx.subscription.findFirst({
      where: { userId, revokedAt: null, startsAt: { lte: now }, endsAt: { gt: now } },
      orderBy: [{ endsAt: 'desc' }, { id: 'desc' }],
      include: { plan: { include: { entitlements: true } } },
    });
    const plan = active?.plan ?? await tx.billingPlan.findUniqueOrThrow({
      where: { code: 'FREE' }, include: { entitlements: true },
    });
    return {
      planCode: plan.code, planName: plan.name, validUntil: active?.endsAt ?? null,
      features: plan.entitlements.map(rule => ({ feature: rule.feature, enabled: rule.enabled, quota: rule.quota })),
    };
  }

  async require(tx: Prisma.TransactionClient, userId: string, feature: BillingFeature) {
    const rights = await this.forUser(tx, userId);
    if (!rights.features.some(rule => rule.feature === feature && rule.enabled)) {
      throw new ForbiddenException({ code: 'PREMIUM_REQUIRED', message: 'The current plan does not enable this feature' });
    }
  }

  async checkCapacity(tx: Prisma.TransactionClient, workspaceId: string, feature: BillingFeature, activeCount: number, errorCode: string) {
    const workspace = await tx.workspace.findUnique({ where: { id: workspaceId }, select: { personalOwnerId: true, familyOwnerId: true } });
    if (!workspace || !(workspace.personalOwnerId ?? workspace.familyOwnerId)) throw new NotFoundException();
    const rights = await this.forUser(tx, (workspace.personalOwnerId ?? workspace.familyOwnerId)!);
    const rule = rights.features.find(row => row.feature === feature);
    if (!rule?.enabled || (rule.quota !== null && activeCount >= rule.quota)) {
      throw new ConflictException({ code: errorCode, message: 'Active resource limit reached', quota: rule?.quota ?? 0 });
    }
  }
}
