import { MobilePersonal, MobilePersonalController } from './mobile/personal';
import { ReceiptController } from './personal/receipts';
import { PersonalController } from './personal/controller';
import { PersonalFinance } from './personal/service';
import { PersonalScheduler } from './personal/scheduler';
import { CronController } from './cron';
import { AdvancedController } from './advanced/controller';
import { Families } from './advanced/family';
import { Assistant, OpenAiProvider, AI_PROVIDER } from './advanced/assistant';
import 'reflect-metadata';
import { Operations, OperationsController, SafeExceptions } from './operations';
import { ForbiddenException, Module, ValidationPipe } from '@nestjs/common';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { AccountService } from './account.service';
import { AuthService } from './auth.service';
import { GoogleAuth, GoogleController } from './google-auth';
import { GoogleProvider } from './google-provider';
import { BillingAdmin, BillingAdminGuard } from './billing/admin';
import { Billing } from './billing/billing';
import { BillingAdminController, BillingController, PAYOS_WEBHOOK_PATH, ReportController } from './billing/controller';
import { TransactionReport } from './billing/csv';
import { Entitlements } from './billing/entitlements';
import { PAYMENT_GATEWAY, PAYOS_FETCH, PayOs } from './billing/payos';
import { Config } from './config';
import { HealthController, AuthController, AccountController, WorkspacesController } from './controllers';
import { Database } from './database';
import { FinanceController } from './finance/controller';
import { Dashboard } from './finance/dashboard';
import { Ledger } from './finance/ledger';
import { FinanceResources } from './finance/resources';
import { FinanceScope } from './finance/scope';
import { ACCOUNT_MAIL, SmtpAccountMail } from './mail';
import { CalculationController, PlanningController } from './planning/controller';
import { Portfolios } from './planning/portfolios';
import { Trackers } from './planning/trackers';
import { Sessions } from './session';
import { RateLimit } from './throttle';
import { isNativeWrite, MobileAuthController, MobilePushController, MobileSyncController, NativeSession, NativeTransport } from './mobile/controller';
import { MobilePush } from './mobile/push';

@Module({
  controllers: [
    CronController, AuthController, GoogleController, AccountController, WorkspacesController, HealthController, FinanceController, PlanningController, CalculationController,
    BillingController, BillingAdminController, ReportController,
    MobileAuthController, MobilePushController, MobileSyncController, MobilePersonalController, AdvancedController, OperationsController, PersonalController, ReceiptController,
  ],
  providers: [
    Config, Database, Sessions, AuthService, GoogleAuth, GoogleProvider, AccountService, RateLimit, Operations, PersonalFinance, PersonalScheduler,
    FinanceScope, FinanceResources, Ledger, Dashboard, Portfolios, Trackers,
    Entitlements, Billing, BillingAdmin, BillingAdminGuard, TransactionReport,
    MobilePush, MobilePersonal, NativeSession, NativeTransport, Families, Assistant, { provide: AI_PROVIDER, useClass: OpenAiProvider },
    { provide: PAYOS_FETCH, useValue: globalThis.fetch },
    { provide: PAYMENT_GATEWAY, useClass: PayOs },
    { provide: ACCOUNT_MAIL, useClass: SmtpAccountMail },
    { provide: APP_GUARD, useExisting: RateLimit },
  ],
})
export class AppModule {}

export async function createApp() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ['error', 'warn', 'log'] });
  const config = app.get(Config);
  app.set('trust proxy', config.trustProxy);
  app.setGlobalPrefix('api/v1');
  app.use(app.get(Operations).observe);
  app.useGlobalFilters(new SafeExceptions());
  app.useBodyParser('json', { limit: '24kb' });
  app.use(helmet({ referrerPolicy: { policy: 'no-referrer' }, strictTransportSecurity: config.secure }));
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    const signedWebhook = req.method === 'POST' && req.path === PAYOS_WEBHOOK_PATH;
    const native = isNativeWrite(req.path, req.method) && req.headers.origin === undefined && req.headers.cookie === undefined;
    if (!signedWebhook && !native && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers.origin !== config.origin.origin) {
      const error = new ForbiddenException('Invalid request origin');
      res.status(error.getStatus()).json(error.getResponse());
      return;
    }
    next();
  });
  app.useGlobalPipes(new ValidationPipe({
    whitelist: true, forbidNonWhitelisted: true, transform: true,
    validationError: { target: false, value: false },
  }));
  if (config.docsEnabled && process.env.NODE_ENV !== 'production') {
    app.use('/api/docs', (_request: Request, response: Response, next: NextFunction) => {
      response.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline';");
      next();
    });
    const builder = new DocumentBuilder()
      .setTitle('TichSan REST API').setVersion('1.0')
      .setDescription('Web requests that modify state require the configured Origin.')
      .addBearerAuth()
      .addCookieAuth(config.secure ? '__Host-tichsan_access' : 'tichsan_access');
    SwaggerModule.setup('api/docs', app, () => SwaggerModule.createDocument(app, builder.build()), { jsonDocumentUrl: '/api/openapi.json' });
  }
  return app;
}

// Vercel invokes a request handler instead of starting the local HTTP listener.
// Share initialization across concurrent requests in the same function instance.
export function createVercelHandler(factory = createApp) {
  let instance: Promise<(req: Request, res: Response) => void> | undefined;

  return async (req: Request, res: Response) => {
    instance ??= factory().then(async app => {
      try {
        await app.init();
        return app.getHttpAdapter().getInstance();
      } catch (error) {
        await app.close().catch(() => undefined);
        throw error;
      }
    }).catch(error => {
      instance = undefined;
      throw error;
    });

    const handler = await instance;
    handler(req, res);
  };
}

export default createVercelHandler();
