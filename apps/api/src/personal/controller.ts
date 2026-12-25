import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Sessions, type SignedIn } from '../session';
import { FinanceScope } from '../finance/scope';
import { jsonMoney } from '../finance/money';
import { PersonalFinance } from './service';
import { ActionQuery, AlertReadDto, BudgetDto, CategoryDto, CollectDto, CommandDto, CommandPreviewDto, FlowQuery, LendDto, PreferencesDto, RebalanceDto, ReconcileDto, RoutineDto, RunDto, TemplateDto } from './dto';
@ApiTags('personal finance') @UseGuards(Sessions)
@Controller('workspaces/:workspaceId/personal')
export class PersonalController {
  constructor(private readonly scope: FinanceScope, private readonly personal: PersonalFinance) {}
  @Get('overview')
  overview(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Query() query: FlowQuery) {
    return this.scope.read(req.auth.userId, workspace, async tx => jsonMoney(await this.personal.overview(tx, workspace, query.currency ?? 'VND', query.month)));
  }
  @Get('categories')
  categories(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string) {
    return this.scope.read(req.auth.userId, workspace, tx => this.personal.categories(tx, workspace));
  }
  @Post('categories')
  category(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Body() input: CategoryDto) {
    return this.scope.write(req.auth.userId, workspace, tx => this.personal.saveCategory(tx, workspace, input));
  }
  @Patch('categories/:id')
  editCategory(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Param('id', ParseUUIDPipe) id: string, @Body() input: CategoryDto) {
    return this.scope.write(req.auth.userId, workspace, tx => this.personal.saveCategory(tx, workspace, input, id));
  }
  @Post('budgets')
  budget(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Body() input: BudgetDto) {
    return this.scope.write(req.auth.userId, workspace, async tx => jsonMoney(await this.personal.saveBudget(tx, workspace, input)));
  }
  @Patch('budgets/:id')
  editBudget(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Param('id', ParseUUIDPipe) id: string, @Body() input: BudgetDto) {
    return this.scope.write(req.auth.userId, workspace, async tx => jsonMoney(await this.personal.saveBudget(tx, workspace, input, id)));
  }
  @Post('budgets/rebalance') @HttpCode(200)
  rebalance(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Body() input: RebalanceDto) {
    return this.scope.write(req.auth.userId, workspace, async tx => jsonMoney(await this.personal.rebalance(tx, workspace, input)));
  }
  @Patch('preferences')
  preferences(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Body() input: PreferencesDto) {
    return this.scope.write(req.auth.userId, workspace, tx => this.personal.preferences(tx, workspace, input));
  }
  @Post('alerts/read') @HttpCode(200)
  readAlerts(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Body() input: AlertReadDto) {
    return this.scope.write(req.auth.userId, workspace, tx => this.personal.readAlerts(tx, workspace, input));
  }
  @Post('checkin') @HttpCode(200)
  checkin(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string) {
    return this.scope.write(req.auth.userId, workspace, tx => this.personal.checkin(tx, workspace));
  }
  @Get('templates')
  templates(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string) {
    return this.scope.read(req.auth.userId, workspace, async tx => jsonMoney(await this.personal.templates(tx, workspace)));
  }
  @Post('templates')
  template(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Body() input: TemplateDto) {
    return this.scope.write(req.auth.userId, workspace, async tx => jsonMoney(await this.personal.saveTemplate(tx, workspace, input)));
  }
  @Patch('templates/:id')
  editTemplate(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Param('id', ParseUUIDPipe) id: string, @Body() input: TemplateDto) {
    return this.scope.write(req.auth.userId, workspace, async tx => jsonMoney(await this.personal.saveTemplate(tx, workspace, input, id)));
  }
  @Post('templates/:id/run') @HttpCode(200)
  executeTemplate(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Param('id', ParseUUIDPipe) id: string, @Body() input: RunDto) {
    return this.scope.write(req.auth.userId, workspace, async tx => jsonMoney(await this.personal.executeTemplate(tx, workspace, id, input)));
  }
  @Get('routines')
  routines(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string) {
    return this.scope.read(req.auth.userId, workspace, async tx => jsonMoney(await this.personal.routines(tx, workspace)));
  }
  @Post('routines')
  routine(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Body() input: RoutineDto) {
    return this.scope.write(req.auth.userId, workspace, async tx => jsonMoney(await this.personal.saveRoutine(tx, workspace, input)));
  }
  @Patch('routines/:id')
  editRoutine(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Param('id', ParseUUIDPipe) id: string, @Body() input: RoutineDto) {
    return this.scope.write(req.auth.userId, workspace, async tx => jsonMoney(await this.personal.saveRoutine(tx, workspace, input, id)));
  }
  @Post('routines/:id/run') @HttpCode(200)
  runRoutine(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Param('id', ParseUUIDPipe) id: string, @Body() input: RunDto) {
    return this.scope.write(req.auth.userId, workspace, async tx => jsonMoney(await this.personal.runRoutine(tx, workspace, id, input)));
  }
  @Post('reconcile') @HttpCode(200)
  reconcile(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Body() input: ReconcileDto) {
    return this.scope.write(req.auth.userId, workspace, async tx => jsonMoney(await this.personal.reconcile(tx, workspace, input)));
  }
  @Post('commands/preview') @HttpCode(200)
  preview(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Body() input: CommandPreviewDto) {
    return this.scope.read(req.auth.userId, workspace, async tx => this.personal.preview(input.text, tx, workspace));
  }
  @Post('commands') @HttpCode(200)
  command(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Body() input: CommandDto) {
    return this.scope.write(req.auth.userId, workspace, async tx => jsonMoney(await this.personal.command(tx, workspace, req.auth.userId, input)));
  }
  @Post('receivables/:id/collect') @HttpCode(200)
  collect(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Param('id', ParseUUIDPipe) id: string, @Body() input: CollectDto) {
    return this.scope.write(req.auth.userId, workspace, async tx => jsonMoney(await this.personal.collect(tx, workspace, id, input)));
  }
  @Get('loans')
  loans(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string) {
    return this.scope.read(req.auth.userId, workspace, async tx => jsonMoney(await this.personal.loans(tx, workspace)));
  }
  @Post('loans') @HttpCode(200)
  lend(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Body() input: LendDto) {
    return this.scope.write(req.auth.userId, workspace, async tx => jsonMoney(await this.personal.lend(tx, workspace, input)));
  }
  @Get('actions')
  actions(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Query() query: ActionQuery) {
    return this.scope.read(req.auth.userId, workspace, tx => tx.financeAction.findMany({ where: { workspaceId: workspace }, orderBy: { createdAt: 'desc' }, take: query.limit ?? 20,
      select: { id: true, kind: true, result: true, createdAt: true, undoneAt: true } }));
  }
  @Post('actions/:id/undo') @HttpCode(200)
  undo(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.scope.write(req.auth.userId, workspace, tx => this.personal.undo(tx, workspace, req.auth.userId, id));
  }
}
