import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Database } from '../database';
import { Prisma } from '@prisma/client';
import { Entitlements } from '../billing/entitlements';

@Injectable()
export class FinanceScope {
  constructor(private readonly db: Database, private readonly rights: Entitlements) {}

  read<T>(userId: string, workspaceId: string, run: (tx: Prisma.TransactionClient) => Promise<T>) {
    return this.db.$transaction(async tx => {
      const member = await tx.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId, userId } } });
      if (!member) throw new NotFoundException();
      return run(tx);
    }, { isolationLevel: 'RepeatableRead', timeout: 10000 });
  }

  write<T>(userId: string, workspaceId: string, run: (tx: Prisma.TransactionClient) => Promise<T>) {
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM workspaces WHERE id = ${workspaceId}::uuid FOR UPDATE`;
      const member = await tx.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId, userId } }, include: { workspace: true },
      });
      if (!member) throw new NotFoundException();
      if (member.role === 'VIEWER') throw new ForbiddenException({ code: 'READ_ONLY', message: 'Read-only membership' });
      if (member.workspace.kind === 'FAMILY') await this.rights.require(tx, member.workspace.familyOwnerId!, 'FAMILY_MEMBERS');
      return run(tx);
    }, { isolationLevel: 'ReadCommitted', timeout: 10000 });
  }
}
