import { Body, Controller, Get, HttpCode, Param, ParseEnumPipe, ParseUUIDPipe, Patch, Post, Query, Req, StreamableFile, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { BillingPlanCode } from '@prisma/client';
import { FinanceScope } from '../finance/scope';
import { Sessions, type SignedIn } from '../session';
import { Billing, paymentView } from './billing';
import { BillingAdmin, BillingAdminGuard, BillingPermission } from './admin';
import { TransactionReport } from './csv';
import { AdminOrdersQuery, AdminPeopleQuery, GrantSubscriptionDto, RevokeSubscriptionDto, CheckoutDto, CsvQuery, PageOrdersQuery, PlanEditDto, RefundDto, RevenueQuery } from './dto';

export const PAYOS_WEBHOOK_PATH = '/api/v1/billing/webhooks/payos';

@ApiTags('billing')
@Controller('billing')
export class BillingController {
  constructor(private readonly billing: Billing) {}

  @Get('plans')
  plans() { return this.billing.plans(); }

  @Get('entitlements') @ApiCookieAuth() @UseGuards(Sessions)
  overview(@Req() req: SignedIn) { return this.billing.overview(req.auth.userId); }

  @Get('payments') @ApiCookieAuth() @UseGuards(Sessions)
  orders(@Req() req: SignedIn, @Query() query: PageOrdersQuery) { return this.billing.orders(req.auth.userId, query.before); }

  @Get('payments/:id') @ApiCookieAuth() @UseGuards(Sessions)
  order(@Req() req: SignedIn, @Param('id', ParseUUIDPipe) id: string): Promise<ReturnType<typeof paymentView>> {
    return this.billing.getOrder(req.auth.userId, id);
  }

  @Post('checkout') @HttpCode(200) @ApiCookieAuth() @UseGuards(Sessions)
  checkout(@Req() req: SignedIn, @Body() input: CheckoutDto) {
    return this.billing.checkout(req.auth.userId, input.planCode, input.requestKey);
  }

  @Post('payments/:id/restore') @HttpCode(200) @ApiCookieAuth() @UseGuards(Sessions)
  restore(@Req() req: SignedIn, @Param('id', ParseUUIDPipe) id: string) { return this.billing.restore(req.auth.userId, id); }

  @Post('payments/:id/cancel') @HttpCode(200) @ApiCookieAuth() @UseGuards(Sessions)
  cancel(@Req() req: SignedIn, @Param('id', ParseUUIDPipe) id: string) { return this.billing.cancel(req.auth.userId, id); }

  @Post('webhooks/payos') @HttpCode(200)
  async webhook(@Body() payload: unknown) {
    await this.billing.webhook(payload);
    return { received: true };
  }
}

@ApiTags('billing administration') @ApiCookieAuth() @UseGuards(Sessions, BillingAdminGuard)
@Controller('admin/billing')
export class BillingAdminController {
  constructor(private readonly admin: BillingAdmin, private readonly billing: Billing) {}

  @Get('stats') @BillingPermission('BILLING_READ')
  stats(@Query() query: RevenueQuery) { return this.admin.stats(query.month, query.dataSet); }

  @Get('plans') @BillingPermission('BILLING_READ')
  plans() { return this.admin.plans(); }

  @Patch('plans/:code') @BillingPermission('BILLING_WRITE')
  update(@Req() req: SignedIn, @Param('code', new ParseEnumPipe(BillingPlanCode)) code: BillingPlanCode, @Body() input: PlanEditDto) {
    return this.admin.updatePlan(req.auth.userId, code, input);
  }

  @Get('payments') @BillingPermission('BILLING_READ')
  orders(@Query() query: AdminOrdersQuery) { return this.admin.orders(query); }

  @Get('users') @BillingPermission('BILLING_READ')
  users(@Query() query: AdminPeopleQuery) { return this.admin.people(query); }

  @Get('subscriptions') @BillingPermission('BILLING_READ')
  subscriptions(@Query() query: AdminPeopleQuery) { return this.admin.subscriptions(query); }

  @Post('subscriptions') @HttpCode(200) @BillingPermission('BILLING_WRITE')
  grant(@Req() req: SignedIn, @Body() input: GrantSubscriptionDto) { return this.admin.grant(req.auth.userId, input); }

  @Post('subscriptions/:id/revoke') @HttpCode(200) @BillingPermission('BILLING_WRITE')
  revoke(@Req() req: SignedIn, @Param('id', ParseUUIDPipe) id: string, @Body() input: RevokeSubscriptionDto) {
    return this.admin.revoke(req.auth.userId, id, input.reason);
  }

  @Get('activity') @BillingPermission('BILLING_READ')
  history() { return this.admin.activity(); }

  @Post('payments/:id/record-refund') @HttpCode(200) @BillingPermission('BILLING_REFUND')
  refund(@Req() req: SignedIn, @Param('id', ParseUUIDPipe) id: string, @Body() input: RefundDto) {
    return this.billing.recordRefund(req.auth.userId, id, input.reference);
  }
}

@ApiTags('premium reports') @ApiCookieAuth() @UseGuards(Sessions)
@Controller('workspaces/:workspaceId/reports')
export class ReportController {
  constructor(private readonly scope: FinanceScope, private readonly reports: TransactionReport) {}

  @Get('transactions.csv')
  async export(@Req() req: SignedIn, @Param('workspaceId', ParseUUIDPipe) workspace: string, @Query() query: CsvQuery) {
    const csv = await this.scope.read(req.auth.userId, workspace, tx => this.reports.export(tx, req.auth.userId, workspace, query));
    return new StreamableFile(Buffer.from(csv, 'utf8'), { type: 'text/csv; charset=utf-8', disposition: 'attachment; filename="tichsan-transactions.csv"' });
  }
}
