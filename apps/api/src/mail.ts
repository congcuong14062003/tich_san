import { Injectable, Logger } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import { Config } from './config';

export interface AccountMail {
  send(email: string, purpose: 'VERIFY' | 'RESET', token: string): Promise<void>;
}

export const ACCOUNT_MAIL = Symbol('ACCOUNT_MAIL');

@Injectable()
export class SmtpAccountMail implements AccountMail {
  private readonly logger = new Logger(SmtpAccountMail.name);
  private readonly transport?: Transporter;

  constructor(private readonly config: Config) {
    if (config.smtpUrl) {
      this.transport = createTransport({
        url: config.smtpUrl, requireTLS: config.secure, disableFileAccess: true, disableUrlAccess: true,
        connectionTimeout: 4000, greetingTimeout: 4000, socketTimeout: 8000,
      });
    }
  }

  async send(email: string, purpose: 'VERIFY' | 'RESET', token: string) {
    const verify = purpose === 'VERIFY';
    const link = new URL(verify ? '/auth/verify' : '/auth/reset', this.config.origin);
    link.hash = new URLSearchParams({ token }).toString();
    try {
      if (!this.transport) throw new Error('SMTP unavailable');
      await this.transport.sendMail({
        from: this.config.mailFrom, to: email,
        subject: verify ? 'Xác minh email TichSan' : 'Đặt lại mật khẩu TichSan',
        text: (verify ? 'Xác minh email của bạn' : 'Đặt lại mật khẩu của bạn') + '\n\n' + link.href,
      });
    } catch {
      this.logger.warn('Account email delivery failed');
    }
  }
}
