import { BadGatewayException, Inject, Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { Config } from '../config';

type RecordData = Record<string, unknown>;
export type PayOsFetch = typeof fetch;
export const PAYOS_FETCH = Symbol('PAYOS_FETCH');
export const PAYMENT_GATEWAY = Symbol('PAYMENT_GATEWAY');

export interface ProviderSnapshot {
  orderCode: number;
  linkId: string;
  amountMinor: bigint;
  paidMinor: bigint;
  remainingMinor: bigint;
  state: 'PENDING' | 'PAID' | 'CANCELLED' | 'EXPIRED' | 'FAILED';
  paidAt: Date | null;
}

export interface PaymentGateway {
  readonly available: boolean;
  create(input: { id: string; orderCode: number; amountMinor: bigint; expiresAt: Date }): Promise<{ checkoutUrl: string; snapshot?: ProviderSnapshot; linkId: string }>;
  lookup(orderCode: number): Promise<ProviderSnapshot>;
  cancel(orderCode: number): Promise<ProviderSnapshot>;
  verifyWebhook(payload: unknown): { orderCode: number; linkId: string; reference: string; settled: boolean };
}

function object(value: unknown): RecordData | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as RecordData : null;
}

function sorted(value: unknown) {
  const record = object(value);
  return record ? Object.fromEntries(Object.keys(record).sort().map(key => [key, record[key]])) : value;
}

export function payosSignature(data: RecordData, key: string) {
  const canonical = Object.keys(data).sort().filter(field => data[field] !== undefined).map(field => {
    const value = data[field];
    if (value === null || value === 'null' || value === 'undefined') return field + '=';
    return field + '=' + (Array.isArray(value) ? JSON.stringify(value.map(sorted)) : String(value));
  }).join('&');
  return createHmac('sha256', key).update(canonical).digest('hex');
}

export function validPayosSignature(data: RecordData, value: unknown, key: string) {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/i.test(value)) return false;
  return timingSafeEqual(Buffer.from(payosSignature(data, key), 'hex'), Buffer.from(value, 'hex'));
}

