import { type AppException } from '../common/errors/app-exception';
import { FakeRedis, fakeConfig, fakeSettings } from '../test-utils/fakes';
import { EskizSmsProvider } from './providers/eskiz.provider';
import { MockSmsProvider } from './providers/mock.provider';
import { OnlineGroupSmsProvider } from './providers/onlinegroup.provider';
import { PlaymobileSmsProvider } from './providers/playmobile.provider';
import { SmsService } from './sms.service';

const config = fakeConfig({
  ESKIZ_API_URL: 'https://eskiz.test/api',
  ESKIZ_EMAIL: 'e@x.uz',
  ESKIZ_PASSWORD: 'p',
  ESKIZ_FROM: '4546',
  PLAYMOBILE_API_URL: 'https://pm.test/send',
  PLAYMOBILE_LOGIN: 'l',
  PLAYMOBILE_PASSWORD: 'p',
  PLAYMOBILE_ORIGINATOR: '3700',
  ONLINEGROUP_API_URL: 'https://og.test',
  ONLINEGROUP_SEND_PATH: '/api/v1/sms/send',
  ONLINEGROUP_TOKEN: 'tok',
  ONLINEGROUP_FROM: '',
  SMS_HTTP_TIMEOUT_MS: 1000,
  SMS_PROVIDERS: ['eskiz', 'playmobile', 'onlinegroup'],
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const calls = (m: jest.Mock): any[][] => m.mock.calls;

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function fakePrisma() {
  const logs: Record<string, unknown>[] = [];
  return {
    logs,
    smsLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `log-${logs.length + 1}`, status: 'pending', ...data };
        logs.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) =>
        Object.assign(logs.find((l) => l.id === where.id)!, data),
    },
  };
}

function setup(fetchImpl: jest.Mock, settings = {}) {
  const prisma = fakePrisma();
  const adapters = [
    new EskizSmsProvider(config as never, fetchImpl as never),
    new PlaymobileSmsProvider(config as never, fetchImpl as never),
    new OnlineGroupSmsProvider(config as never, fetchImpl as never),
    new MockSmsProvider(),
  ];
  const svc = new SmsService(adapters, prisma as never, fakeSettings(settings) as never, config as never, new FakeRedis() as never);
  return { svc, prisma };
}

