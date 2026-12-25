import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type FinancialGoal, type SavingsPlan } from '@prisma/client';
import { Entitlements } from '../billing/entitlements';
import { currentDay, dateKey, financeError, parseDay, positive, postedDay } from '../finance/money';
import { addMonths, compound, schedule } from './calculation';
import type { ContributionDto, GoalDetailsDto, GoalDto, GoalUpdateDto, PlanDetailsDto, PlanDto, PlanUpdateDto } from './dto';

function progress(current: bigint, target: bigint) {
  const capped = current > target ? target : current;
  return { currentMinor: current, remainingMinor: target - capped, progressBps: Number(capped * 10000n / target) };
}

function asContribution(input: ContributionDto) {
  return { amountMinor: positive(BigInt(input.amountMinor)), occurredOn: postedDay(input.occurredOn), note: input.note?.trim() || null, requestId: input.requestId };
}

function assertReplay(prior: { amountMinor: bigint; occurredOn: Date; note: string | null }, next: ReturnType<typeof asContribution>, sameParent: boolean) {
  if (!sameParent || prior.amountMinor !== next.amountMinor || prior.occurredOn.getTime() !== next.occurredOn.getTime() || prior.note !== next.note) {
    financeError(409, 'REQUEST_ALREADY_USED', 'A contribution key was used with different data');
  }
}

function planFields(input: PlanDetailsDto) {
  const { name, kind, annualBps, lowBps, highBps, inflationBps, frequency } = input;
  const startsOn = parseDay(input.startsOn);
  const endsOn = parseDay(input.endsOn);
  const dates = schedule(startsOn, endsOn, frequency);
  if (!dates.periods) financeError(400, 'PLAN_DATES', 'The plan must contain at least one scheduled contribution');
  if (lowBps > annualBps || annualBps > highBps) financeError(400, 'SCENARIO_ORDER', 'Expected return must lie between the low and high scenarios');
  return {
    name, kind, annualBps, lowBps, highBps, inflationBps, frequency, startsOn, endsOn,
    targetMinor: positive(BigInt(input.targetMinor)), periodicMinor: BigInt(input.periodicMinor),
  };
}

function goalFields(input: GoalDetailsDto) {
  return { name: input.name, kind: input.kind, targetMinor: positive(BigInt(input.targetMinor)),
    monthlyMinor: BigInt(input.monthlyMinor), dueOn: parseDay(input.dueOn) };
}

@Injectable()
export class Trackers {
  constructor(private readonly rights: Entitlements) {}

  private async plan(tx: Prisma.TransactionClient, workspaceId: string, id: string) {
    const plan = await tx.savingsPlan.findUnique({ where: { workspaceId_id: { workspaceId, id } } });
    if (!plan) throw new NotFoundException();
    return plan;
  }

  private async goal(tx: Prisma.TransactionClient, workspaceId: string, id: string) {
    const goal = await tx.financialGoal.findUnique({ where: { workspaceId_id: { workspaceId, id } } });
    if (!goal) throw new NotFoundException();
    return goal;
  }

  private planProgress(plan: SavingsPlan, contributed: bigint) {
    const today = dateKey(currentDay());
    const dates = schedule(plan.startsOn, plan.endsOn, plan.frequency);
    const upcoming = dates.dates.slice(1).find(day => day > today) ?? null;
    const completed = dates.dates.slice(1).filter(day => day <= today).length;
    const expectedMinor = plan.initialMinor + BigInt(completed) * plan.periodicMinor;
    return { ...plan, ...progress(plan.initialMinor + contributed, plan.targetMinor), expectedMinor,
      differenceMinor: plan.initialMinor + contributed - expectedMinor, nextContributionOn: plan.archivedAt ? null : upcoming };
  }

