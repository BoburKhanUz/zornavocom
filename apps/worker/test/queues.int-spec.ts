/**
 * Navbat kontrakti end-to-end: vazifa HAQIQIY API producer'i orqali qo'yiladi (API klasslari, alohida Redis ulanishi),
 * HAQIQIY worker iste'molchisi (BullMQ Worker → JobRunner → processor) PG + Redis ustida bajaradi; yakuniy natija
 * tekshiriladi. S3 — in-process mock, SMTP — lokal soxta server (nodemailer bilan haqiqiy SMTP suhbati),
 * Meilisearch — soxta `SearchIndexService` (job API servisiga yetib kelganini tekshiradi).
 */
import type { INestApplicationContext } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Redis } from 'ioredis';
import { ensureWorkerTestDb } from './support/db';
import { S3Mock } from './support/s3-mock';
import { SmtpFake } from './support/smtp-fake';

/* eslint-disable @typescript-eslint/no-explicit-any */
const enabled = Boolean(process.env.TEST_DATABASE_URL && process.env.TEST_REDIS_URL);
const d = enabled ? describe : describe.skip;

const QUEUE_SUBSET = [
  'notifications',
  'mail',
  'privacy',
  'search-index',
  'billing',
  'domain-events',
  'documents',
];

async function waitFor<T = any>(
  fn: () => Promise<T | null | undefined | false>,
  what: string,
  timeoutMs = 30_000,
): Promise<T> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > until) throw new Error(`kutish muddati tugadi: ${what}`);
    await new Promise((r) => setTimeout(r, 150));
  }
}

