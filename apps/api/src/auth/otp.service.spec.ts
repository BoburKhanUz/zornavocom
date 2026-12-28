import { type AppException } from '../common/errors/app-exception';
import { FakeRedis, fakeConfig, fakeSettings } from '../test-utils/fakes';
import { OtpService } from './otp.service';
import { RateLimiterService } from './rate-limiter.service';

interface Row {
  id: string;
  target: string;
  purpose: string;
  codeHash: string;
  expiresAt: Date;
  attempts: number;
  maxAttempts: number;
  consumedAt: Date | null;
  createdAt: Date;
}

/** otp_codes uchun minimal in-memory Prisma. */
function fakePrisma() {
  const rows: Row[] = [];
  let seq = 0;
  const match = (r: Row, where: Record<string, unknown>) =>
    Object.entries(where).every(([k, v]) => {
      const val = (r as unknown as Record<string, unknown>)[k];
      if (v && typeof v === 'object' && !(v instanceof Date)) {
        const op = v as Record<string, unknown>;
        if ('gt' in op) return (val as Date) > (op.gt as Date);
        if ('lt' in op) return (val as number) < (op.lt as number);
      }
      return val === v;
    });
  return {
    rows,
    device: {
      count: async ({ where }: { where: { installId: string } }) =>
        where.installId === 'blocked-device-1' ? 1 : 0,
    },
    user: { findUnique: async () => ({ locale: 'uz-Latn' }) },
    otpCode: {
      create: async ({ data }: { data: Partial<Row> }) => {
        const row = {
          id: `otp-${++seq}`,
          attempts: 0,
          consumedAt: null,
          createdAt: new Date(Date.now() + seq),
          ...data,
        } as Row;
        rows.push(row);
        return row;
      },
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        const r = rows
          .filter((x) => match(x, where))
          .sort((a, b) => +b.createdAt - +a.createdAt)[0];
        return r ? { ...r } : null; // Prisma kabi nusxa qaytaradi
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      }) => {
        const hit = rows.filter((r) => match(r, where));
        for (const r of hit) {
          for (const [k, v] of Object.entries(data)) {
            if (v && typeof v === 'object' && 'increment' in (v as object))
              (r as unknown as Record<string, number>)[k] += (v as { increment: number }).increment;
            else (r as unknown as Record<string, unknown>)[k] = v;
          }
        }
        return { count: hit.length };
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<Row> }) =>
        Object.assign(
          rows.find((r) => r.id === where.id)!,
          data,
        ),
    },
  };
}

function setup(settingsOverrides = {}) {
  const prisma = fakePrisma();
  const sent: { phone: string; text: string; logText?: string }[] = [];
  const send = jest.fn(
    async (phone: string, text: string, o: { logText?: string }) => (
      sent.push({ phone, text, logText: o.logText }),
      { provider: 'mock' }
    ),
  );
  const sms = {
    send,
    sendOtp: jest.fn(async (phone: string, code: string) => {
      const text = `Zo'rNavo: Sizning tasdiqlash kodingiz ${code}`;
      return send(phone, text, { logText: text.replace(code, '******') });
    }),
  };
  const redis = new FakeRedis();
  const limiter = new RateLimiterService(redis as never);
  const turnstile = { enabled: false, verify: jest.fn(async () => true) };
  const telegram = { send: jest.fn(async () => false), done: jest.fn() };
  const svc = new OtpService(
    prisma as never,
    sms as never,
    fakeSettings(settingsOverrides) as never,
    limiter,
    turnstile as never,
    fakeConfig({ OTP_SECRET: 'unit-otp-secret-0123456789' }) as never,
    telegram as never,
  );
  return { svc, prisma, sent, sms, turnstile };
}

const meta = { ip: '10.0.0.1', userAgent: 'jest', requestId: 'r1', deviceInstallId: null };
const codeOf = (text: string) => text.match(/(\d{6})/)![1];
const errCode = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return (e as AppException).code;
  }
  return 'NO_ERROR';
};

