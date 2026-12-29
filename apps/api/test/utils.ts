import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { type PrismaClient } from '@prisma/client';
import Redis from 'ioredis';
import { createApp } from '../src/app.factory';
import type { MailTemplate } from '@zornavo/shared';
import { MailerService } from '../src/auth/mail/mailer.service';
import { MockSmsProvider } from '../src/sms/providers/mock.provider';

export async function bootApp(): Promise<NestFastifyApplication> {
  const app = await createApp({ logger: false });
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
}

/** Testlar orasida bazani tozalash (append-only triggerlar TRUNCATE'ga ta'sir qilmaydi). */
export async function resetDb(prisma: PrismaClient): Promise<void> {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' AND tablename NOT LIKE '%\\_20%' AND tablename NOT LIKE '%\\_default'`;
  const list = tables.map((t) => `"${t.tablename}"`).join(', ');
  await prisma.$executeRawUnsafe(`TRUNCATE ${list} RESTART IDENTITY CASCADE`);
  // Standart holatda admin panel parolni qayta so'ramaydi. Testlar yoqilgan holatda yuradi — himoya mantig'i tekshirilsin;
  // standart (o'chiq) holat: `admin-step-up-setting.e2e-spec.ts`.
  await prisma.setting.create({ data: { key: 'admin_step_up_enabled', value: true } });
}

export async function flushRedis(): Promise<void> {
  const r = new Redis(process.env.REDIS_URL!);
  await r.flushdb();
  await r.quit();
}

export function lastOtp(app: NestFastifyApplication, phone: string): string {
  const text = app.get(MockSmsProvider).lastTo(phone);
  const m = text?.match(/(\d{6})/);
  if (!m) throw new Error(`OTP topilmadi: ${phone}`);
  return m[1];
}

export type Inject = (opts: {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  url: string;
  payload?: unknown;
  headers?: Record<string, string>;
  cookies?: Record<string, string>;
  /** Soket manzili (IP bo'yicha cheklovlarni sinash uchun). */
  remoteAddress?: string;
}) => Promise<{
  statusCode: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  json: () => any;
  rawPayload: Buffer;
  headers: Record<string, unknown>;
  cookies: { name: string; value: string }[];
}>;

export const injector =
  (app: NestFastifyApplication): Inject =>
  (opts) =>
    app
      .getHttpAdapter()
      .getInstance()
      .inject(opts as never) as never;

/** Dev mailer (MAIL_TRANSPORT=console) xotirasidagi oxirgi xat havolasidan token. */
export function lastMailToken(
  app: NestFastifyApplication,
  email: string,
  template: MailTemplate = 'email_verify',
): string {
  const mail = app.get(MailerService).lastTo(email, template);
  const link = String(mail?.params.link ?? '');
  // SEC2-N07: token fragmentda (`#token=`)
  const url = new URL(link || 'http://x');
  const token = new URLSearchParams(url.hash.replace(/^#/, '')).get('token');
  if (!token) throw new Error(`Xat topilmadi: ${email} (${template})`);
  return token;
}

/** Ro'yxatdan o'tgan emailni tasdiqlash (kirish faqat tasdiqlangandan keyin). */
export async function verifyEmail(app: NestFastifyApplication, email: string): Promise<void> {
  const res = await injector(app)({
    method: 'POST',
    url: '/auth/email/verify',
    payload: { token: lastMailToken(app, email) },
  });
  if (res.statusCode !== 200)
    throw new Error(`Email tasdiqlanmadi: ${res.statusCode} ${JSON.stringify(res.json())}`);
}