d('navbatlar: API producer → worker consumer (PG + Redis)', () => {
  const s3 = new S3Mock();
  const smtp = new SmtpFake();
  const B = {
    uploads: 'zv-uploads',
    originals: 'zv-originals',
    media: 'zv-media',
    private: 'zv-private',
  };
  const searchCalls: Array<{ op?: string; entity?: string; ids?: string[] }> = [];
  let app: INestApplicationContext;
  let prisma: any;
  let tmp: string;
  let apiRedis: Redis;
  let api: Record<string, any>;

  beforeAll(async () => {
    await Promise.all([s3.start(), smtp.start()]);
    tmp = await mkdtemp(join(tmpdir(), 'queues-'));
    process.env.DATABASE_URL = await ensureWorkerTestDb(process.env.TEST_DATABASE_URL!);
    Object.assign(process.env, {
      S3_ENDPOINT: s3.endpoint,
      S3_ACCESS_KEY_ID: 'test',
      S3_SECRET_ACCESS_KEY: 'test',
      S3_REGION: 'us-east-1',
      S3_FORCE_PATH_STYLE: 'true',
      S3_BUCKET_UPLOADS: B.uploads,
      S3_BUCKET_ORIGINALS: B.originals,
      S3_BUCKET_MEDIA: B.media,
      S3_BUCKET_PRIVATE_LOCAL: B.private,
      WORK_DIR: tmp,
      API_PUBLIC_URL: 'https://api.zornavo.test',
      PUBLIC_WEB_URL: 'https://zornavo.test',
      WEB_PUBLIC_URL: 'https://zornavo.test',
      // email.smtp — IntegrationConfigService env fallback (seyfda qiymat yo'q).
      TELEGRAM_BOT_NAME: 'test_bot',
      TELEGRAM_BOT_TOKEN: '1:T',
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: String(smtp.port),
      SMTP_USER: '',
      SMTP_PASSWORD: '',
      SMTP_FROM: 'Zornavo <no-reply@zornavo.test>',
      MEILI_URL: '',
      WORKER_DISABLE_CONSUMERS: 'false',
      WORKER_QUEUES: QUEUE_SUBSET.join(','),
      WORKER_SCHEDULER_ENABLED: 'false',
    });

    // Avvalgi ishga tushirishlardan qolgan vazifalar (Redis bazasi umumiy bo'lishi mumkin).
    const { Queue } = await import('bullmq');
    const clean = new Redis(process.env.TEST_REDIS_URL!, { maxRetriesPerRequest: null });
    for (const name of QUEUE_SUBSET) {
      const q = new Queue(name, { connection: clean });
      await q.obliterate({ force: true }).catch(() => undefined);
      await q.close();
    }
    await clean.quit();

    const { Test } = await import('@nestjs/testing');
    const { WorkerModule } = await import('../src/worker.module');
    const { MeiliClient } = await import('../../api/src/search/meili.client');
    const { SearchIndexService } = await import('../../api/src/search/search-index.service');
    const moduleRef = await Test.createTestingModule({ imports: [WorkerModule] })
      .overrideProvider(MeiliClient)
      .useValue({ enabled: true })
      .overrideProvider(SearchIndexService)
      .useValue({
        handleJob: async (job: { op?: string; entity?: string; ids?: string[] }) =>
          void searchCalls.push(job),
      })
      .compile();
    app = moduleRef;
    await moduleRef.init(); // onApplicationBootstrap → BullMQ Worker'lar (WORKER_QUEUES)
    prisma = app.get((await import('../../api/src/prisma/prisma.service')).PrismaService);

    // --- API producer'lari (API manba klasslari, alohida Redis ulanishi — API jarayonidagi kabi) ---
    const { QueueProducer } = await import('../../api/src/queues/queue-producer.service');
    const { ListenerQueuesService } =
      await import('../../api/src/notifications/listener-queues.service');
    const { NotificationsService } =
      await import('../../api/src/notifications/notifications.service');
    const { SearchIndexProducer } = await import('../../api/src/search/search-index.producer');
    const { JobQueueService } = await import('../../api/src/admin/common/job-queue.service');
    const { DiscoveryCacheService } =
      await import('../../api/src/discovery/common/discovery-cache.service');
    const { CatalogInvalidationService } =
      await import('../../api/src/discovery/common/catalog-invalidation.service');
    const { MailerService } = await import('../../api/src/auth/mail/mailer.service');
    const { StudioQueueService } = await import('../../api/src/studio/common/studio-queue.service');
    apiRedis = new Redis(process.env.TEST_REDIS_URL!, {
      maxRetriesPerRequest: 2,
      lazyConnect: true,
      enableOfflineQueue: true,
    });
    const producer = new QueueProducer(apiRedis);
    const listener = new ListenerQueuesService(producer);
    const search = new SearchIndexProducer(producer);
    const appConfig = {
      get: (k: string) => ({ MAIL_TRANSPORT: 'queue' })[k],
      isProduction: false,
      isTest: true,
    };
    api = {
      producer,
      listener,
      search,
      notifications: new NotificationsService(prisma, listener),
      jobs: new JobQueueService(
        producer,
        listener,
        new CatalogInvalidationService(prisma, new DiscoveryCacheService(apiRedis), search),
      ),
      mailer: new MailerService(appConfig as never, producer),
      studio: new StudioQueueService(producer),
    };
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await api?.producer.onApplicationShutdown();
    await Promise.all([s3.stop(), smtp.stop()]);
    await rm(tmp, { recursive: true, force: true });
  });

  const newUser = async (over: Record<string, unknown> = {}) =>
    prisma.user.create({
      data: {
        displayName: 'Queue User',
        phone: `+99891${Math.floor(1e6 + Math.random() * 8e6)}`,
        phoneVerifiedAt: new Date(),
        ...over,
      },
    });
  const mailsTo = (to: string) => smtp.received.filter((m) => m.to.includes(to));
  /** quoted-printable → matn (nodemailer uzun qatorlarni bo'ladi). */
  const qp = (raw: string) =>
    Buffer.from(
      raw
        .replace(/=\r?\n/g, '')
        .replace(/=([0-9A-F]{2})/g, (_m, h: string) => String.fromCharCode(parseInt(h, 16))),
      'latin1',
    ).toString('utf8');

  it('notifications/deliver: NotificationsService.notify → yetkazish qatori + email (SMTP)', async () => {
    const email = `n-${randomUUID().slice(0, 8)}@example.com`;
    const user = await newUser({ email, emailVerifiedAt: new Date(), locale: 'ru' });
    const { id } = await api.notifications.notify(user.id, {
      type: 'system',
      titleKey: 'notifications.system',
      params: { message: '<b>salom</b>' },
      data: { route: '/settings' },
    });
    const job = await api.producer.getJob('notifications', `notif-${id}`);
    expect(job?.name).toBe('deliver');
    expect(job?.data).toMatchObject({
      version: 1,
      notificationId: id,
      userId: user.id,
      channels: ['push', 'email'],
    });
    const row = await waitFor<any>(
      () =>
        prisma.notificationDelivery.findFirst({
          where: { notificationId: id, channel: 'email', status: 'sent' },
        }),
      'email delivery',
    );
    expect(row.providerMessageId ?? row.sentAt).toBeTruthy();
    const push = await waitFor<any>(
      () =>
        prisma.notificationDelivery.findFirst({ where: { notificationId: id, channel: 'push' } }),
      'push delivery',
    );
    expect(push.status).toBe('skipped'); // push tokeni yo'q
    const mail = qp(mailsTo(email)[0].data);
    expect(mail).toContain('href="https://zornavo.test/settings"');
    expect(mail).not.toContain('<b>salom</b>'); // foydalanuvchi qiymati escape qilingan
    // Idempotent: dedupeKey bilan ikkinchi chaqiruv yangi qator/xat yaratmaydi.
    const k = `queues-test:${user.id}`;
    const a = await api.notifications.notify(user.id, {
      type: 'system',
      titleKey: 'notifications.system',
      dedupeKey: k,
    });
    const b = await api.notifications.notify(user.id, {
      type: 'system',
      titleKey: 'notifications.system',
      dedupeKey: k,
    });
    expect(a.id).toBe(b.id);
    await waitFor(
      () =>
        prisma.notificationDelivery.findFirst({
          where: { notificationId: a.id, channel: 'email', status: 'sent' },
        }),
      'dedupe delivery',
    );
    await new Promise((r) => setTimeout(r, 500));
    expect(
      await prisma.notificationDelivery.count({
        where: { notificationId: a.id, channel: 'email' },
      }),
    ).toBe(1);
  });

  it("artist-weekly-report: san'atkorga haftalik hisobot (balans faqat egasiga, tinglashsiz hafta — xabar yo'q)", async () => {
    const { JOBS } = await import('@zornavo/shared');
    const { TelegramSender } = await import('../src/notifications/telegram-sender');
    const sent: Array<Record<string, any>> = [];
    app.get(TelegramSender).fetchFn = async (_u: unknown, init: any) => {
      sent.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ ok: true, result: { message_id: 9 } }));
    };
    const tag = String(Date.now());
    const member = (n: number, role: 'owner' | 'manager') => ({
      role,
      user: {
        create: {
          displayName: `aw${n}`,
          preferences: { quietHours: { enabled: false, start: '22:00', end: '08:00' } },
          telegramChat: { create: { telegramId: `88${tag}${n}` } },
        },
      },
    });
    const artist = await prisma.artist.create({
      data: {
        slug: `aw-${tag}`,
        name: 'Navo <b>',
        members: { create: [member(1, 'owner'), member(2, 'manager')] },
      },
    });
    const quiet = await prisma.artist.create({
      data: { slug: `awq-${tag}`, name: 'Jim', members: { create: [member(3, 'owner')] } },
    });
    const day = (d: string) => new Date(`${d}T00:00:00Z`);
    await prisma.dailyArtistStats.createMany({
      data: [
        { date: day('2026-12-07'), artistId: artist.id, plays: 1000 },
        { date: day('2026-12-14'), artistId: artist.id, plays: 700, newFollowers: 5 },
        { date: day('2026-12-20'), artistId: artist.id, plays: 540, newFollowers: 2 },
        // Joriy hafta hisobga kirmaydi.
        { date: day('2026-12-21'), artistId: artist.id, plays: 9999 },
        { date: day('2026-12-08'), artistId: quiet.id, plays: 50 },
      ],
    });
    for (const [title, plays] of [
      ['Kam', 100],
      ['Eng zoʻr', 1140],
    ] as const) {
      const t = await prisma.track.create({
        data: {
          slug: `aw-${plays}-${tag}`,
          title,
          rightsHolderType: 'artist',
          ownerArtistId: artist.id,
          artists: { create: { artistId: artist.id } },
        },
      });
      await prisma.dailyTrackStats.create({
        data: { date: day('2026-12-15'), trackId: t.id, plays },
      });
    }
    await prisma.ledgerEntry.create({
      data: {
        holderType: 'artist',
        artistId: artist.id,
        type: 'adjustment',
        amountMinor: 12_345_600n,
      },
    });
    const run = () => api.producer.add(JOBS.artistWeekly, { now: '2026-12-21T05:10:00.000Z' });
    const to = (n: number) => sent.filter((m) => m.chat_id === `88${tag}${n}`);
    await run();
    await waitFor(async () => to(1).length > 0 && to(2).length > 0, 'haftalik hisobot');
    const text = to(1)[0]!.text.replaceAll('\u00a0', ' ');
    expect(text).toContain('Navo &lt;b&gt;');
    expect(text).toContain('1 240 (+24%)');
    expect(text).toContain('7. Eng koʻp tinglangan: «Eng zoʻr»');
    expect(text).toContain('123 456 soʻm');
    expect(to(2)[0]!.text).not.toContain('soʻm');
    // Vazifa qayta bajarilsa ham ikkinchi xabar yo'q; tinglashsiz artistga umuman yo'q.
    await run();
    await new Promise((r) => setTimeout(r, 2500));
    expect([to(1).length, to(2).length, to(3).length]).toEqual([1, 1, 0]);
  });
  it('Telegram kanali va kampaniya segmenti: faqat Premium + rozilik berganlarga', async () => {
    const { JOBS } = await import('@zornavo/shared');
    const { TelegramSender } = await import('../src/notifications/telegram-sender');
    const sent: Array<Record<string, any>> = [];
    app.get(TelegramSender).fetchFn = async (_u: unknown, init: any) => {
      sent.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ ok: true, result: { message_id: 9 } }));
    };
    const make = async (n: number, premium: boolean, optIn: boolean) => {
      const u = await prisma.user.create({
        data: {
          displayName: `tg${n}`,
          premiumUntil: premium ? new Date(Date.now() + 86400_000) : null,
          telegramChat: { create: { telegramId: `77${Date.now()}${n}` } },
          ...(optIn
            ? {
                notificationPrefs: {
                  create: { type: 'marketing', channel: 'telegram', enabled: true },
                },
              }
            : {}),
        },
        include: { telegramChat: true },
      });
      return u;
    };
    const vip = await make(1, true, true);
    const free = await make(2, false, true);
    const silent = await make(3, true, false);
    // Sokin soat bo'lsa ham test natijasi bir xil: xabar kechiktirilmasin.
    await prisma.user.updateMany({
      where: { id: { in: [vip.id, free.id, silent.id] } },
      data: { preferences: { quietHours: { enabled: false, start: '22:00', end: '08:00' } } },
    });
    const campaign = await prisma.pushCampaign.create({
      data: {
        name: 'tg',
        channels: ['telegram', 'in_app'],
        contentI18n: { 'uz-Latn': { title: 'Yangilik', body: 'Matn' } },
        data: { deepLink: 'zornavo://premium' },
        segment: { segment: 'premium', locales: [], platforms: [], plans: [] },
        status: 'scheduled',
        scheduledAt: new Date(),
      },
    });
    await api.producer.add(JOBS.sendCampaign, { campaignId: campaign.id });
    await waitFor(
      () => prisma.pushCampaign.findFirst({ where: { id: campaign.id, status: 'sent' } }),
      'campaign',
    );
    // Test bazasi qayta ishlatiladi (oldingi ishga tushirish foydalanuvchilari qolishi mumkin) — faqat o'zimiznikilar.
    const ours = [vip.id, free.id, silent.id];
    const rows = await prisma.notification.findMany({
      where: { campaignId: campaign.id, userId: { in: ours } },
    });
    expect(rows.map((r: any) => r.userId)).toEqual([vip.id]);
    const toChat = (u: any) => sent.filter((m) => m.chat_id === u.telegramChat.telegramId);
    await waitFor(async () => toChat(vip).length > 0, 'telegram xabari');
    expect(toChat(vip)).toHaveLength(1);
    expect([...toChat(free), ...toChat(silent)]).toEqual([]);
    expect(toChat(vip)[0]).toMatchObject({
      reply_markup: { inline_keyboard: [[{ url: 'https://zornavo.test/premium' }]] },
    });
  });

  it('notifications/legal-change-notify: QueueProducer → worker → NotificationsService (faol foydalanuvchilar, email)', async () => {
    const code = `legal_q_${randomUUID().slice(0, 8)}`;
    const tpl = await prisma.contractTemplate.create({
      data: {
        code,
        audience: 'listener',
        titleI18n: { 'uz-Latn': 'Sinov shartlari', ru: 'Тестовые условия' },
        requiresSignature: false,
      },
    });
    const v = await prisma.contractVersion.create({
      data: { templateId: tpl.id, version: 2, status: 'draft' },
    });
    await prisma.contractVersionText.create({
      data: { versionId: v.id, locale: 'uz-Latn', body: 'v2', sha256: 'x'.repeat(64) },
    });
    await prisma.contractVersion.update({
      where: { id: v.id },
      data: {
        status: 'published',
        publishedAt: new Date(),
        effectiveAt: new Date(Date.now() + 31 * 86400_000),
      },
    });
    const email = `l-${randomUUID().slice(0, 8)}@example.com`;
    const active = await newUser({ email, emailVerifiedAt: new Date(), locale: 'ru' });
    const blocked = await newUser({ status: 'blocked' });
    const { JOBS } = await import('@zornavo/shared');
    await api.producer.add(JOBS.legalChangeNotify, { versionId: v.id, afterUserId: null });
    const n = await waitFor<any>(
      () =>
        prisma.notification.findFirst({
          where: { userId: active.id, titleKey: 'notifications.legal_update' },
        }),
      'legal notification',
    );
    expect(n.type).toBe('system');
    expect(n.params).toMatchObject({ document: 'Тестовые условия', version: 2 });
    await waitFor(
      () =>
        prisma.notificationDelivery.findFirst({
          where: { notificationId: n.id, channel: 'email', status: 'sent' },
        }),
      'legal email',
    );
    const mail = qp(mailsTo(email)[0].data);
    expect(mail).toContain('Тестовые условия');
    expect(
      await prisma.notification.count({
        where: { userId: blocked.id, titleKey: 'notifications.legal_update' },
      }),
    ).toBe(0);
    // Qayta yuborilsa (boshqa jobId) dublikat bildirishnoma yo'q (dedupeKey).
    await api.producer.add(
      JOBS.legalChangeNotify,
      { versionId: v.id, afterUserId: null },
      { jobId: `legal-notify-${v.id}-again` },
    );
    await waitFor(
      async () =>
        (await api.producer.getJob('notifications', `legal-notify-${v.id}-again`))?.finishedOn,
      'second run',
    );
    expect(
      await prisma.notification.count({
        where: { userId: active.id, titleKey: 'notifications.legal_update' },
      }),
    ).toBe(1);
  });

  it('mail/<template>: MailerService (MAIL_TRANSPORT=queue) → SMTP, 4 tilda shablon, havola faqat sayt originida', async () => {
    const to = `m-${randomUUID().slice(0, 8)}@example.com`;
    await api.mailer.send({
      to,
      template: 'email_verify',
      locale: 'uz-Cyrl',
      params: { link: 'https://zornavo.test/verify-email?token=abc%3Cx', ttlHours: 24 },
    });
    const mail = await waitFor(async () => mailsTo(to)[0], 'verify mail');
    expect(mail.data).toMatch(/Subject: =\?UTF-8\?/); // kirill sarlavha (MIME-encoded)
    expect(qp(mail.data)).toContain('href="https://zornavo.test/verify-email?token=abc%3Cx"');
    expect(qp(mail.data)).toContain('24'); // ttlHours parametri matnda
    expect(mail.from).toBe('no-reply@zornavo.test');

    // Begona domendagi havola — qaytarib bo'lmaydigan xato (DLQ), xat yuborilmaydi.
    const evil = `e-${randomUUID().slice(0, 8)}@example.com`;
    await api.mailer.send({
      to: evil,
      template: 'password_reset',
      locale: 'en',
      params: { link: 'https://evil.example/reset?token=x', ttlMinutes: 30 },
    });
    await waitFor(
      async () =>
        (await api.producer.queue('mail').getJobs(['failed'])).find((j: any) => j.data.to === evil),
      'failed foreign-link mail',
    );
    expect(mailsTo(evil)).toHaveLength(0);
  });

  it('privacy/export: ListenerQueuesService.privacy → eksport zip (S3) + NotificationsService bildirishnomasi', async () => {
    const user = await newUser({ displayName: 'Exporter Q' });
    const req = await prisma.dataRequest.create({ data: { userId: user.id, type: 'export' } });
    const now = new Date().toISOString();
    await api.listener.privacy({
      version: 1,
      requestId: req.id,
      userId: user.id,
      type: 'export',
      notBefore: now,
      requestedAt: now,
    });
    expect((await api.producer.getJob('privacy', `privacy-${req.id}`))?.name).toBe('export');
    const done = await waitFor(async () => {
      const r = await prisma.dataRequest.findUnique({ where: { id: req.id } });
      return r.status === 'completed' ? r : null;
    }, 'export completed');
    expect(done.resultAssetId).toBeTruthy();
    const zip = s3.get(B.private, `exports/${user.id}/${req.id}.zip`);
    expect(zip?.contentType).toBe('application/zip');
    expect(zip!.body.readUInt32LE(0)).toBe(0x04034b50);
    // Xabar holat `completed` bo'lgandan KEYIN yoziladi — kutamiz.
    const ready = { userId: user.id, titleKey: 'notifications.data_export_ready' };
    await waitFor(() => prisma.notification.findFirst({ where: ready }), 'export notification');
    expect(await prisma.notification.count({ where: ready })).toBe(1);

    // O'chirish — notBefore gacha kechiktirilgan (delayed), bekor qilinsa olib tashlanadi.
    const del = await prisma.dataRequest.create({
      data: { userId: user.id, type: 'delete', expiresAt: new Date(Date.now() + 7 * 86400_000) },
    });
    await api.listener.privacy({
      version: 1,
      requestId: del.id,
      userId: user.id,
      type: 'delete',
      notBefore: del.expiresAt.toISOString(),
      requestedAt: now,
    });
    const dj = await api.producer.getJob('privacy', `privacy-${del.id}`);
    expect(dj?.name).toBe('delete');
    expect(await dj.getState()).toBe('delayed');
    await api.listener.cancelPrivacy(del.id);
    expect(await api.producer.getJob('privacy', `privacy-${del.id}`)).toBeUndefined();
  });

  it('search-index/index: SearchIndexProducer.changed → worker → API SearchIndexService.handleJob', async () => {
    const ids = [randomUUID(), randomUUID()];
    await api.search.changed('track', ids);
    await api.jobs.searchIndex({ op: 'delete', entityType: 'artist', entityIds: [ids[0]] });
    // Oldingi testlar ham indeks vazifalarini qo'yadi — aynan shu ikki chaqiruvni kutamiz.
    await waitFor(
      async () =>
        (searchCalls.some(
          (c) =>
            c.op === 'upsert' &&
            c.entity === 'track' &&
            JSON.stringify(c.ids) === JSON.stringify(ids),
        ) &&
          searchCalls.some(
            (c) => c.op === 'delete' && c.entity === 'artist' && c.ids?.[0] === ids[0],
          )) ||
        null,
      'search calls',
    );
    expect(searchCalls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ op: 'upsert', entity: 'track', ids }),
        expect.objectContaining({ op: 'delete', entity: 'artist', ids: [ids[0]] }),
      ]),
    );
  });

  it('billing/billing.sweep: QueueProducer → worker → API BillingJobsService (davri tugagan obuna yopiladi)', async () => {
    const user = await newUser();
    const code = `q${randomUUID().slice(0, 8)}`;
    const plan = await prisma.plan.create({
      data: { code, nameI18n: { 'uz-Latn': code }, features: {} },
    });
    const sub = await prisma.subscription.create({
      data: {
        userId: user.id,
        planId: plan.id,
        status: 'active',
        provider: 'payme',
        cancelAtPeriodEnd: true,
        autoRenew: false,
        currentPeriodStart: new Date(Date.now() - 31 * 86400_000),
        currentPeriodEnd: new Date(Date.now() - 3600_000),
      },
    });
    // Billing faqat pullik rejimda ishlaydi (settings: all_free_mode — standart true).
    const { SettingsService } = await import('../../api/src/settings/settings.service');
    await app.get(SettingsService).set('all_free_mode', false);
    await api.producer.add('billing.sweep', {});
    const ended = await waitFor(async () => {
      const s = await prisma.subscription.findUnique({ where: { id: sub.id } });
      return s.status !== 'active' ? s : null;
    }, 'subscription ended');
    expect(ended.status).toBe('canceled');
    expect(ended.endedAt).toBeTruthy();
  });

  it('domain-events: JobQueueService.notify → worker → NotificationsService (inbox + deliver)', async () => {
    const email = `d-${randomUUID().slice(0, 8)}@example.com`;
    const user = await newUser({ email, emailVerifiedAt: new Date() });
    const ticketId = randomUUID();
    await api.jobs.notify({ kind: 'support.replied', ticketId, userId: user.id });
    const n = await waitFor<any>(
      () =>
        prisma.notification.findFirst({
          where: { userId: user.id, titleKey: 'notifications.support_reply' },
        }),
      'support notification',
    );
    expect(n.data).toMatchObject({ route: `/support/${ticketId}`, ticketId });
    await waitFor(
      () =>
        prisma.notificationDelivery.findFirst({
          where: { notificationId: n.id, channel: 'email', status: 'sent' },
        }),
      'support email',
    );
    expect(qp(mailsTo(email)[0].data)).toContain(`https://zornavo.test/support/${ticketId}`);

    // support.replied messageId bilan: bir xabar uchun ikki marta qo'yilsa (takror/qayta urinish) — bitta bildirishnoma,
    // boshqa xabar — yangi bildirishnoma.
    const messageId = randomUUID();
    await api.jobs.notify({ kind: 'support.replied', ticketId, userId: user.id, messageId });
    await api.producer.add(
      'support.replied',
      { kind: 'support.replied', ticketId, userId: user.id, messageId },
      { jobId: `support-replied-retry-${messageId}` },
    );
    await waitFor(
      async () =>
        (await prisma.notification.count({
          where: { userId: user.id, titleKey: 'notifications.support_reply' },
        })) >= 2
          ? true
          : null,
      'support notification #2',
    );
    await new Promise((r) => setTimeout(r, 1500));
    expect(
      await prisma.notification.count({
        where: { userId: user.id, titleKey: 'notifications.support_reply' },
      }),
    ).toBe(2);
    await api.jobs.notify({
      kind: 'support.replied',
      ticketId,
      userId: user.id,
      messageId: randomUUID(),
    });
    await waitFor(
      async () =>
        (await prisma.notification.count({
          where: { userId: user.id, titleKey: 'notifications.support_reply' },
        })) >= 3
          ? true
          : null,
      'support notification #3',
    );

    // Deterministik jobId'li hodisa takrorlansa (masalan, admin qayta bosdi) — bitta bildirishnoma.
    const applicationId = randomUUID();
    await api.jobs.notify({
      kind: 'partner.application_decided',
      applicationId,
      userId: user.id,
      approved: true,
    });
    await waitFor(
      () =>
        prisma.notification.findFirst({
          where: { userId: user.id, titleKey: 'notifications.partner_application_approved' },
        }),
      'partner notification',
    );
    await api.jobs.notify({
      kind: 'partner.application_decided',
      applicationId,
      userId: user.id,
      approved: true,
    });
    await new Promise((r) => setTimeout(r, 1500));
    expect(
      await prisma.notification.count({
        where: { userId: user.id, titleKey: 'notifications.partner_application_approved' },
      }),
    ).toBe(1);
  });

  it('documents/contract-pdf: StudioQueueService.documents → worker → PDF (S3) + contract_signatures.pdf_*', async () => {
    const { createHash } = await import('node:crypto');
    const user = await newUser({ displayName: 'Imzo Q' });
    const body = '# Shartnoma\n\nMatn.';
    const sha = createHash('sha256').update(body).digest('hex');
    const tpl = await prisma.contractTemplate.create({
      data: {
        code: `q_${randomUUID().slice(0, 8)}`,
        audience: 'artist',
        titleI18n: { 'uz-Latn': 'Shartnoma' },
      },
    });
    const ver = await prisma.contractVersion.create({
      data: {
        templateId: tpl.id,
        version: 1,
        texts: { create: [{ locale: 'uz-Latn', body, sha256: sha }] },
      },
    });
    const sig = await prisma.contractSignature.create({
      data: {
        versionId: ver.id,
        signerUserId: user.id,
        method: 'checkbox',
        locale: 'uz-Latn',
        textSha256: sha,
        ip: '203.0.113.9',
        userAgent: 'jest',
      },
    });
    await api.studio.documents(
      { type: 'contract-pdf', signatureId: sig.id },
      `contract-pdf-${sig.id}`,
    );
    const row = await waitFor(async () => {
      const r = await prisma.contractSignature.findUnique({ where: { id: sig.id } });
      return r.pdfStorageKey ? r : null;
    }, 'contract pdf');
    expect(s3.get(B.private, row.pdfStorageKey)!.body.subarray(0, 5).toString()).toBe('%PDF-');
  });
});
