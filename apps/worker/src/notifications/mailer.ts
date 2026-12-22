import { Injectable } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import { WorkerConfig } from '../config/worker-config.service';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** SMTP (nodemailer). SMTP_HOST bo'sh — email kanali o'chiq (`isConfigured() === false`, yetkazish `skipped`). */
@Injectable()
export class Mailer {
  private transport?: Transporter;

  constructor(private readonly config: WorkerConfig) {}

  isConfigured(): boolean {
    return Boolean(this.config.get('SMTP_HOST'));
  }

  /** Testlar uchun transportni almashtirish. */
  useTransport(t: Transporter): void {
    this.transport = t;
  }

  private getTransport(): Transporter {
    if (!this.transport) {
      const user = this.config.get('SMTP_USER');
      this.transport = createTransport({
        host: this.config.get('SMTP_HOST'),
        port: this.config.get('SMTP_PORT'),
        secure: this.config.get('SMTP_SECURE'),
        requireTLS: !this.config.get('SMTP_SECURE') && this.config.isProduction,
        auth: user ? { user, pass: this.config.get('SMTP_PASSWORD') } : undefined,
        connectionTimeout: 15_000,
        greetingTimeout: 10_000,
        socketTimeout: 30_000,
      });
    }
    return this.transport;
  }

  async send(msg: MailMessage): Promise<{ messageId: string }> {
    const info = await this.getTransport().sendMail({ from: this.config.get('MAIL_FROM'), to: msg.to, subject: msg.subject, text: msg.text, html: msg.html });
    return { messageId: String(info.messageId ?? '') };
  }
}