  async plans(tx: Prisma.TransactionClient, workspaceId: string) {
    const plans = await tx.savingsPlan.findMany({ where: { workspaceId }, orderBy: [{ archivedAt: { sort: 'asc', nulls: 'first' } }, { createdAt: 'desc' }, { id: 'desc' }] });
    const totals = await tx.planContribution.groupBy({ by: ['planId'], where: { workspaceId }, _sum: { amountMinor: true } });
    const byId = new Map(totals.map(row => [row.planId, row._sum.amountMinor ?? 0n]));
    return plans.map(plan => this.planProgress(plan, byId.get(plan.id) ?? 0n));
  }

  createPlan(tx: Prisma.TransactionClient, workspaceId: string, input: PlanDto) {
    return tx.savingsPlan.create({ data: { ...planFields(input), workspaceId, currency: input.currency, initialMinor: BigInt(input.initialMinor) } });
  }

  async updatePlan(tx: Prisma.TransactionClient, workspaceId: string, id: string, input: PlanUpdateDto) {
    const plan = await this.plan(tx, workspaceId, id);
    const fields = planFields(input);
    const outside = await tx.planContribution.findFirst({
      where: { workspaceId, planId: id, OR: [{ occurredOn: { lt: fields.startsOn } }, { occurredOn: { gt: fields.endsOn } }] },
      select: { id: true },
    });
    if (outside) financeError(409, 'CONTRIBUTION_DATE', 'Plan dates must cover recorded contributions');
    return tx.savingsPlan.update({
      where: { workspaceId_id: { workspaceId, id } },
      data: { ...fields, archivedAt: input.archived ? plan.archivedAt ?? new Date() : null },
    });
  }

  async projectPlan(tx: Prisma.TransactionClient, workspaceId: string, id: string) {
    const plan = await this.plan(tx, workspaceId, id);
    const dates = schedule(plan.startsOn, plan.endsOn, plan.frequency);
    const data = {
      initialMinor: plan.initialMinor, periodicMinor: plan.periodicMinor, inflationBps: plan.inflationBps,
      periods: dates.periods, perYear: dates.perYear,
    };
    const base = compound({ ...data, annualBps: plan.annualBps });
    const low = compound({ ...data, annualBps: plan.lowBps });
    const high = compound({ ...data, annualBps: plan.highBps });
    return {
      currency: plan.currency, frequency: plan.frequency, endsOn: dateKey(plan.endsOn), lastContributionOn: dates.dates[dates.periods],
      baseMinor: base.futureMinor, lowMinor: low.futureMinor, highMinor: high.futureMinor,
      realMinor: base.realMinor, contributedMinor: base.contributedMinor,
      rows: base.rows.map((row, index) => ({
        ...row, through: dates.dates[row.period], lowMinor: low.rows[index].futureMinor, highMinor: high.rows[index].futureMinor,
      })),
    };
  }

  async planHistory(tx: Prisma.TransactionClient, workspaceId: string, id: string) {
    await this.plan(tx, workspaceId, id);
    return tx.planContribution.findMany({ where: { workspaceId, planId: id }, orderBy: [{ occurredOn: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }], take: 100 });
  }

  async contributePlan(tx: Prisma.TransactionClient, workspaceId: string, id: string, input: ContributionDto) {
    const plan = await this.plan(tx, workspaceId, id);
    const data = asContribution(input);
    const prior = await tx.planContribution.findUnique({ where: { workspaceId_requestId: { workspaceId, requestId: input.requestId } } });
    if (prior) { assertReplay(prior, data, prior.planId === id); return prior; }
    if (plan.archivedAt) financeError(409, 'TRACKER_ARCHIVED', 'Restore this plan before contributing');
    if (data.occurredOn < plan.startsOn || data.occurredOn > plan.endsOn) financeError(400, 'CONTRIBUTION_DATE', 'Contribution is outside the plan dates');
    return tx.planContribution.create({ data: { ...data, workspaceId, planId: id } });
  }

