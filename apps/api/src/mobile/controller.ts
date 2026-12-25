import { MobilePersonal } from './personal';
import { NativeSession, NativeTransport } from './guards';
export { NativeSession, NativeTransport } from './guards';
import {
  Body, Controller, Delete, Get, HttpCode,
  Param, ParseUUIDPipe, Post, Put, Req, UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsOptional, IsString, IsUUID, Matches, ValidateNested } from 'class-validator';
import { AuthService } from '../auth.service';
import { LoginDto, TokenDto } from '../dto';
import { Dashboard } from '../finance/dashboard';
import { MovementDto } from '../finance/dto';
import { Ledger, receipt } from '../finance/ledger';
import { currentDay, dateKey, financeError, jsonMoney } from '../finance/money';
import { FinanceResources } from '../finance/resources';
import { FinanceScope } from '../finance/scope';
import { Trackers } from '../planning/trackers';
import { Sessions, type SignedIn } from '../session';
import { digest } from '../crypto';
import { MobilePush } from './push';

export function isNativeWrite(path: string, method: string) {
  return (['POST', 'DELETE'].includes(method) && /^\/api\/v1\/workspaces\/[\w-]+\/transactions\/[\w-]+\/receipt$/.test(path)) ||
    (['POST', 'PATCH', 'DELETE'].includes(method) && /^\/api\/v1\/workspaces\/[\w-]+\/personal\//.test(path)) ||
    (method === 'POST' && /^\/api\/v1\/auth\/mobile\/(login|refresh|logout)$/.test(path)) ||
    (method === 'POST' && /^\/api\/v1\/workspaces\/[\w-]+\/sync\/(transactions|personal)$/.test(path)) ||
    (['PUT', 'DELETE'].includes(method) && path === '/api/v1/mobile/push');
}

class RefreshDto extends TokenDto {
  @IsUUID('4') requestId!: string;
}

class PushDto {
  @IsString() @Matches(/^(?:Expo|Exponent)PushToken\[[\w-]{5,130}\]$/) token!: string;
}

class SyncWriteDto {
  @IsUUID('4') requestId!: string;
  @IsIn(['CREATE', 'UPDATE', 'DELETE']) action!: 'CREATE' | 'UPDATE' | 'DELETE';
  @IsOptional() @IsUUID('4') transactionId?: string;
  @IsOptional() @ValidateNested() @Type(() => MovementDto) movement?: MovementDto;
}

@ApiTags('mobile authentication') @UseGuards(NativeTransport)
@Controller('auth/mobile')
export class MobileAuthController {
  constructor(private readonly auth: AuthService, private readonly sessions: Sessions) {}

  @Post('login') @HttpCode(200)
  login(@Body() input: LoginDto, @Req() req: SignedIn) {
    return this.auth.login(input, req.get('user-agent') ?? 'TichSan mobile', 'MOBILE');
  }

  @Post('refresh') @HttpCode(200)
  refresh(@Body() input: RefreshDto) { return this.sessions.refreshMobile(input.token, input.requestId); }

  @Post('logout') @HttpCode(204)
  logout(@Body() input: TokenDto) { return this.sessions.logoutMobile(input.token); }
}

@ApiTags('mobile notifications') @ApiBearerAuth() @UseGuards(Sessions, NativeSession)
@Controller('mobile/push')
export class MobilePushController {
  constructor(private readonly push: MobilePush) {}

  @Get()
  status(@Req() req: SignedIn) { return this.push.status(req.auth.sessionId); }

  @Put() @HttpCode(204)
  register(@Req() req: SignedIn, @Body() input: PushDto) { return this.push.register(req.auth.sessionId, input.token); }

  @Delete() @HttpCode(204)
  remove(@Req() req: SignedIn) { return this.push.remove(req.auth.sessionId); }
}

@ApiTags('mobile synchronization') @ApiBearerAuth() @UseGuards(Sessions, NativeSession)
@Controller('workspaces/:workspaceId/sync')
export class MobileSyncController {
  constructor(
    private readonly scope: FinanceScope, private readonly resources: FinanceResources, private readonly ledger: Ledger,
    private readonly dashboard: Dashboard, private readonly trackers: Trackers, private readonly push: MobilePush, private readonly personal: MobilePersonal,
  ) {}

  @Get()
  async pull(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspaceId: string) {
    return jsonMoney(await this.scope.read(req.auth.userId, workspaceId, async tx => ({
      workspaceId, syncedAt: new Date(), day: dateKey(currentDay()),
      personal: await this.personal.snapshot(tx, workspaceId),
      wallets: await this.resources.wallets(tx, workspaceId),
      assets: await this.resources.assets(tx, workspaceId),
      debts: await this.resources.debts(tx, workspaceId),
      history: await this.ledger.history(tx, workspaceId, { limit: 100 }),
      dashboard: await this.dashboard.get(tx, workspaceId, { period: 'month' }),
      plans: await this.trackers.plans(tx, workspaceId),
      goals: await this.trackers.goals(tx, workspaceId),
    })));
  }

  @Post('transactions') @HttpCode(200)
  async pushTransaction(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Body() input: SyncWriteDto) {
    const { requestId, action, transactionId, movement } = input;
    if ((action === 'CREATE' && transactionId) || (action !== 'CREATE' && !transactionId) ||
      (action === 'DELETE' ? !!movement : !movement) || (movement && movement.requestId !== requestId)) {
      financeError(400, 'SYNC_INPUT', 'Invalid synchronization operation');
    }
    const hashInput = [action, transactionId, movement?.kind, movement?.walletId, movement?.destinationWalletId,
      movement?.amountMinor, movement?.occurredOn, movement?.category, movement?.note];
    const hash = digest(JSON.stringify(movement?.categoryId ? [...hashInput, movement.categoryId] : hashInput));
    return jsonMoney(await this.scope.write(req.auth.userId, workspaceId, async tx => {
      const where = { workspaceId_requestId: { workspaceId, requestId } };
      const prior = await tx.mobileMutation.findUnique({ where });
      if (prior) {
        if (prior.requestHash !== hash) financeError(409, 'REQUEST_ALREADY_USED', 'Operation key has a different payload');
        return { status: 'APPLIED', transactionId: prior.transactionId };
      }
      if (transactionId) {
        const target = await tx.ledgerTransaction.findFirst({ where: { workspaceId, id: transactionId }, select: { id: true, voidedAt: true } });
        if (!target) return { status: 'CONFLICT', current: null };
        if (target.voidedAt) {
          const [latest] = await tx.$queryRaw<{ id: string }[]>`
            WITH RECURSIVE chain AS (
              SELECT id, 0 AS depth FROM transactions WHERE workspace_id = ${workspaceId}::uuid AND id = ${transactionId}::uuid
              UNION ALL
              SELECT t.id, c.depth + 1 FROM transactions t JOIN chain c ON t.replaces_id = c.id
              WHERE t.workspace_id = ${workspaceId}::uuid AND c.depth < 1000
            )
            SELECT t.id FROM chain JOIN transactions t USING (id)
            WHERE t.voided_at IS NULL ORDER BY depth DESC LIMIT 1`;
          const current = latest ? await tx.ledgerTransaction.findFirst({ where: { workspaceId, id: latest.id }, include: receipt }) : null;
          return { status: 'CONFLICT', current };
        }
      }
      let saved: string;
      if (action === 'DELETE') {
        saved = transactionId!;
        await this.ledger.void(tx, workspaceId, saved);
      } else saved = (await this.ledger.movement(tx, workspaceId, movement!, transactionId)).id;
      await tx.mobileMutation.create({ data: { workspaceId, requestId, requestHash: hash, transactionId: saved } });
      await this.push.enqueue(tx, req.auth.userId, req.auth.sessionId, saved + ':' + action);
      return { status: 'APPLIED', transactionId: saved };
    }));
  }
}
