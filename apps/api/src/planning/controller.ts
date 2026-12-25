import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { financeError, jsonMoney, positive } from '../finance/money';
import { FinanceScope } from '../finance/scope';
import { Sessions, type SignedIn } from '../session';
import { compound, loanSchedule, presentValue, quantityOf } from './calculation';
import {
  CalculatorDto, ContributionDto, GoalDto, GoalUpdateDto, HoldingDto, PlanDto, PlanUpdateDto, PortfolioDto,
  PortfolioUpdateDto, PriceDto, TargetDto, TradeDto,
} from './dto';
import { Portfolios } from './portfolios';
import { Trackers } from './trackers';

@ApiTags('portfolio and planning') @ApiCookieAuth() @UseGuards(Sessions)
@Controller('workspaces/:workspaceId')
export class PlanningController {
  constructor(private readonly scope: FinanceScope, private readonly portfolios: Portfolios, private readonly trackers: Trackers) {}

  @Get('portfolios')
  async portfoliosList(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) w: string) {
    return jsonMoney(await this.scope.read(req.auth.userId, w, tx => this.portfolios.list(tx, w)));
  }

  @Post('portfolios')
  async portfolioCreate(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) w: string, @Body() input: PortfolioDto) {
    return jsonMoney(await this.scope.write(req.auth.userId, w, tx => this.portfolios.create(tx, w, input)));
  }

  @Get('portfolios/:id')
  async portfolioDetail(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) w: string, @Param('id', ParseUUIDPipe) id: string) {
    return jsonMoney(await this.scope.read(req.auth.userId, w, tx => this.portfolios.detail(tx, w, id)));
  }

  @Patch('portfolios/:id')
  async portfolioUpdate(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) w: string, @Param('id', ParseUUIDPipe) id: string, @Body() input: PortfolioUpdateDto) {
    return jsonMoney(await this.scope.write(req.auth.userId, w, tx => this.portfolios.update(tx, w, id, input)));
  }

  @Post('portfolios/:id/holdings')
  async holding(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) w: string, @Param('id', ParseUUIDPipe) id: string, @Body() input: HoldingDto) {
    return jsonMoney(await this.scope.write(req.auth.userId, w, tx => this.portfolios.createHolding(tx, w, id, input)));
  }

  @Patch('portfolios/:id/holdings/:holdingId')
  async holdingTarget(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) w: string, @Param('id', ParseUUIDPipe) id: string, @Param('holdingId', ParseUUIDPipe) holding: string, @Body() input: TargetDto) {
    return jsonMoney(await this.scope.write(req.auth.userId, w, tx => this.portfolios.target(tx, w, id, holding, input)));
  }

  @Get('portfolios/:id/holdings/:holdingId/prices')
  async prices(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) w: string, @Param('id', ParseUUIDPipe) id: string, @Param('holdingId', ParseUUIDPipe) holding: string) {
    return jsonMoney(await this.scope.read(req.auth.userId, w, tx => this.portfolios.priceHistory(tx, w, id, holding)));
  }

  @Post('portfolios/:id/holdings/:holdingId/prices')
  async price(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) w: string, @Param('id', ParseUUIDPipe) id: string, @Param('holdingId', ParseUUIDPipe) holding: string, @Body() input: PriceDto) {
    return jsonMoney(await this.scope.write(req.auth.userId, w, tx => this.portfolios.price(tx, w, id, holding, input)));
  }

  @Get('portfolios/:id/trades')
  async trades(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) w: string, @Param('id', ParseUUIDPipe) id: string, @Query('after', new ParseIntPipe({ optional: true })) after?: number) {
    if (after !== undefined && (after <= 0 || after > 2147483647)) financeError(400, 'INVALID_CURSOR', 'Invalid trade cursor');
    return jsonMoney(await this.scope.read(req.auth.userId, w, tx => this.portfolios.trades(tx, w, id, after)));
  }

  @Post('portfolios/:id/trades')
  async trade(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) w: string, @Param('id', ParseUUIDPipe) id: string, @Body() input: TradeDto) {
    const row = await this.scope.write(req.auth.userId, w, tx => this.portfolios.trade(tx, w, id, input));
    return jsonMoney({ ...row, quantity: quantityOf(row.units) });
  }

  @Get('savings-plans')
  async plans(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) w: string) {
    return jsonMoney(await this.scope.read(req.auth.userId, w, tx => this.trackers.plans(tx, w)));
  }

  @Post('savings-plans')
  async planCreate(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) w: string, @Body() input: PlanDto) {
    return jsonMoney(await this.scope.write(req.auth.userId, w, tx => this.trackers.createPlan(tx, w, input)));
  }

  @Patch('savings-plans/:id')
  async planUpdate(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) w: string, @Param('id', ParseUUIDPipe) id: string, @Body() input: PlanUpdateDto) {
    return jsonMoney(await this.scope.write(req.auth.userId, w, tx => this.trackers.updatePlan(tx, w, id, input)));
  }

  @Get('savings-plans/:id/projection')
  async projection(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) w: string, @Param('id', ParseUUIDPipe) id: string) {
    return jsonMoney(await this.scope.read(req.auth.userId, w, tx => this.trackers.projectPlan(tx, w, id)));
  }

  @Get('savings-plans/:id/contributions')
  async planHistory(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) w: string, @Param('id', ParseUUIDPipe) id: string) {
    return jsonMoney(await this.scope.read(req.auth.userId, w, tx => this.trackers.planHistory(tx, w, id)));
  }

  @Post('savings-plans/:id/contributions')
  async planContribute(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) w: string, @Param('id', ParseUUIDPipe) id: string, @Body() input: ContributionDto) {
    return jsonMoney(await this.scope.write(req.auth.userId, w, tx => this.trackers.contributePlan(tx, w, id, input)));
  }

  @Get('goals')
  async goals(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) w: string) {
    return jsonMoney(await this.scope.read(req.auth.userId, w, tx => this.trackers.goals(tx, w)));
  }

  @Post('goals')
  async goalCreate(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) w: string, @Body() input: GoalDto) {
    return jsonMoney(await this.scope.write(req.auth.userId, w, tx => this.trackers.createGoal(tx, w, input)));
  }

  @Patch('goals/:id')
  async goalUpdate(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) w: string, @Param('id', ParseUUIDPipe) id: string, @Body() input: GoalUpdateDto) {
    return jsonMoney(await this.scope.write(req.auth.userId, w, tx => this.trackers.updateGoal(tx, w, id, input)));
  }

  @Get('goals/:id/contributions')
  async goalHistory(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) w: string, @Param('id', ParseUUIDPipe) id: string) {
    return jsonMoney(await this.scope.read(req.auth.userId, w, tx => this.trackers.goalHistory(tx, w, id)));
  }

  @Post('goals/:id/contributions')
  async goalContribute(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) w: string, @Param('id', ParseUUIDPipe) id: string, @Body() input: ContributionDto) {
    return jsonMoney(await this.scope.write(req.auth.userId, w, tx => this.trackers.contributeGoal(tx, w, id, input)));
  }
}

