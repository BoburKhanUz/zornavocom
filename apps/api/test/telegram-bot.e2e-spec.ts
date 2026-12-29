import { after, before, beforeEach, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { PrismaService } from '../src/prisma/prisma.service';
import { TelegramBotService, type TgUpdate } from '../src/telegram/telegram-bot.service';
import { TelegramOtpSender } from '../src/telegram/telegram-otp-sender.service';
import { REDIS } from '../src/redis/redis.module';
import { SettingsService } from '../src/settings/settings.service';
import { TelegramPollerService } from '../src/telegram/telegram-poller.service';
import { bootApp, flushRedis, injector, lastOtp, resetDb, type Inject } from './utils';

interface Call {
  method: string;
  body: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
}

const CHROME =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

describe('Telegram bot e2e: kirish, ulash, sozlash', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;
  let bot: TelegramBotService;
  const calls: Call[] = [];
  let updates: TgUpdate[] = [];
  let seq = 1;

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    bot = app.get(TelegramBotService);
    bot.fetchFn = async (url, init) => {
      const method = String(url).split('/').pop()!;
      calls.push({ method, body: JSON.parse(String(init?.body)) });
      const result = method === 'getUpdates' ? updates.splice(0) : { message_id: seq++ };
      return new Response(JSON.stringify({ ok: true, result }));
    };
  });
  beforeEach(async () => {
    calls.length = 0;
    updates = [];
    await flushRedis();
  });
  after(async () => {
    await app.close();
  });

  const user = (id: number, extra = {}) => ({
    id,
    first_name: 'Ali',
    username: `u${id}`,
    ...extra,
  });
  const msg = (id: number, m: object, from = {}): TgUpdate => ({
    update_id: seq++,
    message: { message_id: seq++, from: user(id, from), chat: { id, type: 'private' }, ...m },
  });
  const share = (id: number, phone: string, owner = id) =>
    bot.handle(msg(id, { contact: { phone_number: phone, user_id: owner } }));
  const lastText = () => String(calls.filter((c) => c.method === 'sendMessage').at(-1)?.body.text);
  const lastCode = () => /<code>(\d{6})<\/code>/.exec(lastText())?.[1];
  const bearer = (t: string) => ({ authorization: `Bearer ${t}` });

  async function begin(headers: Record<string, string> = {}) {
    const r = await http({ method: 'POST', url: '/auth/telegram/bot/start', headers });
    expect(r.statusCode).toBe(200);
    const { requestId, url } = r.json();
    expect(url).toMatch(/^https:\/\/t\.me\/zornavo_test_bot\?start=[\w-]{32}$/);
    // Havola maxfiy requestId'ni oshkor qilmaydi.
    expect(url).not.toContain(requestId);
    return { requestId: requestId as string, token: String(url).split('start=')[1] };
  }
  const verify = (requestId: string, code: string, headers: Record<string, string> = {}) =>
    http({
      method: 'POST',
      url: '/auth/telegram/bot/verify',
      payload: { requestId, code },
      headers,
    });
  async function login(id: number, phone: string) {
    const s = await begin();
    await bot.handle(msg(id, { text: `/start ${s.token}` }));
    if (!lastCode()) await share(id, phone);
    const r = await verify(s.requestId, lastCode()!);
    expect(r.statusCode).toBe(200);
    await new Promise((res) => setTimeout(res, 100));
    return r.json();
  }

  it("Start → raqam → kod → kirish; ikkinchi marta raqam so'ralmaydi", async () => {
    const s = await begin({ 'user-agent': CHROME });
    await bot.handle(msg(101, { text: `/start ${s.token}` }));
    expect(calls.at(-1)!.body.reply_markup.keyboard[0][0].request_contact).toBe(true);
    await share(101, '998901112233');
    expect(lastText()).toMatch(/^Zo'rNavo: Sizning tasdiqlash kodingiz <code>\d{6}<\/code>/);
    expect(lastText()).toContain('Chrome, Windows');
    const r = await verify(s.requestId, lastCode()!);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({
      isNewUser: true,
      mfaRequired: false,
      user: { phone: '+998901112233', displayName: 'Ali' },
    });
    // Kod bir martalik.
    expect((await verify(s.requestId, lastCode() ?? '000000')).json().code).toBe('OTP_EXPIRED');

    calls.length = 0;
    const again = await begin();
    await bot.handle(msg(101, { text: `/start ${again.token}` }));
    const second = await verify(again.requestId, lastCode()!);
    expect(second.json().user.id).toBe(r.json().user.id);
    expect(second.json().isNewUser).toBe(false);
  });

  it('SMS bilan ochilgan akkaunt: xuddi shu raqam — shu akkaunt', async () => {
    const phone = '+998902223344';
    await http({ method: 'POST', url: '/auth/phone/request', payload: { phone } });
    const sms = await http({
      method: 'POST',
      url: '/auth/phone/verify',
      payload: { phone, code: lastOtp(app, phone), displayName: 'Vali' },
    });
    const tg = await login(102, '+998 90 222-33-44');
    expect(tg.user.id).toBe(sms.json().user.id);
    expect(tg.isNewUser).toBe(false);
    expect(
      await prisma.authIdentity.count({ where: { userId: tg.user.id, provider: 'telegram' } }),
    ).toBe(1);
  });

  it('chet el raqami: Telegram usuli bilan akkaunt ochiladi, telefon yozilmaydi', async () => {
    const r = await login(103, '+79161234567');
    expect(r.user.phone).toBeNull();
    expect(r.isNewUser).toBe(true);
  });

  it('begona kontakt va guruh xabari qabul qilinmaydi', async () => {
    const s = await begin();
    await bot.handle(msg(104, { text: `/start ${s.token}` }));
    await share(104, '+998903334455', 999);
    expect(lastCode()).toBeUndefined();
    expect((await prisma.telegramChat.findUnique({ where: { telegramId: '104' } }))?.phone).toBe(
      null,
    );
    calls.length = 0;
    await bot.handle({
      update_id: seq++,
      message: {
        message_id: 1,
        from: user(104),
        chat: { id: -5, type: 'supergroup' },
        text: '/start',
      },
    });
    expect(calls).toHaveLength(0);
  });

  it('kod faqat kirishni boshlagan klientda; havola bitta Telegramga; urinishlar cheklangan', async () => {
    const s = await begin();
    const other = await begin();
    await bot.handle(msg(101, { text: `/start ${s.token}` }));
    const code = lastCode()!;
    expect((await verify(other.requestId, code)).statusCode).toBe(400);
    // Boshqa odam shu havolani ochsa kod olmaydi.
    calls.length = 0;
    await bot.handle(msg(105, { text: `/start ${s.token}` }));
    expect(lastCode()).toBeUndefined();
    expect(lastText()).toContain('eskirgan');
    const wrong = code === '111111' ? '222222' : '111111';
    for (let i = 0; i < 5; i++)
      expect((await verify(s.requestId, wrong)).json().code).toBe('OTP_INVALID');
    expect((await verify(s.requestId, code)).json().code).toBe('OTP_EXPIRED');
  });

  it('sozlamalardan ulash: faqat bildirishnoma, kirish usuli emas; uzish va bloklash', async () => {
    const phone = '+998904445566';
    await http({ method: 'POST', url: '/auth/phone/request', payload: { phone } });
    const me = (
      await http({
        method: 'POST',
        url: '/auth/phone/verify',
        payload: { phone, code: lastOtp(app, phone), displayName: '<b>Sardor</b>' },
      })
    ).json();
    const h = bearer(me.tokens.accessToken);
    const status = async () =>
      (await http({ method: 'GET', url: '/me/telegram', headers: h })).json();
    expect(await status()).toEqual({
      available: true,
      linked: false,
      username: null,
      blocked: false,
    });
    const link = await http({ method: 'POST', url: '/me/telegram/link', headers: h });
    await bot.handle(msg(106, { text: `/start ${link.json().url.split('start=')[1]}` }));
    // Foydalanuvchi ismi HTML sifatida ketmaydi.
    expect(calls.some((c) => /&lt;b&gt;Sardor&lt;\/b&gt;/.test(c.body.text))).toBe(true);
    expect(await status()).toMatchObject({ linked: true, username: 'u106' });
    expect(
      await prisma.authIdentity.count({ where: { userId: me.user.id, provider: 'telegram' } }),
    ).toBe(0);

    calls.length = 0;
    await bot.handle(msg(106, { text: '/settings' }));
    const rows = calls
      .at(-1)!
      .body.reply_markup.inline_keyboard.map(
        (r: { text: string; callback_data: string }[]) => r[0],
      );
    expect(rows[0]).toEqual({ text: '✅ Yangi qoʻshiqlar', callback_data: 'n:new_release:0' });
    expect(rows.at(-1).callback_data).toBe('n:marketing:1');
    await bot.handle({
      update_id: seq++,
      callback_query: {
        id: 'q',
        from: user(106),
        data: 'n:new_release:0',
        message: { message_id: 5, chat: { id: 106, type: 'private' } },
      },
    });
    const prefs = await http({ method: 'GET', url: '/me/notification-preferences', headers: h });
    const items = prefs.json().items ?? prefs.json();
    expect(
      items.find(
        (p: { type: string; channel: string }) =>
          p.type === 'new_release' && p.channel === 'telegram',
      ).enabled,
    ).toBe(false);

    await bot.handle({
      update_id: seq++,
      my_chat_member: {
        from: user(106),
        chat: { id: 106, type: 'private' },
        new_chat_member: { status: 'kicked' },
      },
    });
    expect(await status()).toMatchObject({ linked: true, blocked: true });
    const off = await http({ method: 'DELETE', url: '/me/telegram', headers: h });
    expect(off.json()).toMatchObject({ linked: false });
  });

  it("yangi qurilmadan kirish: xavfsizlik xabari Telegram'ga ham navbatga qo'yiladi", async () => {
    const r = await login(107, '+998905556677');
    const s = await begin({ 'user-agent': CHROME });
    calls.length = 0;
    await bot.handle(msg(107, { text: `/start ${s.token}` }));
    await verify(s.requestId, lastCode()!, { 'user-agent': CHROME });
    const n = await prisma.notification.findFirst({
      where: { userId: r.user.id, data: { path: ['event'], equals: 'new_login' } },
      include: { deliveries: true },
    });
    expect(n?.deliveries.map((x) => x.channel)).toContain('telegram');
  });

  it('xabarlarni olish: offset saqlanadi, bitta xato qolganini to‘xtatmaydi', async () => {
    const poller = app.get(TelegramPollerService);
    const good = msg(108, { text: '/start' });
    updates = [{ update_id: seq++, message: null } as unknown as TgUpdate, good];
    expect(await poller.once()).toBe(true);
    expect(calls.map((c) => c.method)).toContain('deleteWebhook');
    expect(lastText()).toContain('ZoʻrNavo boti');
    await poller.once();
    expect(calls.at(-1)!.body.offset).toBe(good.update_id + 1);
  });

  it('ochiq sozlamada bot nomi (token emas)', async () => {
    const r = await http({ method: 'GET', url: '/settings/public' });
    expect(r.json().telegram_bot).toBe('zornavo_test_bot');
    expect(r.rawPayload.toString()).not.toContain('TEST-BOT-TOKEN');
  });

  it("raqam bilan kirish: kod avval Telegram'ga, qayta so'ralsa yoki bot ishlamasa — SMS; javob bir xil", async () => {
    const sender = app.get(TelegramOtpSender);
    const tg: Call[] = [];
    let fail = false;
    sender.fetchFn = async (url, init) => {
      tg.push({ method: String(url).split('/').pop()!, body: JSON.parse(String(init?.body)) });
      return new Response(
        JSON.stringify(fail ? { ok: false, description: 'x' } : { ok: true, result: {} }),
        { status: fail ? 500 : 200 },
      );
    };
    const phone = '+998905550011';
    const user = await prisma.user.create({ data: { displayName: 'Tg', phone } });
    await prisma.authIdentity.create({
      data: { userId: user.id, provider: 'phone', providerUserId: phone, verifiedAt: new Date() },
    });
    const chat = { telegramId: '555011', phone, userId: user.id };
    await prisma.telegramChat.create({ data: chat });
    const ask = async (p = phone) => {
      tg.length = 0;
      const before = await prisma.smsLog.count();
      const r = await http({ method: 'POST', url: '/auth/phone/request', payload: { phone: p } });
      expect(r.statusCode).toBe(200);
      return { body: r.json(), sms: (await prisma.smsLog.count()) - before };
    };

    const first = await ask();
    expect([tg.length, first.sms]).toEqual([1, 0]);
    expect(tg[0]!.body.chat_id).toBe('555011');
    const code = /<code>(\d{6})<\/code>/.exec(tg[0]!.body.text)![1]!;

    // Ro'yxatda yo'q raqam bilan javob bir xil (kanal oshkor bo'lmaydi).
    const other = await ask('+998905550012');
    expect([tg.length, other.sms]).toEqual([0, 1]);
    expect(other.body).toEqual(first.body);

    const ok = await http({
      method: 'POST',
      url: '/auth/phone/verify',
      payload: { phone, code },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().user.id).toBe(user.id);

    // Kirgandan keyin yana Telegram'dan; ishlatilmagan kod qayta so'ralsa — SMS.
    const redis = app.get(REDIS);
    const nextMinute = async () => {
      const keys = (await redis.keys('*')).filter((k: string) => k.includes(`otp:phone:${phone}`));
      if (keys.length) await redis.del(...keys);
    };
    await nextMinute();
    expect([(await ask()).sms, tg.length]).toEqual([0, 1]);
    await nextMinute();
    expect([(await ask()).sms, tg.length]).toEqual([1, 0]);

    // Telegram javob bermasa — darhol SMS.
    await flushRedis();
    fail = true;
    expect([(await ask()).sms, tg.length]).toEqual([1, 1]);
    fail = false;

    // Boshqa akkauntga ulangan, bloklangan yoki sozlama o'chiq — SMS.
    await flushRedis();
    await prisma.telegramChat.update({
      where: { telegramId: '555011' },
      data: { blockedAt: new Date() },
    });
    expect([(await ask()).sms, tg.length]).toEqual([1, 0]);
    await flushRedis();
    await prisma.telegramChat.update({
      where: { telegramId: '555011' },
      data: { blockedAt: null, userId: null },
    });
    expect([(await ask()).sms, tg.length]).toEqual([1, 0]);
    await flushRedis();
    await prisma.telegramChat.update({
      where: { telegramId: '555011' },
      data: { userId: user.id },
    });
    await app.get(SettingsService).set('otp_telegram_first', false);
    expect([(await ask()).sms, tg.length]).toEqual([1, 0]);
    await app.get(SettingsService).set('otp_telegram_first', true);
  });

  it("SMS ishlamasa: botga ulangan odamga qayta so'ralgan kod ham Telegram'dan boradi, ulanmaganga aniq xato", async () => {
    const sender = app.get(TelegramOtpSender);
    const tg: Call[] = [];
    sender.fetchFn = async (url, init) => {
      tg.push({ method: String(url).split('/').pop()!, body: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify({ ok: true, result: {} }), { status: 200 });
    };
    const phone = '+998905550021';
    const user = await prisma.user.create({ data: { displayName: 'Tg2', phone } });
    await prisma.authIdentity.create({
      data: { userId: user.id, provider: 'phone', providerUserId: phone, verifiedAt: new Date() },
    });
    await prisma.telegramChat.create({ data: { telegramId: '555021', phone, userId: user.id } });
    const ask = (p: string) =>
      http({ method: 'POST', url: '/auth/phone/request', payload: { phone: p } });
    await flushRedis();
    const settings = app.get(SettingsService);
    const budget = await settings.get('sms_daily_budget');
    await settings.set('sms_daily_budget', 0);
    try {
      expect((await ask(phone)).statusCode).toBe(200);
      const redis = app.get(REDIS);
      const keys = (await redis.keys('*')).filter((k: string) => k.includes(`otp:phone:${phone}`));
      await redis.del(...keys);
      expect((await ask(phone)).statusCode).toBe(200);
      expect(tg).toHaveLength(2);
      const code = /<code>(\d{6})<\/code>/.exec(tg[1]!.body.text)![1]!;
      const ok = await http({
        method: 'POST',
        url: '/auth/phone/verify',
        payload: { phone, code },
      });
      expect(ok.statusCode).toBe(200);

      const other = await ask('+998905550022');
      expect([other.statusCode, other.json().code]).toEqual([503, 'SMS_BUDGET_EXCEEDED']);
      expect(tg).toHaveLength(2);
    } finally {
      await settings.set('sms_daily_budget', budget);
    }
  });
});