describe('SmsService failover', () => {
  it("Eskiz xato bersa Playmobile'ga o'tadi va har urinish logga yoziladi", async () => {
    const fetchImpl = jest.fn(async (url: string) => {
      if (url.endsWith('/auth/login')) return json(200, { data: { token: 'T' } });
      if (url.includes('eskiz.test')) return json(500, { status: 'error', message: 'down' });
      if (url === 'https://pm.test/send') return new Response('Request is received', { status: 200 });
      throw new Error('unexpected ' + url);
    });
    const { svc, prisma } = setup(fetchImpl);
    const r = await svc.send('+998901234567', 'Zornavo tasdiqlash kodi: 123456', { purpose: 'login', logText: 'Zornavo tasdiqlash kodi: ******' });
    expect(r.provider).toBe('playmobile');
    expect(prisma.logs.map((l) => [l.provider, l.status, l.attempt])).toEqual([
      ['eskiz', 'failed', 1],
      ['playmobile', 'sent', 2],
    ]);
    expect(prisma.logs.every((l) => !String(l.messagePreview).includes('123456'))).toBe(true);

    const pmCall = calls(fetchImpl).find((c) => c[0] === 'https://pm.test/send')!;
    const body = JSON.parse(pmCall[1].body);
    expect(body.messages[0].recipient).toBe('998901234567');
    expect(body.messages[0].sms.originator).toBe('3700');
    expect(pmCall[1].headers.Authorization).toBe(`Basic ${Buffer.from('l:p').toString('base64')}`);
  });

  it("Eskiz: 401 bo'lsa tokenni yangilab qayta yuboradi", async () => {
    let sends = 0;
    const fetchImpl = jest.fn(async (url: string, init: RequestInit) => {
      if (url.endsWith('/auth/login')) return json(200, { data: { token: 'OLD' } });
      if (url.endsWith('/auth/refresh')) return json(200, { data: { token: 'NEW' } });
      if (url.endsWith('/message/sms/send')) {
        sends++;
        const auth = (init.headers as Record<string, string>).Authorization;
        return auth === 'Bearer NEW' ? json(200, { id: 'abc', status: 'waiting' }) : json(401, { message: 'Expired' });
      }
      throw new Error('unexpected ' + url);
    });
    const { svc, prisma } = setup(fetchImpl);
    await expect(svc.send('+998901234567', 'x', { purpose: 'login' })).resolves.toEqual({ provider: 'eskiz' });
    expect(sends).toBe(2);
    expect(prisma.logs[0]).toMatchObject({ provider: 'eskiz', status: 'sent', providerMessageId: 'abc' });
    const form = calls(fetchImpl).find((c) => c[0].endsWith('/message/sms/send'))![1].body as FormData;
    expect(form.get('mobile_phone')).toBe('998901234567');
    expect(form.get('from')).toBe('4546');
  });

  it('barcha provayderlar ishlamasa SMS_SEND_FAILED', async () => {
    const fetchImpl = jest.fn(async () => json(503, { error: 'x' }));
    const { svc, prisma } = setup(fetchImpl);
    await expect(svc.send('+998901234567', 'x', { purpose: 'login' })).rejects.toMatchObject({ code: 'SMS_SEND_FAILED' });
    expect(prisma.logs.map((l) => l.status)).toEqual(['failed', 'failed', 'failed']);
  });

  it('tarmoq xatosi (timeout) ham failover qiladi; OnlineGroup formati', async () => {
    const fetchImpl = jest.fn(async (url: string) => {
      if (url.includes('eskiz') || url.includes('pm.test')) throw new Error('ETIMEDOUT');
      return json(200, { success: true, data: { id: 77 } });
    });
    const { svc, prisma } = setup(fetchImpl);
    await expect(svc.send('+998901234567', 'salom', { purpose: 'login' })).resolves.toEqual({ provider: 'onlinegroup' });
    expect(prisma.logs[2]).toMatchObject({ status: 'sent', providerMessageId: '77' });
    const og = calls(fetchImpl).find((c) => c[0] === 'https://og.test/api/v1/sms/send')!;
    expect(JSON.parse(og[1].body)).toEqual({ phone: '998901234567', message: 'salom' });
    expect(og[1].headers.Authorization).toBe('Bearer tok');
  });

  it('sozlamadagi tartib env tartibidan ustun', async () => {
    const fetchImpl = jest.fn();
    const { svc } = setup(fetchImpl, { sms_providers_order: ['mock', 'eskiz'] });
    await expect(svc.send('+998901234567', 'x', { purpose: 'login' })).resolves.toEqual({ provider: 'mock' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('kunlik budjet tugasa yuborilmaydi', async () => {
    const fetchImpl = jest.fn();
    const { svc } = setup(fetchImpl, { sms_providers_order: ['mock'], sms_daily_budget: 2 });
    await svc.send('+998901234567', 'x', { purpose: 'login' });
    await svc.send('+998901234567', 'x', { purpose: 'login' });
    const err = await svc.send('+998901234567', 'x', { purpose: 'login' }).catch((e: AppException) => e);
    expect((err as AppException).code).toBe('SMS_BUDGET_EXCEEDED');
  });

  it('M3: sms_daily_budget = 0 — hech narsa yuborilmaydi (cheksiz emas)', async () => {
    const fetchImpl = jest.fn();
    const { svc } = setup(fetchImpl, { sms_providers_order: ['mock'], sms_daily_budget: 0 });
    const err = await svc.send('+998901234567', 'x', { purpose: 'login' }).catch((e: AppException) => e);
    expect((err as AppException).code).toBe('SMS_BUDGET_EXCEEDED');
  });
});
