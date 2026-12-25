import { Injectable, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { Database } from '../database';

@Injectable()
export class MobilePush implements OnModuleInit, OnModuleDestroy {
  readonly enabled = process.env.EXPO_PUSH_ENABLED === 'true';
  private timer?: ReturnType<typeof setInterval>;
  private running?: Promise<void>;

  constructor(private readonly db: Database) {}

  onModuleInit() {
    if (this.enabled && process.env.VERCEL !== '1') {
      this.timer = setInterval(() => {
        if (!this.running) this.running = this.dispatch().then(() => {}).catch(() => {}).finally(() => { this.running = undefined; });
      }, 5000);
      this.timer.unref();
    }
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.running;
  }

  async register(sessionId: string, token: string) {
    if (!this.enabled) throw new ServiceUnavailableException('Push delivery is not enabled');
    await this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM sessions WHERE id = ${sessionId}::uuid FOR UPDATE`;
      const same = await tx.mobilePushDevice.findFirst({ where: { sessionId, token } });
      if (same) return;
      await tx.mobilePushDevice.deleteMany({ where: { OR: [{ sessionId }, { token }] } });
      await tx.mobilePushDevice.create({ data: { sessionId, token } });
    });
  }

  async remove(sessionId: string) {
    await this.db.mobilePushDevice.deleteMany({ where: { sessionId } });
  }

  async status(sessionId: string) {
    return { available: this.enabled, registered: !!(await this.db.mobilePushDevice.findUnique({ where: { sessionId } })) };
  }

  async enqueue(tx: Prisma.TransactionClient, userId: string, originSession: string, eventKey: string) {
    if (!this.enabled) return;
    const devices = await tx.mobilePushDevice.findMany({
      where: { sessionId: { not: originSession }, session: { userId, revokedAt: null, expiresAt: { gt: new Date() } } }, select: { id: true },
    });
    if (devices.length) await tx.pushDelivery.createMany({ data: devices.map(device => ({ deviceId: device.id, eventKey })), skipDuplicates: true });
  }

  private async call(path: string, data: unknown) {
    const secret = process.env.EXPO_PUSH_ACCESS_TOKEN;
    const response = await fetch('https://exp.host/--/api/v2/push/' + path, {
      method: 'POST', signal: AbortSignal.timeout(8000), redirect: 'error',
      headers: { 'Content-Type': 'application/json', ...(secret ? { Authorization: 'Bearer ' + secret } : {}) },
      body: JSON.stringify(data),
    });
    if (!response.ok) throw new Error('Push service unavailable');
    return response.json();
  }

  async dispatch() {
    if (!this.enabled) return 0;
    const now = new Date();
    const claimed = await this.db.$queryRaw<{ id: string }[]>`
      UPDATE push_deliveries SET available_at = NOW() + INTERVAL '2 minutes', attempts = attempts + 1
      WHERE id IN (
        SELECT id FROM push_deliveries WHERE finished_at IS NULL AND available_at <= NOW()
        ORDER BY available_at LIMIT 20 FOR UPDATE SKIP LOCKED
      ) RETURNING id`;
    const results = await Promise.allSettled(claimed.map(({ id }) => this.send(id)));
    await this.db.pushDelivery.deleteMany({ where: { finishedAt: { lt: new Date(now.getTime() - 7 * 86400_000) } } });
    // Keep failed jobs in the durable queue and report infrastructure failures to cron.
    if (results.some(result => result.status === 'rejected')) throw new Error('Push queue processing failed');
    return claimed.length;
  }

  private async send(id: string) {
    const job = await this.db.pushDelivery.findUnique({ where: { id }, include: { device: { include: { session: true } } } });
    if (!job) return;
    const update = (data: Prisma.PushDeliveryUpdateManyMutationInput) =>
      this.db.pushDelivery.updateMany({ where: { id, attempts: job.attempts }, data });
    const finish = () => update({ finishedAt: new Date() });
    if (job.device.session.revokedAt || job.device.session.expiresAt <= new Date() || job.attempts > 7) {
      await finish();
      return;
    }
    try {
      const result = job.ticketId
        ? (await this.call('getReceipts', { ids: [job.ticketId] })).data?.[job.ticketId]
        : (await this.call('send', { to: job.device.token, title: 'TichSan', body: 'Có thay đổi cần đồng bộ.', data: { kind: 'sync' }, channelId: 'sync', ttl: 3600 })).data;
      if (result?.details?.error === 'DeviceNotRegistered') {
        await this.db.mobilePushDevice.deleteMany({ where: { id: job.deviceId } });
        return;
      }
      if (result?.status === 'ok' && job.ticketId) { await finish(); return; }
      if (result?.status === 'ok' && typeof result.id === 'string') {
        await update({ ticketId: result.id, attempts: 0, availableAt: new Date(Date.now() + 15 * 60_000) });
        return;
      }
      if (result?.status === 'error' && result.details?.error !== 'MessageRateExceeded') { await finish(); return; }
    } catch { /* Retried from the durable queue. */ }
    await update({ availableAt: new Date(Date.now() + Math.min(60, 2 ** job.attempts) * 60_000) });
  }
}
