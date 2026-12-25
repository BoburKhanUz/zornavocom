/**
 * "Faqat akkaunt bilan" (`guest_access_web` / `guest_access_mobile`): web va mobil doiralari alohida.
 * Yopiq doirada mehmon `@Public()` katalog/qidiruv/chart/pleylist/presale/ijtimoiy marshrutlariga `401 LOGIN_REQUIRED`
 * oladi; doira `X-Client-Platform` dan (yo'q — web). Kirgan foydalanuvchi, auth, huquqiy hujjatlar, health,
 * ochiq sozlamalar, bayroqlar, ilova versiyasi va webhook'lar ta'sirlanmaydi. O'zgartirish — to'rt ko'z orqali.
 */
import { after, before, beforeEach, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { SettingsService } from '../src/settings/settings.service';
import { AdminFixture, bearer, ipFor } from './admin-helpers';
import { makeCatalog, makeUser, type CatalogFixture, type TestUser } from './listener-fixtures';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

const WEB = { 'x-client-platform': 'web' };
const IOS = { 'x-client-platform': 'ios' };
const ANDROID = { 'x-client-platform': 'android' };

describe('Mehmonlarga kirish (guest_access_web / guest_access_mobile)', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let fx: AdminFixture;
  let cat: CatalogFixture;
  let user: TestUser;

  const set = async (web: boolean, mobile: boolean) => {
    await app.get(SettingsService).set('guest_access_web', web);
    await app.get(SettingsService).set('guest_access_mobile', mobile);
  };

  /** Mehmonlarga yopiladigan ochiq marshrutlar namunasi (har modul). */
  const gated = () => [
    '/home',
    `/tracks/${cat.trackIds[0]}`,
    `/albums/${cat.albumId}`,
    `/artists/${cat.artistId}`,
    '/search?q=artist',
    '/charts/weekly',
    `/tracks/${cat.trackIds[0]}/comments`,
    '/presales/config',
    '/billing/plans',
  ];

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    fx = new AdminFixture(app, http);
    await resetDb(fx.prisma);
    cat = await makeCatalog(app, 2);
    user = await makeUser(app);
  });

  beforeEach(async () => {
    await set(true, true);
  });

  after(async () => {
    await set(true, true);
    await app.close();
  });

  it('standart: ikkala doira ochiq; /settings/public yangi kalitlarni beradi', async () => {
    const s = await http({ method: 'GET', url: '/settings/public' });
    expect(s.statusCode).toBe(200);
    expect(s.json()).toMatchObject({ guest_access_web: true, guest_access_mobile: true });
    for (const url of gated()) {
      const r = await http({ method: 'GET', url });
      expect({ url, code: r.json()?.code }).not.toEqual({ url, code: 'LOGIN_REQUIRED' });
    }
  });

  it('web yopiq: sarlavhasiz/`web` mehmon — 401 LOGIN_REQUIRED; ios/android ochiq; kirgan — 200', async () => {
    await set(false, true);
    expect((await http({ method: 'GET', url: '/settings/public' })).json()).toMatchObject({
      guest_access_web: false,
      guest_access_mobile: true,
    });
    for (const url of gated()) {
      for (const headers of [{}, WEB, { 'x-client-platform': 'nonsense' }]) {
        const r = await http({ method: 'GET', url, headers });
        expect({ url, status: r.statusCode }).toEqual({ url, status: 401 });
        expect(r.json()).toMatchObject({ statusCode: 401, code: 'LOGIN_REQUIRED' });
        expect(typeof r.json().message).toBe('string');
      }
      for (const headers of [IOS, ANDROID]) {
        const r = await http({ method: 'GET', url, headers });
        expect({ url, code: r.json()?.code }).not.toEqual({ url, code: 'LOGIN_REQUIRED' });
      }
    }
    // Kirgan foydalanuvchi (web ham) — odatdagidek.
    const t = await http({
      method: 'GET',
      url: `/tracks/${cat.trackIds[0]}`,
      headers: { ...user.headers, ...WEB },
    });
    expect(t.statusCode).toBe(200);
    expect((await http({ method: 'GET', url: '/home', headers: user.headers })).statusCode).toBe(
      200,
    );
    // Yaroqsiz token = mehmon.
    expect(
      (
        await http({ method: 'GET', url: '/home', headers: { authorization: 'Bearer nope' } })
      ).json().code,
    ).toBe('LOGIN_REQUIRED');
  });

  it('mobil yopiq: ios/android mehmon — 401; web ochiq; kirgan mobil — 200', async () => {
    await set(true, false);
    for (const url of gated()) {
      for (const headers of [IOS, ANDROID]) {
        const r = await http({ method: 'GET', url, headers });
        expect({ url, status: r.statusCode, code: r.json().code }).toEqual({
          url,
          status: 401,
          code: 'LOGIN_REQUIRED',
        });
      }
      const w = await http({ method: 'GET', url });
      expect({ url, code: w.json()?.code }).not.toEqual({ url, code: 'LOGIN_REQUIRED' });
    }
    expect(
      (
        await http({
          method: 'GET',
          url: `/albums/${cat.albumId}`,
          headers: { ...user.headers, ...IOS },
        })
      ).statusCode,
    ).toBe(200);
  });

  it("ikkala doira yopiq: auth, huquqiy, health, sozlamalar, bayroqlar, ilova versiyasi va webhook'lar ochiq", async () => {
    await set(false, false);
    for (const headers of [{}, IOS, ANDROID]) {
      expect((await http({ method: 'GET', url: '/settings/public', headers })).statusCode).toBe(
        200,
      );
      expect((await http({ method: 'GET', url: '/flags', headers })).statusCode).toBe(200);
      expect(
        (await http({ method: 'GET', url: '/app-version?platform=ios&version=1.0.0', headers }))
          .statusCode,
      ).toBe(200);
      expect((await http({ method: 'GET', url: '/health/live', headers })).json()?.code).not.toBe(
        'LOGIN_REQUIRED',
      );
      const legal = await http({
        method: 'GET',
        url: '/legal/documents/terms?locale=uz-Latn',
        headers,
      });
      expect(legal.json()?.code).not.toBe('LOGIN_REQUIRED');
    }
    // Kirish: OTP so'rash va tasdiqlash (mobil sarlavha bilan) — ishlaydi.
    const phone = '+998903300701';
    await flushRedis();
    const otp = await http({
      method: 'POST',
      url: '/auth/phone/request',
      headers: IOS,
      payload: { phone },
      remoteAddress: ipFor(phone),
    });
    expect(otp.statusCode).toBe(200);
    // Webhook'lar (imzo yo'q — o'z xatosi, lekin LOGIN_REQUIRED emas).
    for (const url of [
      '/billing/webhooks/payme',
      '/webhooks/sms/onlinegroup',
      '/presales/store/apple/notifications',
      '/presales/store/google/rtdn',
    ]) {
      const r = await http({ method: 'POST', url, payload: {} });
      expect({ url, code: r.json()?.code }).not.toEqual({ url, code: 'LOGIN_REQUIRED' });
    }
    // Kirgan foydalanuvchi ikkala doirada ham.
    expect(
      (await http({ method: 'GET', url: '/home', headers: { ...user.headers, ...WEB } }))
        .statusCode,
    ).toBe(200);
    expect(
      (await http({ method: 'GET', url: '/home', headers: { ...user.headers, ...ANDROID } }))
        .statusCode,
    ).toBe(200);
  });

  it('CORS: X-Client-Platform sarlavhasiga ruxsat', async () => {
    const r = await app.inject({
      method: 'OPTIONS',
      url: '/home',
      headers: {
        origin: 'http://localhost:3000',
        'access-control-request-method': 'GET',
        'access-control-request-headers': 'x-client-platform',
      },
    });
    expect(String(r.headers['access-control-allow-headers']).toLowerCase()).toContain(
      'x-client-platform',
    );
  });

  it("o'zgartirish to'rt ko'z orqali (202 → boshqa admin tasdiqlaydi)", async () => {
    const a1 = await fx.staff('+998903300801', 'settings.manage');
    const a2 = await fx.staff('+998903300802', 'settings.manage');
    const req = await http({
      method: 'PUT',
      url: '/admin/settings/guest_access_mobile',
      headers: bearer(a1.at),
      payload: { value: false, reason: "do'kon" },
    });
    expect(req.statusCode).toBe(202);
    const ar = req.json().approvalRequest;
    expect(ar).toMatchObject({
      action: 'settings.update',
      entityId: 'guest_access_mobile',
      status: 'pending',
      payload: { value: false },
    });
    expect(
      (await http({ method: 'GET', url: '/settings/public' })).json().guest_access_mobile,
    ).toBe(true);
    const ok = await http({
      method: 'POST',
      url: `/admin/approval-requests/${ar.id}/approve`,
      headers: bearer(a2.at),
    });
    expect(ok.json()).toMatchObject({ status: 'executed' });
    expect(
      (await http({ method: 'GET', url: '/settings/public' })).json().guest_access_mobile,
    ).toBe(false);
    expect((await http({ method: 'GET', url: '/home', headers: IOS })).json().code).toBe(
      'LOGIN_REQUIRED',
    );
    expect((await http({ method: 'GET', url: '/home', headers: WEB })).statusCode).toBe(200);
    // Noto'g'ri qiymat — so'rov bosqichida rad.
    expect(
      (
        await http({
          method: 'PUT',
          url: '/admin/settings/guest_access_web',
          headers: bearer(a1.at),
          payload: { value: 'yes' },
        })
      ).json().code,
    ).toBe('INVALID_SETTING_VALUE');
  });
});
