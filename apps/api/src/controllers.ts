import {
  Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Req, Res,
  ServiceUnavailableException, UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { AccountService } from './account.service';
import { AuthService } from './auth.service';
import { Database } from './database';
import { ChangePasswordDto, ConfirmDto, EmailDto, LoginDto, PasswordDto, ProfileDto, RegisterDto, ResetDto, TokenDto, TotpDto } from './dto';
import { Sessions, type SignedIn } from './session';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService, private readonly sessions: Sessions) {}

  @Post('register') @HttpCode(202)
  async register(@Body() input: RegisterDto) { await this.auth.register(input); }

  @Post('resend-verification') @HttpCode(202)
  async resend(@Body() input: EmailDto) { await this.auth.requestEmail(input.email, 'VERIFY'); }

  @Post('forgot-password') @HttpCode(202)
  async forgot(@Body() input: EmailDto) { await this.auth.requestEmail(input.email, 'RESET'); }

  @Post('verify-email') @HttpCode(204)
  async verify(@Body() input: TokenDto) { await this.auth.verifyEmail(input.token); }

  @Post('reset-password') @HttpCode(204)
  async reset(@Body() input: ResetDto) { await this.auth.reset(input); }

  @Post('login') @HttpCode(204)
  async login(@Body() input: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.sessions.write(res, await this.auth.login(input, req.get('user-agent') ?? 'Unknown device'));
  }

  @Post('refresh') @HttpCode(204)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.sessions.write(res, await this.sessions.refresh(req));
  }

  @Post('logout') @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.sessions.logout(req);
    this.sessions.clear(res);
  }
}

@ApiTags('account') @ApiCookieAuth() @UseGuards(Sessions)
@Controller('account')
export class AccountController {
  constructor(private readonly account: AccountService, private readonly sessions: Sessions) {}

  @Get()
  get(@Req() req: SignedIn) { return this.account.get(req.auth.userId); }

  @Patch()
  update(@Req() req: SignedIn, @Body() input: ProfileDto) { return this.account.update(req.auth.userId, input); }

  @Get('sessions')
  devices(@Req() req: SignedIn) { return this.account.listSessions(req.auth.userId, req.auth.sessionId); }

  @Delete('sessions/:id') @HttpCode(204)
  async revoke(@Req() req: SignedIn, @Param('id', new ParseUUIDPipe()) id: string, @Res({ passthrough: true }) response: Response) {
    await this.account.revoke(req.auth.userId, id);
    if (req.auth.sessionId === id) this.sessions.clear(response);
  }

  @Post('password') @HttpCode(204)
  async password(@Req() req: SignedIn, @Body() input: ChangePasswordDto, @Res({ passthrough: true }) response: Response) {
    await this.account.changePassword(req.auth.userId, req.auth.sessionId, input);
    this.sessions.clear(response);
  }

  @Post('2fa/setup') @HttpCode(200)
  setup(@Req() req: SignedIn, @Body() input: PasswordDto) { return this.account.setup(req.auth.userId, req.auth.sessionId, input); }

  @Post('2fa/enable') @HttpCode(200)
  enable(@Req() req: SignedIn, @Body() input: TotpDto) { return this.account.enable(req.auth.userId, req.auth.sessionId, input.code); }

  @Post('2fa/disable') @HttpCode(204)
  async disable(@Req() req: SignedIn, @Body() input: ConfirmDto) { await this.account.disable(req.auth.userId, req.auth.sessionId, input); }

  @Get('export')
  @ApiOperation({ summary: 'Download personal data as JSON' })
  @ApiCookieAuth()
  async export(@Req() req: SignedIn, @Res() response: Response) {
    const data = await this.account.export(req.auth.userId);
    response.attachment('tichsan-personal-data.json').json(data);
  }

  @Post('delete') @HttpCode(204)
  async delete(@Req() req: SignedIn, @Body() input: ConfirmDto, @Res({ passthrough: true }) response: Response) {
    await this.account.delete(req.auth.userId, req.auth.sessionId, input);
    this.sessions.clear(response);
  }
}

@ApiTags('workspaces') @ApiCookieAuth() @UseGuards(Sessions)
@Controller('workspaces')
export class WorkspacesController {
  constructor(private readonly db: Database) {}

  @Get()
  async list(@Req() req: SignedIn) {
    const records = await this.db.workspaceMember.findMany({
      where: { userId: req.auth.userId }, orderBy: { workspaceId: 'asc' },
      select: { role: true, workspace: { select: { id: true, name: true, kind: true } } },
    });
    return records.map(({ workspace, role }) => ({ ...workspace, role }));
  }

  @Get(':id')
  async get(@Req() req: SignedIn, @Param('id', new ParseUUIDPipe()) id: string) {
    const record = await this.db.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: id, userId: req.auth.userId } },
      select: { role: true, workspace: { select: { id: true, name: true, kind: true } } },
    });
    if (!record) throw new NotFoundException();
    return { ...record.workspace, role: record.role };
  }
}

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(private readonly db: Database) {}

  @Get('live')
  live() { return { status: 'ok' }; }

  @Get('ready')
  async ready() {
    try { await this.db.$queryRaw`SELECT 1`; }
    catch { throw new ServiceUnavailableException('Database is unavailable'); }
    return { status: 'ok' };
  }
}
