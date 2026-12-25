import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { Sessions, type SignedIn } from '../session';
import { Dashboard } from './dashboard';
import { AssetDto, AssetUpdateDto, DashboardQuery, DebtDto, DebtPaymentDto, DebtUpdateDto, HistoryQuery, MovementDto, ValuationDto, WalletDto, WalletUpdateDto } from './dto';
import { Ledger } from './ledger';
import { jsonMoney } from './money';
import { FinanceResources } from './resources';
import { FinanceScope } from './scope';
import { MobilePush } from '../mobile/push';

@ApiTags('finance') @ApiCookieAuth() @UseGuards(Sessions)
@Controller('workspaces/:workspaceId')
export class FinanceController {
  constructor(
    private readonly scope: FinanceScope, private readonly resources: FinanceResources,
    private readonly ledger: Ledger, private readonly dashboard: Dashboard,
    private readonly push: MobilePush,
  ) {}

  @Get('wallets')
  async wallets(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string) {
    return jsonMoney(await this.scope.read(req.auth.userId, workspace, tx => this.resources.wallets(tx, workspace)));
  }

  @Post('wallets')
  async createWallet(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Body() input: WalletDto) {
    return jsonMoney(await this.scope.write(req.auth.userId, workspace, tx => this.resources.createWallet(tx, workspace, input)));
  }

  @Patch('wallets/:id')
  async updateWallet(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Param('id', ParseUUIDPipe) id: string, @Body() input: WalletUpdateDto) {
    return jsonMoney(await this.scope.write(req.auth.userId, workspace, tx => this.resources.updateWallet(tx, workspace, id, input)));
  }

  @Get('transactions')
  async history(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Query() query: HistoryQuery) {
    return jsonMoney(await this.scope.read(req.auth.userId, workspace, tx => this.ledger.history(tx, workspace, query)));
  }

  @Post('transactions')
  async post(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Body() input: MovementDto) {
    return jsonMoney(await this.scope.write(req.auth.userId, workspace, async tx => {
      const row = await this.ledger.movement(tx, workspace, input);
      await this.push.enqueue(tx, req.auth.userId, req.auth.sessionId, row.id + ':CREATE');
      return row;
    }));
  }

  @Patch('transactions/:id')
  async replace(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Param('id', ParseUUIDPipe) id: string, @Body() input: MovementDto) {
    return jsonMoney(await this.scope.write(req.auth.userId, workspace, async tx => {
      const row = await this.ledger.movement(tx, workspace, input, id);
      await this.push.enqueue(tx, req.auth.userId, req.auth.sessionId, row.id + ':UPDATE');
      return row;
    }));
  }

  @Delete('transactions/:id') @HttpCode(204)
  async void(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Param('id', ParseUUIDPipe) id: string) {
    await this.scope.write(req.auth.userId, workspace, async tx => {
      await this.ledger.void(tx, workspace, id);
      await this.push.enqueue(tx, req.auth.userId, req.auth.sessionId, id + ':DELETE');
    });
  }

  @Get('assets')
  async assets(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string) {
    return jsonMoney(await this.scope.read(req.auth.userId, workspace, tx => this.resources.assets(tx, workspace)));
  }

  @Post('assets')
  async createAsset(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Body() input: AssetDto) {
    return jsonMoney(await this.scope.write(req.auth.userId, workspace, tx => this.resources.createAsset(tx, workspace, input)));
  }

  @Patch('assets/:id')
  async updateAsset(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Param('id', ParseUUIDPipe) id: string, @Body() input: AssetUpdateDto) {
    return jsonMoney(await this.scope.write(req.auth.userId, workspace, tx => this.resources.updateAsset(tx, workspace, id, input)));
  }

  @Get('assets/:id/valuations')
  async valuations(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Param('id', ParseUUIDPipe) id: string) {
    return jsonMoney(await this.scope.read(req.auth.userId, workspace, tx => this.resources.valuations(tx, workspace, id)));
  }

  @Post('assets/:id/valuations')
  async valueAsset(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Param('id', ParseUUIDPipe) id: string, @Body() input: ValuationDto) {
    return jsonMoney(await this.scope.write(req.auth.userId, workspace, tx => this.resources.valueAsset(tx, workspace, id, input)));
  }

  @Get('debts')
  async debts(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string) {
    return jsonMoney(await this.scope.read(req.auth.userId, workspace, tx => this.resources.debts(tx, workspace)));
  }

  @Post('debts')
  async createDebt(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Body() input: DebtDto) {
    return jsonMoney(await this.scope.write(req.auth.userId, workspace, tx => this.resources.createDebt(tx, workspace, input)));
  }

  @Patch('debts/:id')
  async updateDebt(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Param('id', ParseUUIDPipe) id: string, @Body() input: DebtUpdateDto) {
    return jsonMoney(await this.scope.write(req.auth.userId, workspace, tx => this.resources.updateDebt(tx, workspace, id, input)));
  }

  @Post('debts/:id/payments')
  async pay(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Param('id', ParseUUIDPipe) id: string, @Body() input: DebtPaymentDto) {
    return jsonMoney(await this.scope.write(req.auth.userId, workspace, tx => this.ledger.payment(tx, workspace, id, input)));
  }

  @Get('dashboard')
  async summary(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Query() query: DashboardQuery) {
    return jsonMoney(await this.scope.read(req.auth.userId, workspace, tx => this.dashboard.get(tx, workspace, query)));
  }
}
