import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Database } from '../database';
import { FinanceScope } from '../finance/scope';
import { currentDay, dateKey } from '../finance/money';
import { PersonalFinance } from './service';
import { stableId } from './math';
@Injectable()
export class PersonalScheduler implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private busy = false;
  private readonly logger = new Logger('PersonalScheduler');
  constructor(private readonly db: Database, private readonly scope: FinanceScope, private readonly personal: PersonalFinance) {}
  onModuleInit() {
    if (process.env.NODE_ENV === 'test' || process.env.PERSONAL_AUTOMATION_ENABLED === 'false') return;
    this.timer = setInterval(() => { void this.tick(); }, 60000);
    this.timer.unref();
  }
  onModuleDestroy() { clearInterval(this.timer); }
  async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      const due = await this.db.routine.findMany({ where: { active: true, autoExecute: true, nextOn: { lte: currentDay() } }, take: 20, orderBy: { nextOn: 'asc' },
        include: { workspace: { select: { personalOwnerId: true, familyOwnerId: true } } } });
      for (const item of due) {
        const userId = item.workspace.personalOwnerId ?? item.workspace.familyOwnerId;
        if (!userId) continue;
        try {
          await this.scope.write(userId, item.workspaceId, tx => this.personal.runRoutine(tx, item.workspaceId, item.id,
            { occurredOn: dateKey(item.nextOn), requestId: stableId(item.id + ':' + dateKey(item.nextOn)) }, true));
        } catch {
          await this.db.routine.updateMany({ where: { id: item.id, nextOn: item.nextOn }, data: { lastError: 'Chưa thực hiện được. Kiểm tra số dư, ví và quyền Premium.' } });
        }
      }
    } catch { this.logger.warn('Scheduled finance run failed'); }
    finally { this.busy = false; }
  }
}