@ApiTags('calculations')
@Controller('calculations')
export class CalculationController {
  @Post() @HttpCode(200)
  calculate(@Body() input: CalculatorDto) {
    const { kind, currency, months, annualBps } = input;
    const amount = BigInt(input.amountMinor);
    const meta = { kind, currency };
    if (kind === 'LOAN') {
      if (annualBps < 0) financeError(400, 'INVALID_CALC_RATE', 'Loan interest cannot be negative');
      return jsonMoney({ ...meta, ...loanSchedule(positive(amount), annualBps, months) });
    }
    if (kind === 'INFLATION' || kind === 'PRESENT_VALUE') {
      return jsonMoney({ ...meta, presentMinor: presentValue(amount, kind === 'INFLATION' ? input.inflationBps ?? 0 : annualBps, months) });
    }
    if (kind === 'TARGET' && input.targetMinor === undefined) financeError(400, 'CALC_TARGET_REQUIRED', 'A positive target amount is required');
    const target = kind === 'TARGET' ? positive(BigInt(input.targetMinor!)) : undefined;
    const result = compound({
      initialMinor: amount, periodicMinor: BigInt(input.monthlyMinor ?? '0'), periods: months, perYear: 12,
      annualBps, inflationBps: input.inflationBps ?? 0, timing: input.timing ?? 'END',
    }, target);
    return jsonMoney({ ...meta, ...result });
  }
}
