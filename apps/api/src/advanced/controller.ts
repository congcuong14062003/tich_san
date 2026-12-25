import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req, StreamableFile, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { Sessions, type SignedIn } from '../session';
import { FinanceScope } from '../finance/scope';
import { Entitlements } from '../billing/entitlements';
import { Dashboard } from '../finance/dashboard';
import { jsonMoney } from '../finance/money';
import { csvCell } from '../billing/csv';
import { fireProjection } from './fire';
import { Families } from './family';
import { Assistant } from './assistant';
import { AcceptDto, AssistantDto, AssistantHistoryDto, FamilyDto, FireDto, InviteDto, MemberDto, ReportDto } from './dto';

@ApiTags('advanced planning') @ApiCookieAuth() @UseGuards(Sessions)
@Controller()
export class AdvancedController {
  constructor(
    private readonly scope: FinanceScope, private readonly rights: Entitlements, private readonly dashboard: Dashboard,
    private readonly families: Families, private readonly assistant: Assistant,
  ) {}

  @Post('workspaces/:workspaceId/fire') @HttpCode(200)
  fire(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) w: string, @Body() input: FireDto) {
    return this.scope.read(req.auth.userId, w, async tx => {
      await this.rights.require(tx, req.auth.userId, 'FIRE');
      return fireProjection(input);
    });
  }

  @Get('workspaces/:workspaceId/reports/advanced')
  report(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) w: string, @Query() input: ReportDto) {
    return this.scope.read(req.auth.userId, w, async tx => {
      const workspace = await tx.workspace.findUniqueOrThrow({ where: { id: w } });
      await this.rights.require(tx, (workspace.personalOwnerId ?? workspace.familyOwnerId)!, 'ADVANCED_REPORTS');
      return jsonMoney(await this.dashboard.get(tx, w, { period: 'custom', ...input }));
    });
  }

  @Get('workspaces/:workspaceId/reports/advanced.csv')
  async csv(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) w: string, @Query() input: ReportDto) {
    const csv = await this.scope.read(req.auth.userId, w, async tx => {
      const workspace = await tx.workspace.findUniqueOrThrow({ where: { id: w } });
      await this.rights.require(tx, (workspace.personalOwnerId ?? workspace.familyOwnerId)!, 'ADVANCED_REPORTS');
      const data = await this.dashboard.get(tx, w, { period: 'custom', ...input });
      const rows = [
        ['section', 'currency', 'date_or_category', 'income_minor', 'expenses_minor', 'net_minor'],
        ...data.groups.map(g => ['current_net_worth', g.currency, '', '', '', g.netWorthMinor.toString()]),
        ...data.cashFlow.map(g => ['cash_flow', g.currency, g.bucket, g.income, g.expenses, (BigInt(g.income) - BigInt(g.expenses)).toString()]),
        ...data.expenseCategories.map(g => ['expense_category', g.currency, g.category, '', g.amountMinor, '']),
      ];
      return '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
    });
    return new StreamableFile(Buffer.from(csv, 'utf8'), { type: 'text/csv; charset=utf-8', disposition: 'attachment; filename="tichsan-advanced.csv"' });
  }

  @Post('families')
  family(@Req() req: SignedIn, @Body() input: FamilyDto) { return this.families.create(req.auth.userId, input.name); }

  @Get('families/:workspaceId/members')
  members(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) w: string) { return this.families.members(req.auth.userId, w); }

  @Post('families/:workspaceId/invitations')
  invite(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) w: string, @Body() input: InviteDto) {
    return this.families.invite(req.auth.userId, w, input);
  }

  @Post('families/accept') @HttpCode(200)
  accept(@Req() req: SignedIn, @Body() input: AcceptDto) { return this.families.accept(req.auth.userId, input.token); }

  @Delete('families/:workspaceId/invitations/:id') @HttpCode(204)
  revoke(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) w: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.families.revoke(req.auth.userId, w, id);
  }

  @Patch('families/:workspaceId/members/:userId') @HttpCode(204)
  role(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) w: string, @Param('userId', ParseUUIDPipe) id: string, @Body() input: MemberDto) {
    return this.families.changeMember(req.auth.userId, w, id, input.role);
  }

  @Delete('families/:workspaceId/members/:userId') @HttpCode(204)
  remove(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) w: string, @Param('userId', ParseUUIDPipe) id: string) {
    return this.families.changeMember(req.auth.userId, w, id);
  }

  @Get('assistant/status')
  aiStatus(@Req() req: SignedIn) { return this.assistant.status(req.auth.userId); }

  @Get('assistant/history')
  aiHistory(@Req() req: SignedIn, @Query() input: AssistantHistoryDto) { return this.assistant.history(req.auth.userId, input.limit); }

  @Post('workspaces/:workspaceId/assistant') @HttpCode(200)
  ask(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) w: string, @Body() input: AssistantDto) {
    return this.assistant.ask(req.auth.userId, w, input);
  }
}
