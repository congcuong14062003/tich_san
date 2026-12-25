import { Controller, Get, Req, UnauthorizedException } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { PersonalScheduler } from './personal/scheduler';
import { MobilePush } from './mobile/push';

export function validCronAuthorization(header: string | undefined, secret: string | undefined) {
  if (!secret || secret.length < 32 || !header) return false;
  const expected = Buffer.from('Bearer ' + secret);
  const provided = Buffer.from(header);
  return expected.length === provided.length && timingSafeEqual(expected, provided);
}

@Controller('cron')
export class CronController {
  constructor(private readonly scheduler: PersonalScheduler, private readonly push: MobilePush) {}

  private authorize(request: Request) {
    if (!validCronAuthorization(request.get('authorization'), process.env.CRON_SECRET)) {
      throw new UnauthorizedException();
    }
  }

  @Get('personal-finance')
  async personalFinance(@Req() request: Request) {
    this.authorize(request);
    return { ok: true, processed: await this.scheduler.tick(200, true) };
  }

  @Get('push-deliveries')
  async pushDeliveries(@Req() request: Request) {
    this.authorize(request);
    return { ok: true, processed: await this.push.dispatch() };
  }
}
