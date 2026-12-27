import { Injectable } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import { IntegrationConfigService } from '../../../api/src/integrations/integration-config.service';
import { WorkerConfig } from '../config/worker-config.service';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

type SmtpConfig = { host?: string; port?: string; user?: string; password?: string; from?: string };

/**
 * SMTP (nodemailer). Kalitlar — integratsiyalar seyfi `email.smtp` (admin panel) > env (`SMTP_HOST/PORT/USER/PASSWORD`,
 * `SMTP_FROM`/`MAIL_FROM`) > default. Host bo'sh — email kanali o'chiq (`isConfigured() === false`, yetkazish
 * `skipped`). Konfiguratsiya o'zgarsa transport qayta yaratiladi. `SMTP_SECURE` (yoki port 465) — darhol TLS.
 */
@Injectable()
export class Mailer {
  private transport?: { key: string; t: Transporter };
  private override?: Transporter;

  constructor(
    private readonly config: WorkerConfig,
    private readonly integrations: IntegrationConfigService,
  ) {}

  /** Sinxron (keshdan) — seyf qiymati yoki env. */
  isConfigured(): boolean {
    return Boolean(this.override || this.integrations.peek('email.smtp').host);
  }

  /** Testlar uchun transportni almashtirish. */
  useTransport(t: Transporter): void {
    this.override = t;
  }

  private build(c: SmtpConfig): Transporter {
    const port = Number(c.port || 587);
    const secure = this.config.get('SMTP_SECURE') || port === 465;
    return createTransport({
      host: c.host,
      port,
      secure,
      requireTLS: !secure && this.config.isProduction,
      auth: c.user ? { user: c.user, pass: c.password ?? '' } : undefined,
      connectionTimeout: 15_000,
      greetingTimeout: 10_000,
      socketTimeout: 30_000,
    });
  }

  private async current(): Promise<{ t: Transporter; from: string }> {
    const c: SmtpConfig = await this.integrations.get('email.smtp');
    const from = c.from || this.config.get('MAIL_FROM');
    if (this.override) return { t: this.override, from };
    if (!c.host) throw new Error('SMTP sozlanmagan (email.smtp)');
    const key = [c.host, c.port, c.user, c.password].join('\u0000');
    if (!this.transport || this.transport.key !== key) {
      this.transport?.t.close();
      this.transport = { key, t: this.build(c) };
    }
    return { t: this.transport.t, from };
  }

  /**
   * SMTP serveriga ulanish va autentifikatsiyani tekshiradi (xat yubormaydi). Xato matni/qiymatlari qaytarilmaydi.
   */
  async verify(timeoutMs = 10_000): Promise<boolean> {
    try {
      const { t } = await this.current();
      const verify = (t as Partial<Transporter>).verify?.bind(t);
      if (!verify) return true;
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<false>((resolve) => {
        timer = setTimeout(() => resolve(false), timeoutMs);
        timer.unref();
      });
      const ok = await Promise.race([
        verify().then(
          () => true,
          () => false,
        ),
        timeout,
      ]);
      if (timer) clearTimeout(timer);
      return ok;
    } catch {
      return false;
    }
  }

  async send(msg: MailMessage): Promise<{ messageId: string }> {
    const { t, from } = await this.current();
    const info = await t.sendMail({
      from,
      to: msg.to,
      subject: msg.subject,
      text: msg.text,
      html: msg.html,
    });
    return { messageId: String(info.messageId ?? '') };
  }
}
