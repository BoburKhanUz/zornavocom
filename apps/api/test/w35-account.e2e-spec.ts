/**
 * W35: usernamelar (bandlik, cooldown, band nomlar, eski nom yo'naltirish, IDOR), 2FA zaxira kodlari
 * (holat, qayta yaratish step-up bilan, kirishda ishlatish + audit/xabar, rate limit, admin ko'rinishi),
 * validatsiya KODLARI (matn emas), murojaat ilovalari chegaralari (settings) va magic-bytes tekshiruvi.
 */
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppConfig } from '../src/config/app-config.service';
import { StorageService } from '../src/media/storage.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { UsersService } from '../src/users/users.service';
import { AdminFixture, bearer, nextTotp, type Staff } from './admin-helpers';
import { makeUser, setSetting, type TestUser } from './listener-fixtures';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

describe('W35: akkaunt va admin', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;
  let fx: AdminFixture;
  let a: TestUser;
  let b: TestUser;
  let c: TestUser;

  const put = (u: TestUser, username: string) =>
    http({ method: 'PUT', url: '/me/username', headers: u.headers, payload: { username } });
  const check = (u: TestUser, username: string) =>
    http({
      method: 'GET',
      url: `/me/username/availability?username=${encodeURIComponent(username)}`,
      headers: u.headers,
    });

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    fx = new AdminFixture(app, http);
    await resetDb(prisma);
    a = await makeUser(app, { name: 'Aziza' });
    b = await makeUser(app, { name: 'Bobur' });
    c = await makeUser(app, { name: 'Charos' });
    await setSetting(app, 'username_change_cooldown_days', 30);
    await setSetting(app, 'username_release_days', 14);
  });

  after(async () => {
    await app.close();
  });

  // ------------------------------------------------------------------ Usernamelar

  it('username: validatsiya kodlari, band nomlar (shared + settings), normallashtirish', async () => {
    expect(
      (await http({ method: 'PUT', url: '/me/username', payload: { username: 'aziza' } }))
        .statusCode,
    ).toBe(401);
    for (const [name, code] of [
      ['ab', 'USERNAME_TOO_SHORT'],
      ['a'.repeat(31), 'USERNAME_TOO_LONG'],
      ['aziza!', 'USERNAME_INVALID_CHARS'],
      ['азиза', 'USERNAME_INVALID_CHARS'],
      ['_aziza', 'USERNAME_INVALID_EDGES'],
      ['aziza.', 'USERNAME_INVALID_EDGES'],
      ['az..iza', 'USERNAME_CONSECUTIVE_SYMBOLS'],
      ['12345', 'USERNAME_DIGITS_ONLY'],
    ] as const) {
      const r = await put(a, name);
      expect(r.statusCode).toBe(400);
      expect(r.json()).toMatchObject({
        code: 'VALIDATION_ERROR',
        details: [{ path: 'username', message: code }],
      });
    }
    await flushRedis(); // IP throttler (PUT 30/daq.)
    for (const name of [
      'admin',
      'Zornavo',
      'zornavo_uz',
      'admin.team',
      'support',
      'leybl',
      'api',
    ]) {
      expect((await put(a, name)).json().code).toBe('USERNAME_RESERVED');
    }
    await setSetting(app, 'username_reserved_extra', ['Toshkent.Official']);
    await setSetting(app, 'username_blocked_words', ['yomonso']);
    expect((await put(a, 'toshkent_official')).json().code).toBe('USERNAME_RESERVED');
    expect((await put(a, 'ayomonsoz')).json().code).toBe('USERNAME_RESERVED');
    expect((await check(a, 'ayomonsoz')).json()).toMatchObject({
      available: false,
      reason: 'reserved',
    });

    const ok = await put(a, '  @Aziza.Music ');
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({
      username: 'aziza.music',
      nextChangeAt: expect.any(String),
      cooldownDays: 30,
      releaseDays: 14,
    });
    // Idempotent: xuddi shu nom (registr farqi bilan) — cooldown'ga tushmaydi
    expect((await put(a, 'AZIZA.MUSIC')).statusCode).toBe(200);
    expect((await http({ method: 'GET', url: '/me', headers: a.headers })).json().username).toBe(
      'aziza.music',
    );
    expect(
      await prisma.auditLog.count({ where: { action: 'user.username.change', entityId: a.id } }),
    ).toBe(1);
  });

  it("username: bandlik tekshiruvi, registrsiz to'qnashuv, parallel so'rovlar, rate limit", async () => {
    await flushRedis();
    expect((await check(b, 'Aziza.Music')).json()).toEqual({
      username: 'aziza.music',
      available: false,
      reason: 'taken',
      validationCode: null,
    });
    expect((await check(a, 'aziza.music')).json()).toMatchObject({
      available: false,
      reason: 'current',
    });
    expect((await check(b, 'x!')).json()).toMatchObject({
      available: false,
      reason: 'invalid',
      validationCode: 'USERNAME_TOO_SHORT',
    });
    expect((await check(b, 'bobur_uz')).json()).toMatchObject({ available: true, reason: null });
    const taken = await put(b, 'AZIZA.music');
    expect(taken.statusCode).toBe(409);
    expect(taken.json().code).toBe('USERNAME_TAKEN');

    // Ikki foydalanuvchi bir vaqtda bitta nomni so'raydi — faqat bittasi oladi (DB unikal indeks).
    const [r1, r2] = await Promise.all([put(b, 'shared.name'), put(c, 'Shared.Name')]);
    expect([r1.statusCode, r2.statusCode].sort()).toEqual([200, 409]);
    expect([r1, r2].find((r) => r.statusCode === 409)!.json().code).toBe('USERNAME_TAKEN');
    const winner = r1.statusCode === 200 ? b : c;
    const loser = winner === b ? c : b;
    await put(loser, `${loser === b ? 'bobur' : 'charos'}.music`);

    await flushRedis();
    await setSetting(app, 'username_availability_per_minute', 3);
    for (let i = 0; i < 3; i++) expect((await check(b, `free.name${i}`)).statusCode).toBe(200);
    const limited = await check(b, 'free.name9');
    expect(limited.statusCode).toBe(429);
    expect(limited.json().code).toBe('USERNAME_RATE_LIMITED');
    // Chegara foydalanuvchi bo'yicha: boshqa foydalanuvchi tekshira oladi
    expect((await check(a, 'free.name9')).statusCode).toBe(200);
    await setSetting(app, 'username_availability_per_minute', 30);
    await flushRedis();
  });

  it("username: cooldown (settings), eski nom yo'naltirish oynasi, bo'shash va egasining qaytishi", async () => {
    await flushRedis();
    const cool = await put(a, 'aziza.new');
    expect(cool.statusCode).toBe(409);
    expect(cool.json()).toMatchObject({
      code: 'USERNAME_CHANGE_COOLDOWN',
      details: { nextChangeAt: expect.any(String) },
    });
    expect(new Date(cool.json().details.nextChangeAt).getTime()).toBeGreaterThan(
      Date.now() + 29 * 86_400_000,
    );

    await setSetting(app, 'username_change_cooldown_days', 0);
    const changed = await put(a, 'aziza.new');
    expect(changed.statusCode).toBe(200);
    expect(changed.json()).toMatchObject({
      username: 'aziza.new',
      nextChangeAt: null,
      cooldownDays: 0,
    });

    // Eski nom: ochiq profil yangi nomga yo'naltiradi; boshqa foydalanuvchi ololmaydi.
    const old = await http({ method: 'GET', url: '/users/by-username/Aziza.Music' });
    expect(old.statusCode).toBe(200);
    expect(old.json()).toMatchObject({
      id: a.id,
      username: 'aziza.new',
      redirected: true,
      displayName: 'Aziza',
    });
    expect(old.json()).not.toHaveProperty('phone');
    expect(old.json()).not.toHaveProperty('email');
    const cur = await http({
      method: 'GET',
      url: '/users/by-username/aziza.new',
      headers: b.headers,
    });
    expect(cur.json()).toMatchObject({
      id: a.id,
      redirected: false,
      isSelf: false,
      isFollowing: false,
    });
    expect((await http({ method: 'GET', url: `/users/${a.id}` })).json().username).toBe(
      'aziza.new',
    );
    expect((await check(b, 'aziza.music')).json()).toMatchObject({
      available: false,
      reason: 'taken',
    });
    expect((await put(b, 'aziza.music')).json().code).toBe('USERNAME_TAKEN');

    // Egasi oyna ichida o'z eski nomiga qaytishi mumkin (tarix yozuvi almashtiriladi).
    expect((await put(a, 'aziza.music')).statusCode).toBe(200);
    expect(
      (await http({ method: 'GET', url: '/users/by-username/aziza.new' })).json(),
    ).toMatchObject({ username: 'aziza.music', redirected: true });
    expect(await prisma.usernameHistory.count({ where: { userId: a.id } })).toBe(1);

    // Oyna tugadi — nom bo'shaydi va yo'naltirish to'xtaydi.
    await prisma.usernameHistory.updateMany({
      where: { userId: a.id },
      data: { releasedAt: new Date(Date.now() - 1000) },
    });
    expect((await http({ method: 'GET', url: '/users/by-username/aziza.new' })).statusCode).toBe(
      404,
    );
    expect((await put(b, 'aziza.new')).statusCode).toBe(200);
    expect(
      (await http({ method: 'GET', url: '/users/by-username/aziza.new' })).json(),
    ).toMatchObject({ id: b.id, redirected: false });

    // release_days = 0 — eski nom darhol bo'shaydi (tarix yozilmaydi).
    await setSetting(app, 'username_release_days', 0);
    expect((await put(c, 'charos.zero')).statusCode).toBe(200);
    expect((await put(c, 'charos.zero2')).statusCode).toBe(200);
    expect((await check(b, 'charos.zero')).json().available).toBe(true);
    await setSetting(app, 'username_release_days', 14);
  });

  it("username: IDOR yo'q, bloklangan/o'chirilgan profil ochilmaydi, anonimlashtirish nomni bo'shatadi", async () => {
    await flushRedis();
    const before = (await http({ method: 'GET', url: '/me/username', headers: a.headers })).json();
    // `PUT /me/username` faqat chaqiruvchining nomini o'zgartiradi (userId parametri yo'q, body'dagi ortiqcha maydon tashlanadi).
    const r = await http({
      method: 'PUT',
      url: '/me/username',
      headers: b.headers,
      payload: { username: 'bobur.idor', userId: a.id },
    });
    expect(r.statusCode).toBe(200);
    expect(
      (await http({ method: 'GET', url: '/me/username', headers: a.headers })).json().username,
    ).toBe(before.username);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: b.id } })).username).toBe(
      'bobur.idor',
    );

    await prisma.user.update({ where: { id: b.id }, data: { status: 'blocked' } });
    expect((await http({ method: 'GET', url: '/users/by-username/bobur.idor' })).statusCode).toBe(
      404,
    );
    await prisma.user.update({ where: { id: b.id }, data: { status: 'active' } });
    expect((await http({ method: 'GET', url: '/users/by-username/no.such.user' })).statusCode).toBe(
      404,
    );
    expect((await http({ method: 'GET', url: '/users/by-username/%3Cscript%3E' })).statusCode).toBe(
      404,
    );

    await app.get(UsersService).anonymize(c.id);
    expect(await prisma.usernameHistory.count({ where: { userId: c.id } })).toBe(0);
    expect((await check(a, 'charos.zero2')).json().available).toBe(true);
  });

  // ------------------------------------------------------------------ Validatsiya kodlari

  it('validatsiya: shared sxemalar matn emas, KOD qaytaradi (telefon, OTP, TOTP, 2FA, PATCH /me)', async () => {
    await flushRedis();
    const phone = await http({
      method: 'POST',
      url: '/auth/phone/request',
      payload: { phone: '12345' },
    });
    expect(phone.json()).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ path: 'phone', message: 'PHONE_INVALID' }],
    });
    const otp = await http({
      method: 'POST',
      url: '/auth/phone/verify',
      payload: { phone: '+998901112233', code: '12ab' },
    });
    expect(otp.json().details).toEqual([
      { path: 'code', message: 'OTP_CODE_INVALID', code: 'invalid_string' },
    ]);
    const totp = await http({
      method: 'POST',
      url: '/auth/mfa/totp/confirm',
      headers: a.headers,
      payload: { code: '12' },
    });
    expect(totp.json().details[0]).toMatchObject({ path: 'code', message: 'TOTP_CODE_INVALID' });
    const mfa = await http({
      method: 'POST',
      url: '/auth/mfa/verify',
      headers: a.headers,
      payload: { code: 'not a code!!' },
    });
    expect(mfa.json().details[0]).toMatchObject({ path: 'code', message: 'MFA_CODE_INVALID' });
    const patch = await http({ method: 'PATCH', url: '/me', headers: a.headers, payload: {} });
    expect(patch.json().details[0]).toMatchObject({ message: 'AT_LEAST_ONE_FIELD' });
  });

  // ------------------------------------------------------------------ 2FA zaxira kodlari

  it('zaxira kodlar: holat, qayta yaratish (step-up, settings soni), kirishda ishlatish + audit + xabar, bir martalik', async () => {
    await setSetting(app, 'mfa_recovery_code_count', 12);
    const phone = '+998903503501';
    const staff: Staff = await fx.staff(phone, 'users.read');
    await prisma.user.update({
      where: { id: staff.userId },
      data: { email: 'staff35@zornavo.test', emailVerifiedAt: new Date() },
    });
    expect(
      (
        await http({ method: 'GET', url: '/auth/mfa/recovery-codes', headers: bearer(staff.at) })
      ).json(),
    ).toMatchObject({ mfaEnabled: true, remaining: 0, total: 0, lowThreshold: 3 });

    // Step-up eskirgan — rad
    await fx.expireStepUp(staff.userId);
    const stale = await http({
      method: 'POST',
      url: '/auth/mfa/recovery-codes',
      headers: bearer(staff.at),
    });
    expect(stale.statusCode).toBe(403);
    expect(stale.json().code).toBe('STEP_UP_REQUIRED');
    await fx.stepUp(staff);
    const gen = await http({
      method: 'POST',
      url: '/auth/mfa/recovery-codes',
      headers: bearer(staff.at),
    });
    expect(gen.statusCode).toBe(200);
    const codes = gen.json().recoveryCodes as string[];
    expect(codes).toHaveLength(12);
    expect(new Set(codes).size).toBe(12);
    for (const code of codes) expect(code).toMatch(/^[a-z0-9]{4}-[a-z0-9]{4}$/);
    // Faqat xesh saqlanadi
    const stored = await prisma.mfaRecoveryCode.findMany({ where: { userId: staff.userId } });
    expect(stored.some((s) => codes.includes(s.codeHash))).toBe(false);
    expect(
      (
        await http({ method: 'GET', url: '/auth/mfa/recovery-codes', headers: bearer(staff.at) })
      ).json(),
    ).toMatchObject({ remaining: 12, total: 12, generatedAt: expect.any(String) });

    // Yangi sessiya: TOTP o'rniga zaxira kod (registr/chiziqcha e'tiborsiz)
    const login = await fx.phoneLogin(phone);
    const refreshed = (
      await http({
        method: 'POST',
        url: '/auth/refresh',
        payload: { refreshToken: login.tokens.refreshToken },
      })
    ).json();
    const pendingAt = refreshed.tokens.accessToken as string;
    expect(
      (await http({ method: 'GET', url: '/admin/me', headers: bearer(pendingAt) })).statusCode,
    ).toBe(403);
    const used = await http({
      method: 'POST',
      url: '/auth/mfa/verify',
      headers: bearer(pendingAt),
      payload: { code: codes[0]!.toUpperCase().replace('-', ' ') },
    });
    expect(used.statusCode).toBe(200);
    const at = used.json().tokens.accessToken as string;
    expect((await http({ method: 'GET', url: '/admin/me', headers: bearer(at) })).statusCode).toBe(
      200,
    );
    expect(
      (await http({ method: 'GET', url: '/auth/mfa/recovery-codes', headers: bearer(at) })).json()
        .remaining,
    ).toBe(11);
    const audit = await prisma.auditLog.findFirst({
      where: { action: 'auth.mfa.recovery_used', actorUserId: staff.userId },
    });
    expect(audit?.meta).toMatchObject({ context: 'login', remaining: 11 });
    const note = await prisma.notification.findFirst({
      where: { userId: staff.userId, titleKey: 'notifications.security.mfa_recovery_code_used' },
      include: { deliveries: true },
    });
    expect(note?.params).toMatchObject({ remaining: 11 });
    expect(note?.deliveries.map((d) => d.channel).sort()).toEqual(['email', 'in_app']);

    // Bir martalik: qayta ishlatib bo'lmaydi
    await flushRedis();
    const login2 = await fx.phoneLogin(phone);
    const at2 = (
      await http({
        method: 'POST',
        url: '/auth/refresh',
        payload: { refreshToken: login2.tokens.refreshToken },
      })
    ).json().tokens.accessToken as string;
    const reuse = await http({
      method: 'POST',
      url: '/auth/mfa/verify',
      headers: bearer(at2),
      payload: { code: codes[0] },
    });
    expect(reuse.statusCode).toBe(400);
    expect(reuse.json().code).toBe('MFA_INVALID_CODE');

    // Step-up ham zaxira kod bilan (audit konteksti step_up)
    const su = await http({
      method: 'POST',
      url: '/auth/step-up',
      headers: bearer(at),
      payload: { method: 'totp', code: codes[1] },
    });
    expect(su.statusCode).toBe(200);
    expect(
      await prisma.auditLog.count({
        where: { action: 'auth.mfa.recovery_used', actorUserId: staff.userId },
      }),
    ).toBe(2);

    // Qayta yaratish: eski kodlar bekor, xabar yuboriladi
    const regen = await http({
      method: 'POST',
      url: '/auth/mfa/recovery-codes',
      headers: bearer(at),
    });
    expect(regen.statusCode).toBe(200);
    expect(regen.json().recoveryCodes.some((x: string) => codes.includes(x))).toBe(false);
    await flushRedis();
    const old = await http({
      method: 'POST',
      url: '/auth/mfa/verify',
      headers: bearer(at2),
      payload: { code: codes[5] },
    });
    expect(old.json().code).toBe('MFA_INVALID_CODE');
    expect(
      await prisma.notification.count({
        where: {
          userId: staff.userId,
          titleKey: 'notifications.security.mfa_recovery_codes_regenerated',
        },
      }),
    ).toBe(2);
    expect(
      await prisma.auditLog.count({
        where: { action: 'auth.mfa.recovery_codes', actorUserId: staff.userId },
      }),
    ).toBe(2);

    // Admin: qolgan kodlar soni (kodlarsiz)
    const viewer = await fx.staff('+998903503502', 'users.read');
    const detail = await http({
      method: 'GET',
      url: `/admin/users/${staff.userId}`,
      headers: bearer(viewer.at),
    });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().mfa).toMatchObject({
      enabled: true,
      recoveryCodesRemaining: 12,
      recoveryCodesGeneratedAt: expect.any(String),
    });
    expect(JSON.stringify(detail.json())).not.toContain(regen.json().recoveryCodes[0]);
    const listener = await http({
      method: 'GET',
      url: `/admin/users/${a.id}`,
      headers: bearer(viewer.at),
    });
    expect(listener.json().mfa).toEqual({
      enabled: false,
      recoveryCodesRemaining: null,
      recoveryCodesGeneratedAt: null,
    });
    // Tinglovchi boshqa foydalanuvchi holatini ko'ra olmaydi
    expect(
      (await http({ method: 'GET', url: `/admin/users/${staff.userId}`, headers: a.headers }))
        .statusCode,
    ).toBe(403);
    await setSetting(app, 'mfa_recovery_code_count', 10);
  });

  it("zaxira kodlar: noto'g'ri urinishlar rate limit bilan cheklanadi", async () => {
    await flushRedis();
    const phone = '+998903503503';
    const staff = await fx.staff(phone, 'users.read');
    await flushRedis();
    const login = await fx.phoneLogin(phone);
    const at = (
      await http({
        method: 'POST',
        url: '/auth/refresh',
        payload: { refreshToken: login.tokens.refreshToken },
      })
    ).json().tokens.accessToken as string;
    const results: number[] = [];
    for (let i = 0; i < 11; i++)
      results.push(
        (
          await http({
            method: 'POST',
            url: '/auth/mfa/verify',
            headers: bearer(at),
            payload: { code: `zzzz-${String(1000 + i)}` },
          })
        ).statusCode,
      );
    expect(results.slice(0, 10).every((s) => s === 400)).toBe(true);
    expect(results[10]).toBe(429);
    // To'g'ri TOTP ham bloklangan oynada rad etiladi
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/mfa/verify',
          headers: bearer(at),
          payload: { code: nextTotp(staff.secret) },
        })
      ).statusCode,
    ).toBe(429);
    await flushRedis();
  });

  // ------------------------------------------------------------------ Murojaat ilovalari

  it("murojaat ilovalari: chegaralar settings'dan, PDF qabul qilinadi, magic bytes mos kelmasa rad", async () => {
    await flushRedis();
    const storage = app.get(StorageService);
    const objects = new Map<string, Uint8Array>();
    const removed: string[] = [];
    const origHead = storage.head.bind(storage);
    const origRead = storage.readHead.bind(storage);
    const origRemove = storage.remove.bind(storage);
    storage.head = async (bucket, key) =>
      objects.has(`${bucket}/${key}`) ? { size: objects.get(`${bucket}/${key}`)!.length } : null;
    storage.readHead = async (bucket, key, n) =>
      objects.get(`${bucket}/${key}`)?.slice(0, n) ?? null;
    storage.remove = async (bucket, key) => void removed.push(`${bucket}/${key}`);
    const bucket = app.get(AppConfig).get('S3_BUCKET_PRIVATE_LOCAL');
    const upload = async (u: TestUser, filename: string, contentType: string, body: Buffer) => {
      const t = await http({
        method: 'POST',
        url: '/support/attachments',
        headers: u.headers,
        payload: { filename, contentType, sizeBytes: body.length },
      });
      if (t.statusCode !== 201) return { ticket: t, complete: null };
      const asset = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: t.json().assetId } });
      objects.set(`${bucket}/${asset.storageKey}`, Uint8Array.from(body));
      const complete = await http({
        method: 'POST',
        url: `/media/uploads/${asset.id}/complete`,
        headers: u.headers,
        payload: {},
      });
      return { ticket: t, complete, assetId: asset.id, key: `${bucket}/${asset.storageKey}` };
    };
    try {
      expect(
        (await http({ method: 'GET', url: '/support/limits', headers: a.headers })).json(),
      ).toEqual({
        maxBytes: 10 * 1024 * 1024,
        maxCount: 5,
        types: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
      });
      const pdf = Buffer.concat([Buffer.from('%PDF-1.7\n%âãÏÓ\n'), Buffer.alloc(2000, 0x20)]);
      const okPdf = await upload(a, 'chek.pdf', 'application/pdf', pdf);
      expect(okPdf.complete!.statusCode).toBe(201);
      expect(okPdf.complete!.json()).toMatchObject({ status: 'uploaded' });

      // Soxta PDF (aslida exe) — rad, obyekt o'chiriladi, asset `failed`
      const exe = Buffer.concat([Buffer.from('MZ\x90\x00\x03'), Buffer.alloc(500)]);
      const fake = await upload(a, 'chek.pdf', 'application/pdf', exe);
      expect(fake.complete!.statusCode).toBe(400);
      expect(fake.complete!.json().code).toBe('UPLOAD_TYPE_MISMATCH');
      expect(removed).toContain(fake.key);
      expect(
        (await prisma.mediaAsset.findUniqueOrThrow({ where: { id: fake.assetId } })).status,
      ).toBe('failed');
      // PNG deb e'lon qilingan PDF ham rad
      expect((await upload(a, 'x.png', 'image/png', pdf)).complete!.json().code).toBe(
        'UPLOAD_TYPE_MISMATCH',
      );
      // Rad etilgan fayl murojaatga biriktirilmaydi
      const payload = {
        subject: 'Chek ilova',
        category: 'payment',
        body: "Chekni yubordim, ko'ring",
        attachmentAssetIds: [fake.assetId],
      };
      expect(
        (
          await http({ method: 'POST', url: '/support/tickets', headers: a.headers, payload })
        ).json().code,
      ).toBe('ATTACHMENT_INVALID');
      const t = await http({
        method: 'POST',
        url: '/support/tickets',
        headers: a.headers,
        payload: { ...payload, attachmentAssetIds: [okPdf.assetId] },
      });
      expect(t.statusCode).toBe(201);
      expect(t.json().messages[0].attachments).toEqual([
        { id: okPdf.assetId, filename: 'chek.pdf', contentType: 'application/pdf' },
      ]);

      // Sozlama: faqat rasmlar, 1 KB, 1 ta ilova
      await setSetting(app, 'support_attachment_limits', {
        maxBytes: 1024,
        maxCount: 1,
        types: ['image/png'],
      });
      expect(
        (await http({ method: 'GET', url: '/support/limits', headers: b.headers })).json(),
      ).toEqual({ maxBytes: 1024, maxCount: 1, types: ['image/png'] });
      const noPdf = await upload(b, 'a.pdf', 'application/pdf', pdf);
      expect(noPdf.ticket.json()).toMatchObject({
        code: 'ATTACHMENT_TYPE_NOT_ALLOWED',
        details: { allowed: ['image/png'] },
      });
      const big = await upload(
        b,
        'a.png',
        'image/png',
        Buffer.concat([
          Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
          Buffer.alloc(2000),
        ]),
      );
      expect(big.ticket.json()).toMatchObject({
        code: 'ATTACHMENT_TOO_LARGE',
        details: { maxBytes: 1024 },
      });
      const png = Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        Buffer.alloc(100),
      ]);
      const p1 = await upload(b, 'a.png', 'image/png', png);
      const p2 = await upload(b, 'b.png', 'image/png', png);
      expect(p1.complete!.statusCode).toBe(201);
      const two = await http({
        method: 'POST',
        url: '/support/tickets',
        headers: b.headers,
        payload: {
          subject: 'Ikki rasm',
          category: 'technical',
          body: 'Ikki rasm ilova qildim',
          attachmentAssetIds: [p1.assetId, p2.assetId],
        },
      });
      expect(two.json()).toMatchObject({ code: 'ATTACHMENTS_TOO_MANY', details: { maxCount: 1 } });
      // Noto'g'ri sozlama (yuqori chegaradan katta) qabul qilinmaydi
      await expect(
        setSetting(app, 'support_attachment_limits', {
          maxBytes: 500 * 1024 * 1024,
          maxCount: 1,
          types: ['image/png'],
        }),
      ).rejects.toThrow();
    } finally {
      storage.head = origHead;
      storage.readHead = origRead;
      storage.remove = origRemove;
      await setSetting(app, 'support_attachment_limits', {
        maxBytes: 10 * 1024 * 1024,
        maxCount: 5,
        types: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
      });
    }
  });
});