export function providerTime(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const match = value.match(/^(20\d{2}-\d{2}-\d{2})[ T](\d{2}):(\d{2}):(\d{2})(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})?$/);
  if (!match) return null;
  const calendar = new Date(match[1] + 'T00:00:00Z');
  if (Number.isNaN(calendar.getTime()) || calendar.toISOString().slice(0, 10) !== match[1]) return null;
  if (Number(match[2]) >= 24 || Number(match[3]) >= 60 || Number(match[4]) >= 60) return null;
  const parsed = new Date(match[1] + 'T' + match[2] + ':' + match[3] + ':' + match[4] + (match[5] ?? '') + (match[6] ?? '+07:00'));
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function numberField(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function linkField(value: unknown): string | null {
  return typeof value === 'string' && /^[a-zA-Z0-9-]{16,80}$/.test(value) ? value : null;
}

export function hostedCheckout(url: string, linkId: string) {
  let parsed: URL;
  try { parsed = new URL(url); } catch { throw new BadGatewayException('Invalid payment checkout link'); }
  if (parsed.origin !== 'https://pay.payos.vn' || parsed.username || parsed.password ||
    parsed.pathname !== '/web/' + linkId || parsed.search || parsed.hash) {
    throw new BadGatewayException('Invalid payment checkout link');
  }
  return parsed.href;
}

@Injectable()
export class PayOs implements PaymentGateway {
  private readonly clientId = process.env.PAYOS_CLIENT_ID?.trim();
  private readonly apiKey = process.env.PAYOS_API_KEY?.trim();
  private readonly checksum = process.env.PAYOS_CHECKSUM_KEY?.trim();
  private readonly endpoint: string;
  readonly available: boolean;

  constructor(private readonly config: Config, @Inject(PAYOS_FETCH) private readonly request: PayOsFetch) {
    const count = [this.clientId, this.apiKey, this.checksum].filter(Boolean).length;
    if (count && count !== 3) throw new Error('Configure all three PayOS credentials together');
    this.available = count === 3;
    const test = process.env.NODE_ENV === 'test' ? process.env.PAYOS_TEST_ENDPOINT : undefined;
    if (test && !/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(test)) throw new Error('Payment test endpoint must use loopback');
    this.endpoint = test || 'https://api-merchant.payos.vn';
  }

  private key() {
    if (!this.available || !this.checksum) {
      throw new ServiceUnavailableException({ code: 'CHECKOUT_UNAVAILABLE', message: 'Payment channel is not configured' });
    }
    return this.checksum;
  }

  private async fetch(path: string, method: 'GET' | 'POST', body?: RecordData) {
    const checksum = this.key();
    let response: Response;
    let envelope: RecordData | null;
    try {
      response = await this.request(this.endpoint + path, {
        method,
        headers: { 'x-client-id': this.clientId!, 'x-api-key': this.apiKey!, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      });
      envelope = object(await response.json());
    } catch {
      throw new BadGatewayException({ code: 'PROVIDER_UNAVAILABLE', message: 'Payment provider did not respond' });
    }
    const data = object(envelope?.data);
    if (!response.ok || envelope?.code !== '00' || !data || !validPayosSignature(data, envelope.signature, checksum)) {
      throw new BadGatewayException({ code: 'PROVIDER_UNVERIFIED', message: 'Provider response was not verified' });
    }
    return data;
  }

  async create(input: { id: string; orderCode: number; amountMinor: bigint; expiresAt: Date }) {
    const key = this.key();
    const returning = new URL('/billing', this.config.origin);
    returning.searchParams.set('order', input.id);
    const cancel = new URL(returning);
    cancel.searchParams.set('returned', 'cancel');
    const fields = {
      amount: Number(input.amountMinor), orderCode: input.orderCode, description: 'TichSan ' + input.orderCode,
      cancelUrl: cancel.href, returnUrl: returning.href,
    };
    let data: RecordData;
    try {
      data = await this.fetch('/v2/payment-requests', 'POST', {
        ...fields, expiredAt: Math.floor(input.expiresAt.getTime() / 1000), signature: payosSignature(fields, key),
      });
    } catch (failure) {
      // A successful upstream creation may have lost its response. Reuse its order code.
      const existing = await this.lookup(input.orderCode).catch(() => null);
      if (!existing || existing.orderCode !== input.orderCode || existing.amountMinor !== input.amountMinor) throw failure;
      return { checkoutUrl: hostedCheckout('https://pay.payos.vn/web/' + existing.linkId, existing.linkId), linkId: existing.linkId, snapshot: existing };
    }
    const linkId = linkField(data.paymentLinkId);
    if (!linkId || data.orderCode !== input.orderCode || data.amount !== fields.amount || data.currency !== 'VND' || typeof data.checkoutUrl !== 'string') {
      throw new BadGatewayException('Payment provider returned an inconsistent order');
    }
    return { checkoutUrl: hostedCheckout(data.checkoutUrl, linkId), linkId };
  }

  private snapshot(data: RecordData): ProviderSnapshot {
    const orderCode = numberField(data.orderCode);
    const linkId = linkField(data.id);
    const nominal = numberField(data.amount), paid = numberField(data.amountPaid), remaining = numberField(data.amountRemaining);
    if (!orderCode || orderCode > 2147483647 || !linkId || !nominal || paid === null || remaining === null || typeof data.status !== 'string') {
      throw new BadGatewayException('Invalid provider payment snapshot');
    }
    if (data.currency !== undefined && data.currency !== 'VND') throw new BadGatewayException('Provider currency mismatch');
    let state: ProviderSnapshot['state'];
    switch (data.status) {
      case 'PAID': state = 'PAID'; break;
      case 'CANCELED':
      case 'CANCELLED': state = 'CANCELLED'; break;
      case 'EXPIRED': state = 'EXPIRED'; break;
      case 'FAILED': state = 'FAILED'; break;
      case 'PENDING':
      case 'PROCESSING':
      case 'UNDERPAID': state = 'PENDING'; break;
      default: throw new BadGatewayException('Unrecognized provider payment state');
    }
    let paidAt: Date | null = null;
    if (state === 'PAID') {
      const transactions = data.transactions;
      if (!Array.isArray(transactions) || transactions.length === 0) throw new BadGatewayException('Provider payment date unavailable');
      for (const item of transactions) {
        const record = object(item);
        const date = providerTime(record?.transactionDateTime);
        if (!date) throw new BadGatewayException('Provider payment date unavailable');
        if (!paidAt || date > paidAt) paidAt = date;
      }
    }
    return { orderCode, linkId, amountMinor: BigInt(nominal), paidMinor: BigInt(paid), remainingMinor: BigInt(remaining), state, paidAt };
  }

  async lookup(orderCode: number) {
    return this.snapshot(await this.fetch('/v2/payment-requests/' + orderCode, 'GET'));
  }

  async cancel(orderCode: number) {
    const data = await this.fetch('/v2/payment-requests/' + orderCode + '/cancel', 'POST', { cancellationReason: 'Customer requested cancellation' });
    // Resolve from the authoritative lookup even when a bank transfer raced the cancellation.
    if (data.orderCode !== orderCode) throw new BadGatewayException('Payment order mismatch');
    return this.lookup(orderCode);
  }

  verifyWebhook(payload: unknown) {
    const key = this.key();
    const envelope = object(payload);
    const data = object(envelope?.data);
    if (!data || !validPayosSignature(data, envelope?.signature, key)) throw new UnauthorizedException('Invalid payment webhook signature');
    const orderCode = numberField(data.orderCode);
    const linkId = linkField(data.paymentLinkId);
    const reference = data.reference;
    if (!orderCode || orderCode > 2147483647 || !linkId || typeof reference !== 'string' || !reference || reference.length > 100 ||
      !numberField(data.amount) || data.currency !== 'VND' || typeof data.code !== 'string') {
      throw new UnauthorizedException('Invalid signed payment webhook data');
    }
    return { orderCode, linkId, reference, settled: data.code === '00' };
  }
}