  private goalProgress(goal: FinancialGoal, contributed: bigint) {
    const actual = progress(goal.initialMinor + contributed, goal.targetMinor);
    const today = currentDay();
    const calendarMonths = (goal.dueOn.getUTCFullYear() - today.getUTCFullYear()) * 12 + goal.dueOn.getUTCMonth() - today.getUTCMonth();
    const buckets = goal.dueOn > today ? calendarMonths + (addMonths(today, calendarMonths) < goal.dueOn ? 1 : 0) : 0;
    const monthlyRequiredMinor = buckets > 0 ? (actual.remainingMinor + BigInt(buckets) - 1n) / BigInt(buckets)
      : actual.remainingMinor === 0n ? 0n : null;
    const months = actual.remainingMinor > 0n && goal.monthlyMinor > 0n
      ? (actual.remainingMinor + goal.monthlyMinor - 1n) / goal.monthlyMinor : null;
    return { ...goal, ...actual, monthlyRequiredMinor,
      estimatedOn: months !== null && months <= 600n ? dateKey(addMonths(today, Number(months))) : null,
      milestones: [25, 50, 75, 100].map(percent => ({ percent, reached: actual.progressBps >= percent * 100 })),
    };
  }

  async goals(tx: Prisma.TransactionClient, workspaceId: string) {
    const rows = await tx.financialGoal.findMany({ where: { workspaceId }, orderBy: [{ archivedAt: { sort: 'asc', nulls: 'first' } }, { dueOn: 'asc' }, { id: 'asc' }] });
    const totals = await tx.goalContribution.groupBy({ by: ['goalId'], where: { workspaceId }, _sum: { amountMinor: true } });
    const byId = new Map(totals.map(row => [row.goalId, row._sum.amountMinor ?? 0n]));
    return rows.map(row => this.goalProgress(row, byId.get(row.id) ?? 0n));
  }

  private async goalLimit(tx: Prisma.TransactionClient, workspaceId: string) {
    const active = await tx.financialGoal.count({ where: { workspaceId, archivedAt: null } });
    await this.rights.checkCapacity(tx, workspaceId, 'GOALS', active, 'GOAL_LIMIT');
  }

  async createGoal(tx: Prisma.TransactionClient, workspaceId: string, input: GoalDto) {
    const fields = goalFields(input);
    if (fields.dueOn < currentDay()) financeError(400, 'GOAL_DUE', 'The goal date cannot be in the past');
    await this.goalLimit(tx, workspaceId);
    return tx.financialGoal.create({
      data: { ...fields, workspaceId, currency: input.currency, initialMinor: BigInt(input.initialMinor) },
    });
  }

  async updateGoal(tx: Prisma.TransactionClient, workspaceId: string, id: string, input: GoalUpdateDto) {
    const goal = await this.goal(tx, workspaceId, id);
    const fields = goalFields(input);
    if (fields.dueOn < currentDay() && fields.dueOn.getTime() !== goal.dueOn.getTime()) financeError(400, 'GOAL_DUE', 'A new due date cannot be in the past');
    if (goal.archivedAt && !input.archived) await this.goalLimit(tx, workspaceId);
    return tx.financialGoal.update({
      where: { workspaceId_id: { workspaceId, id } }, data: { ...fields, archivedAt: input.archived ? goal.archivedAt ?? new Date() : null },
    });
  }

  async goalHistory(tx: Prisma.TransactionClient, workspaceId: string, id: string) {
    await this.goal(tx, workspaceId, id);
    return tx.goalContribution.findMany({ where: { workspaceId, goalId: id }, orderBy: [{ occurredOn: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }], take: 100 });
  }

  async contributeGoal(tx: Prisma.TransactionClient, workspaceId: string, id: string, input: ContributionDto) {
    const goal = await this.goal(tx, workspaceId, id);
    const data = asContribution(input);
    const prior = await tx.goalContribution.findUnique({ where: { workspaceId_requestId: { workspaceId, requestId: input.requestId } } });
    if (prior) { assertReplay(prior, data, prior.goalId === id); return prior; }
    if (goal.archivedAt) financeError(409, 'TRACKER_ARCHIVED', 'Restore this goal before contributing');
    return tx.goalContribution.create({ data: { ...data, workspaceId, goalId: id } });
  }
}
