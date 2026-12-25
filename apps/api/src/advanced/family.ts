import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { Database, audit, lockUser } from '../database';
import { Entitlements } from '../billing/entitlements';
import { digest, randomToken } from '../crypto';
import type { InviteDto } from './dto';

@Injectable()
export class Families {
  constructor(private readonly db: Database, private readonly rights: Entitlements) {}

  async owner(tx: Prisma.TransactionClient, userId: string, workspaceId: string) {
    await tx.$queryRaw`SELECT id FROM workspaces WHERE id = ${workspaceId}::uuid FOR UPDATE`;
    const space = await tx.workspace.findFirst({ where: { id: workspaceId, kind: 'FAMILY', familyOwnerId: userId } });
    if (!space) throw new NotFoundException();
    return space;
  }

  create(userId: string, name: string) {
    return this.db.$transaction(async tx => {
      await lockUser(tx, userId);
      await this.rights.require(tx, userId, 'FAMILY_MEMBERS');
      if (await tx.workspace.findUnique({ where: { familyOwnerId: userId } })) throw new ConflictException('One owned family per account');
      const space = await tx.workspace.create({
        data: { name: name.trim(), kind: 'FAMILY', familyOwnerId: userId, memberships: { create: { userId, role: 'OWNER' } } },
        select: { id: true, name: true, kind: true },
      });
      await audit(tx, userId, 'family.created');
      return space;
    });
  }

  async seats(tx: Prisma.TransactionClient, owner: string) {
    const access = await this.rights.forUser(tx, owner);
    const rule = access.features.find(row => row.feature === 'FAMILY_MEMBERS' && row.enabled);
    if (!rule) throw new ForbiddenException({ code: 'PREMIUM_REQUIRED', message: 'Family plan required' });
    return rule.quota;
  }

  invite(userId: string, workspaceId: string, input: InviteDto) {
    return this.db.$transaction(async tx => {
      await this.owner(tx, userId, workspaceId);
      const limit = await this.seats(tx, userId);
      const email = input.email.toLowerCase().trim();
      const members = await tx.workspaceMember.findMany({ where: { workspaceId }, include: { user: { select: { email: true } } } });
      if (members.some(member => member.user.email === email)) throw new ConflictException('Already a member');
      await tx.familyInvitation.updateMany({ where: { workspaceId, email, acceptedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
      const pending = await tx.familyInvitation.count({ where: { workspaceId, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } } });
      if (limit !== null && members.length + pending >= limit) throw new ConflictException({ code: 'FAMILY_LIMIT', message: 'Family seat limit reached' });
      const token = randomToken();
      const row = await tx.familyInvitation.create({ data: {
        workspaceId, email, role: input.role, tokenDigest: digest(token), expiresAt: new Date(Date.now() + 72 * 3600_000),
      }, select: { id: true, email: true, role: true, expiresAt: true } });
      await audit(tx, userId, 'family.invited');
      return { ...row, token };
    });
  }

  accept(userId: string, token: string) {
    return this.db.$transaction(async tx => {
      const invitation = await tx.familyInvitation.findUnique({ where: { tokenDigest: digest(token) } });
      if (!invitation) throw new NotFoundException();
      await tx.$queryRaw`SELECT id FROM workspaces WHERE id = ${invitation.workspaceId}::uuid FOR UPDATE`;
      const current = await tx.familyInvitation.findUniqueOrThrow({ where: { id: invitation.id }, include: { workspace: true } });
      const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      if (current.email !== user.email || !user.verifiedAt || current.revokedAt) throw new NotFoundException();
      const where = { workspaceId_userId: { workspaceId: current.workspaceId, userId } };
      const member = await tx.workspaceMember.findUnique({ where });
      if (current.acceptedAt) {
        if (!member) throw new NotFoundException();
        return { workspaceId: current.workspaceId, role: member.role };
      }
      if (current.expiresAt <= new Date()) throw new ConflictException({ code: 'INVITE_EXPIRED', message: 'Invitation expired' });
      const limit = await this.seats(tx, current.workspace.familyOwnerId!);
      const count = await tx.workspaceMember.count({ where: { workspaceId: current.workspaceId } });
      if (!member && limit !== null && count >= limit) throw new ConflictException({ code: 'FAMILY_LIMIT', message: 'Family seat limit reached' });
      const saved = await tx.workspaceMember.upsert({ where, update: {}, create: { workspaceId: current.workspaceId, userId, role: current.role } });
      await tx.familyInvitation.update({ where: { id: current.id }, data: { acceptedAt: new Date() } });
      await audit(tx, userId, 'family.joined');
      return { workspaceId: current.workspaceId, role: saved.role };
    });
  }

  members(userId: string, workspaceId: string) {
    return this.db.$transaction(async tx => {
      const member = await tx.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId, userId } }, include: { workspace: true } });
      if (!member || member.workspace.kind !== 'FAMILY') throw new NotFoundException();
      const members = await tx.workspaceMember.findMany({ where: { workspaceId }, select: {
        userId: true, role: true, user: { select: { email: true, profile: { select: { name: true } } } },
      } });
      const invitations = member.role === 'OWNER' ? await tx.familyInvitation.findMany({
        where: { workspaceId, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
        select: { id: true, email: true, role: true, expiresAt: true }, orderBy: { createdAt: 'desc' }, take: 100,
      }) : [];
      return { members, invitations };
    }, { isolationLevel: 'RepeatableRead' });
  }

  changeMember(userId: string, workspaceId: string, target: string, role?: 'MEMBER' | 'VIEWER') {
    return this.db.$transaction(async tx => {
      await this.owner(tx, userId, workspaceId);
      if (target === userId) throw new ConflictException('Owner membership is required');
      const where = { workspaceId, userId: target, role: { not: 'OWNER' as const } };
      if (role) {
        await this.rights.require(tx, userId, 'FAMILY_MEMBERS');
        await tx.workspaceMember.updateMany({ where, data: { role } });
      } else await tx.workspaceMember.deleteMany({ where });
      await audit(tx, userId, role ? 'family.role-changed' : 'family.member-removed');
    });
  }

  revoke(userId: string, workspaceId: string, id: string) {
    return this.db.$transaction(async tx => {
      await this.owner(tx, userId, workspaceId);
      await tx.familyInvitation.updateMany({ where: { id, workspaceId }, data: { revokedAt: new Date() } });
      await audit(tx, userId, 'family.invitation-revoked');
    });
  }
}