describe('OtpService', () => {
  it('6 xonali kod yaratadi, bazada faqat HMAC xesh saqlaydi, logda kod yashiriladi', async () => {
    const { svc, prisma, sent } = setup();
    const r = await svc.request('+998901234567', 'login', meta);
    expect(r).toEqual({ retryAfterSec: 60, expiresInSec: 300 });
    const code = codeOf(sent[0].text);
    expect(code).toMatch(/^\d{6}$/);
    expect(sent[0].text).toContain("Zo'rNavo: Sizning tasdiqlash kodingiz");
    expect(sent[0].logText).not.toContain(code);
    expect(prisma.rows[0].codeHash).not.toContain(code);
    expect(prisma.rows[0].codeHash).toHaveLength(64);
    expect(prisma.rows[0].expiresAt.getTime() - Date.now()).toBeGreaterThan(290_000);
  });

  it("to'g'ri kod bilan tasdiqlaydi va kod faqat bir marta ishlaydi", async () => {
    const { svc, sent } = setup();
    await svc.request('+998901234567', 'login', meta);
    const code = codeOf(sent[0].text);
    await expect(svc.verify('+998901234567', 'login', code)).resolves.toMatch(/^otp-/);
    expect(await errCode(svc.verify('+998901234567', 'login', code))).toBe('OTP_EXPIRED');
  });

  it('boshqa maqsad (purpose) uchun kod ishlamaydi', async () => {
    const { svc, sent } = setup();
    await svc.request('+998901234567', 'login', meta);
    expect(await errCode(svc.verify('+998901234567', 'link_phone', codeOf(sent[0].text)))).toBe(
      'OTP_EXPIRED',
    );
  });

  it("noto'g'ri kod: OTP_INVALID, 5-urinishda kod bekor va raqam bloklanadi", async () => {
    const { svc, sent } = setup();
    await svc.request('+998901234567', 'login', meta);
    const good = codeOf(sent[0].text);
    const bad = good === '000000' ? '111111' : '000000';
    for (let i = 0; i < 4; i++)
      expect(await errCode(svc.verify('+998901234567', 'login', bad))).toBe('OTP_INVALID');
    expect(await errCode(svc.verify('+998901234567', 'login', bad))).toBe('OTP_LOCKED');
    // To'g'ri kod ham endi ishlamaydi, yangi kod so'rash ham bloklangan.
    expect(await errCode(svc.verify('+998901234567', 'login', good))).toBe('OTP_LOCKED');
    expect(await errCode(svc.request('+998901234567', 'login', meta))).toBe('OTP_LOCKED');
  });

  it("muddati o'tgan kod rad etiladi", async () => {
    const { svc, prisma, sent } = setup();
    await svc.request('+998901234567', 'login', meta);
    prisma.rows[0].expiresAt = new Date(Date.now() - 1000);
    expect(await errCode(svc.verify('+998901234567', 'login', codeOf(sent[0].text)))).toBe(
      'OTP_EXPIRED',
    );
  });

  it("telefon bo'yicha cheklov: daqiqasiga 1 ta", async () => {
    const { svc } = setup();
    await svc.request('+998901234567', 'login', meta);
    expect(await errCode(svc.request('+998901234567', 'login', meta))).toBe('TOO_MANY_REQUESTS');
  });

  it("H2: userId bilan bog'langan kod boshqa foydalanuvchi uchun ishlamaydi", async () => {
    const { svc, sent } = setup();
    await svc.request('+998901234567', 'link_phone', meta, { userId: 'user-a' });
    const code = codeOf(sent[0].text);
    expect(
      await errCode(svc.verify('+998901234567', 'link_phone', code, { userId: 'user-b' })),
    ).toBe('OTP_EXPIRED');
    await expect(
      svc.verify('+998901234567', 'link_phone', code, { userId: 'user-a' }),
    ).resolves.toMatch(/^otp-/);
  });

  it("L7: bloklangan qurilma ID'si bilan SMS so'rab bo'lmaydi", async () => {
    const { svc } = setup();
    expect(
      await errCode(
        svc.request('+998901234567', 'login', { ...meta, deviceInstallId: 'blocked-device-1' }),
      ),
    ).toBe('DEVICE_BLOCKED');
  });

  it("IP bo'yicha cheklov", async () => {
    const { svc } = setup({
      otp_limits: {
        perPhonePerMinute: 1,
        perPhonePerHour: 5,
        perPhonePerDay: 10,
        perIpPerHour: 2,
        perDevicePerHour: 5,
        maxAttempts: 5,
        ttlSeconds: 300,
      },
    });
    await svc.request('+998900000001', 'login', meta);
    await svc.request('+998900000002', 'login', meta);
    expect(await errCode(svc.request('+998900000003', 'login', meta))).toBe('TOO_MANY_REQUESTS');
  });

  it('ruxsat etilmagan prefiks rad etiladi', async () => {
    const { svc, sms } = setup({ otp_allowed_phone_prefixes: ['+99890'] });
    expect(await errCode(svc.request('+998991234567', 'login', meta))).toBe('PHONE_NOT_ALLOWED');
    expect(sms.send).not.toHaveBeenCalled();
  });

  it('captcha: always rejimida token tekshiriladi', async () => {
    const { svc, turnstile, sms } = setup({ otp_captcha_mode: 'always' });
    turnstile.enabled = true;
    turnstile.verify.mockResolvedValueOnce(false);
    expect(
      await errCode(svc.request('+998901234567', 'login', meta, { captchaToken: 'bad' })),
    ).toBe('CAPTCHA_REQUIRED');
    expect(sms.send).not.toHaveBeenCalled();
  });

  it("yangi kod so'ralsa eskisi bekor bo'ladi", async () => {
    const { svc, sent, prisma } = setup({
      otp_limits: {
        perPhonePerMinute: 5,
        perPhonePerHour: 5,
        perPhonePerDay: 10,
        perIpPerHour: 20,
        perDevicePerHour: 5,
        maxAttempts: 5,
        ttlSeconds: 300,
      },
    });
    await svc.request('+998901234567', 'login', meta);
    const first = codeOf(sent[0].text);
    await svc.request('+998901234567', 'login', meta);
    expect(prisma.rows[0].consumedAt).not.toBeNull();
    const second = codeOf(sent[1].text);
    if (first !== second)
      expect(await errCode(svc.verify('+998901234567', 'login', first))).toBe('OTP_INVALID');
    await expect(svc.verify('+998901234567', 'login', second)).resolves.toBeDefined();
  });
});
