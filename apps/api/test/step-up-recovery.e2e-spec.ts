/**
 * Studio step-up zaxira (tiklash) kodi bilan: 2FA yoqilgan oddiy (xodim bo'lmagan) foydalanuvchi — artist/leybl
 * kabineti shu yo'ldan foydalanadi. SMS rad (STEP_UP_REQUIRES_TOTP), zaxira kod `method: 'totp'` bilan qabul qilinadi:
 * bir martalik, audit (`auth.mfa.recovery_used`, kontekst `step_up`) + xabar, login 2FA bilan bir xil limit (`mfa:<userId>`).
 */
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { authenticator } from 'otplib';
import { PrismaService } from '../src/prisma/prisma.service';
import { bearer, nextTotp } from './admin-helpers';
import { phoneLogin } from './studio-helpers';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe('Step-up: zaxira (tiklash) kodi bilan', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;
  let userId: string;
  let at: string;
  let codes: string[];

  const stepUp = (payload: Record<string, unknown>) =>
    http({ method: 'POST', url: '/auth/step-up', headers: bearer(at), payload });

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    await resetDb(prisma);

    // 2FA'ni haqiqiy oqim bilan yoqamiz: setup → confirm (zaxira kodlar) → keyingi kod bilan verify (2FA sessiya).
    const login = await phoneLogin(app, http, '+998907707701');
    userId = login.userId;
    const setup = await http({
      method: 'POST',
      url: '/auth/mfa/totp/setup',
      headers: bearer(login.at),
    });
    expect(setup.statusCode).toBe(200);
    const secret = setup.json().secret as string;
    const confirm = await http({
      method: 'POST',
      url: '/auth/mfa/totp/confirm',
      headers: bearer(login.at),
      payload: { code: authenticator.generate(secret) },
    });
    expect(confirm.statusCode).toBe(200);
    codes = confirm.json().recoveryCodes as string[];
    expect(codes.length).toBeGreaterThanOrEqual(5);
    const verify = await http({
      method: 'POST',
      url: '/auth/mfa/verify',
      headers: bearer(confirm.json().auth.tokens.accessToken),
      payload: { code: nextTotp(secret) },
    });
    expect(verify.statusCode).toBe(200);
    at = verify.json().tokens.accessToken as string;
    // Sessiya step-up'i eskirgan holatdan boshlaymiz.
    await prisma.session.updateMany({
      where: { userId },
      data: { reauthenticatedAt: new Date(Date.now() - 24 * 3600_000) },
    });
    await flushRedis();
  });

  after(async () => {
    await app.close();
  });

  it("2FA yoqilgan akkaunt: SMS bilan step-up rad etiladi (kabinet TOTP yoki zaxira kod so'raydi)", async () => {
    const r = await stepUp({ method: 'sms', code: '123456' });
    expect(r.statusCode).toBe(403);
    expect(r.json()).toMatchObject({ statusCode: 403, code: 'STEP_UP_REQUIRES_TOTP' });
  });

  it("noto'g'ri zaxira kod — MFA_INVALID_CODE; formati buzuq — VALIDATION_ERROR; sessiya tasdiqlanmaydi", async () => {
    const wrong = await stepUp({ method: 'totp', code: 'zzzz-zzzz' });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json()).toMatchObject({ statusCode: 400, code: 'MFA_INVALID_CODE' });
    const malformed = await stepUp({ method: 'totp', code: 'abc' });
    expect(malformed.statusCode).toBe(400);
    expect(malformed.json().code).toBe('VALIDATION_ERROR');
    const session = await prisma.session.findFirstOrThrow({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    expect(Date.now() - (session.reauthenticatedAt?.getTime() ?? 0)).toBeGreaterThan(3600_000);
    expect(
      await prisma.auditLog.count({ where: { action: 'auth.step_up', actorUserId: userId } }),
    ).toBe(0);
  });

  it("to'g'ri zaxira kod (registr/bo'shliq e'tiborsiz) — sessiya qayta tasdiqlanadi, kod sarflanadi, audit + xabar", async () => {
    await flushRedis();
    const total = codes.length;
    const ok = await stepUp({ method: 'totp', code: codes[0]!.toUpperCase().replace('-', ' ') });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ reauthenticatedAt: expect.any(String) });
    const session = await prisma.session.findFirstOrThrow({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    expect(Date.now() - (session.reauthenticatedAt?.getTime() ?? 0)).toBeLessThan(60_000);

    expect(
      (await http({ method: 'GET', url: '/auth/mfa/recovery-codes', headers: bearer(at) })).json(),
    ).toMatchObject({ remaining: total - 1, total });
    const used = await prisma.auditLog.findFirst({
      where: { action: 'auth.mfa.recovery_used', actorUserId: userId },
    });
    expect(used?.meta).toMatchObject({ context: 'step_up', remaining: total - 1 });
    expect(
      await prisma.auditLog.count({ where: { action: 'auth.step_up', actorUserId: userId } }),
    ).toBe(1);
    expect(
      await prisma.notification.count({
        where: { userId, titleKey: 'notifications.security.mfa_recovery_code_used' },
      }),
    ).toBe(1);

    // Step-up talab qiladigan amal endi o'tadi (zaxira kodlarni yangilash — @StepUp()).
    const regen = await http({
      method: 'POST',
      url: '/auth/mfa/recovery-codes',
      headers: bearer(at),
    });
    expect(regen.statusCode).toBe(200);
    codes = [codes[0]!, ...(regen.json().recoveryCodes as string[])];
  });

  it('ishlatilgan zaxira kod qayta ishlamaydi', async () => {
    await flushRedis();
    const reuse = await stepUp({ method: 'totp', code: codes[0] });
    expect(reuse.statusCode).toBe(400);
    expect(reuse.json().code).toBe('MFA_INVALID_CODE');
    expect(
      await prisma.auditLog.count({
        where: { action: 'auth.mfa.recovery_used', actorUserId: userId },
      }),
    ).toBe(1);
  });

  it("limit login 2FA bilan umumiy: 10 urinishdan keyin to'g'ri kod ham 429 va sarflanmaydi", async () => {
    await flushRedis();
    for (let i = 0; i < 10; i++)
      expect((await stepUp({ method: 'totp', code: 'yyyy-yyyy' })).statusCode).toBe(400);
    const limited = await stepUp({ method: 'totp', code: codes[1] });
    expect(limited.statusCode).toBe(429);
    // Akkaunt limiti (15 daq. oyna), IP throttler (1 daq.) emas.
    expect(limited.json()).toMatchObject({ statusCode: 429, code: 'TOO_MANY_REQUESTS' });
    expect(limited.json().details.retryAfterSec).toBeGreaterThan(60);
    // Shu limit /auth/mfa/verify bilan bitta kalitda.
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/mfa/verify',
          headers: bearer(at),
          payload: { code: codes[1] },
        })
      ).statusCode,
    ).toBe(429);
    expect(await prisma.mfaRecoveryCode.count({ where: { userId, usedAt: null } })).toBe(
      codes.length - 1,
    );
  });
});
