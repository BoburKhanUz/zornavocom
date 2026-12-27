/**
 * Kirish usullarini bog'lash/uzish (W23): telefon ↔ email/Google/Apple/Telegram, step-up (shu jumladan faqat
 * ijtimoiy usulli foydalanuvchi uchun provayder orqali), oxirgi tasdiqlangan usul himoyasi, IDOR, IDENTITY_IN_USE
 * akkauntni oshkor qilmasligi, email faqat tasdiqlangandan keyin faol bo'lishi, cheklovlar.
 */
import { after, before, beforeEach, describe, it } from 'node:test';
import { createHash, createHmac, createSign, generateKeyPairSync } from 'node:crypto';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppleVerifier } from '../src/auth/strategies/apple.verifier';
import { GoogleVerifier, type GoogleProfile } from '../src/auth/strategies/google.verifier';
import { Errors } from '../src/common/errors/app-exception';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  bootApp,
  flushRedis,
  injector,
  lastMailToken,
  lastOtp,
  resetDb,
  type Inject,
} from './utils';

const BOT = '123456:TEST-BOT-TOKEN';
const PASSWORD = 'Str0ngPassw0rd!';
const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
const ipFor = (phone: string) => `10.66.${Number(phone.slice(-4, -2))}.${Number(phone.slice(-2))}`;

function telegramPayload(id: number, username?: string) {
  const data: Record<string, string | number> = {
    id,
    first_name: 'Tg',
    auth_date: Math.floor(Date.now() / 1000),
    ...(username ? { username } : {}),
  };
  const check = Object.keys(data)
    .sort()
    .map((k) => `${k}=${data[k]}`)
    .join('\n');
  return {
    ...data,
    hash: createHmac('sha256', createHash('sha256').update(BOT).digest())
      .update(check)
      .digest('hex'),
  };
}

const appleKeys = generateKeyPairSync('rsa', { modulusLength: 2048 });
function appleToken(claims: Record<string, unknown>) {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'w23-kid' })).toString(
    'base64url',
  );
  const payload = Buffer.from(
    JSON.stringify({
      iss: 'https://appleid.apple.com',
      aud: 'uz.zornavo.app',
      iat: now,
      exp: now + 600,
      ...claims,
    }),
  ).toString('base64url');
  const sig = createSign('RSA-SHA256')
    .update(`${header}.${payload}`)
    .sign(appleKeys.privateKey)
    .toString('base64url');
  return `${header}.${payload}.${sig}`;
}

/** Sinov Google tokenlari: `gtok:<sub>:<email>:<verified>:<nonce>` (haqiqiy imzo tekshiruvi google.verifier'da). */
const googleToken = (sub: string, email = `${sub}@gmail.com`, verified = true) =>
  `gtok:${sub}:${email}:${verified ? 1 : 0}:${Math.random().toString(36).slice(2)}`;

describe("Kirish usullarini bog'lash va uzish (W23)", () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    app.get(GoogleVerifier).verify = async (idToken: string): Promise<GoogleProfile> => {
      const [kind, sub, email, verified] = idToken.split(':');
      if (kind !== 'gtok')
        throw Errors.unauthorized("Google tokeni noto'g'ri", 'INVALID_GOOGLE_TOKEN');
      return { sub, email, emailVerified: verified === '1', name: 'G User', picture: null };
    };
    const jwk = {
      ...appleKeys.publicKey.export({ format: 'jwk' }),
      kid: 'w23-kid',
      alg: 'RS256',
      use: 'sig',
    };
    app.get(AppleVerifier).fetchFn = (async () =>
      new Response(JSON.stringify({ keys: [jwk] }), { status: 200 })) as typeof fetch;
  });

  after(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await flushRedis();
  });

  async function phoneLogin(phone: string) {
    const remoteAddress = ipFor(phone);
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/phone/request',
          payload: { phone },
          remoteAddress,
        })
      ).statusCode,
    ).toBe(200);
    const r = await http({
      method: 'POST',
      url: '/auth/phone/verify',
      payload: { phone, code: lastOtp(app, phone) },
      remoteAddress,
    });
    expect(r.statusCode).toBe(200);
    return r.json() as { user: { id: string }; tokens: { accessToken: string } };
  }

  async function smsStepUp(phone: string, at: string) {
    const remoteAddress = ipFor(phone);
    await flushRedis();
    expect(
      (await http({ method: 'POST', url: '/auth/step-up/sms', headers: bearer(at), remoteAddress }))
        .statusCode,
    ).toBe(200);
    const r = await http({
      method: 'POST',
      url: '/auth/step-up',
      headers: bearer(at),
      payload: { method: 'sms', code: lastOtp(app, phone) },
      remoteAddress,
    });
    expect(r.statusCode).toBe(200);
  }

  const identities = async (at: string) =>
    (await http({ method: 'GET', url: '/auth/identities', headers: bearer(at) })).json() as Array<
      Record<string, unknown>
    >;

  it("telefon foydalanuvchisi email bog'laydi: tasdiqlash xati, tasdiqlanguncha kirish yo'q va asosiy email emas", async () => {
    const phone = '+998903100101';
    const a = await phoneLogin(phone);
    const at = a.tokens.accessToken;
    // step-up'siz — rad
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/link/email',
          headers: bearer(at),
          payload: { email: 'w23a@example.com', password: PASSWORD },
        })
      ).json().code,
    ).toBe('STEP_UP_REQUIRED');
    await smsStepUp(phone, at);
    // validatsiya
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/link/email',
          headers: bearer(at),
          payload: { email: 'nope', password: PASSWORD },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/link/email',
          headers: bearer(at),
          payload: { email: 'w23a@example.com', password: 'short' },
        })
      ).statusCode,
    ).toBe(400);

    const linked = await http({
      method: 'POST',
      url: '/auth/link/email',
      headers: bearer(at),
      payload: { email: 'W23A@example.com', password: PASSWORD },
    });
    expect(linked.statusCode).toBe(200);
    const email = linked.json().find((i: { provider: string }) => i.provider === 'email');
    expect(email).toMatchObject({ verified: false, detail: expect.stringMatching(/\*/) });
    expect(linked.json().find((i: { provider: string }) => i.provider === 'phone')).toMatchObject({
      verified: true,
      detail: expect.stringMatching(/\*/),
    });
    // tasdiqlanmagan email akkauntning asosiy emaili emas, u bilan kirib bo'lmaydi
    expect((await prisma.user.findUniqueOrThrow({ where: { id: a.user.id } })).email).toBeNull();
    const denied = await http({
      method: 'POST',
      url: '/auth/email/login',
      payload: { email: 'w23a@example.com', password: PASSWORD },
      remoteAddress: '10.66.200.1',
    });
    expect(denied.json().code).toBe('EMAIL_NOT_VERIFIED');

    // Havola → faol
    const v = await http({
      method: 'POST',
      url: '/auth/email/verify',
      payload: { token: lastMailToken(app, 'w23a@example.com') },
    });
    expect(v.statusCode).toBe(200);
    const u = await prisma.user.findUniqueOrThrow({ where: { id: a.user.id } });
    expect(u.email).toBe('w23a@example.com');
    expect(u.emailVerifiedAt).not.toBeNull();
    expect((await identities(at)).find((i) => i.provider === 'email')).toMatchObject({
      verified: true,
    });
    const ok = await http({
      method: 'POST',
      url: '/auth/email/login',
      payload: { email: 'w23a@example.com', password: PASSWORD },
      remoteAddress: '10.66.200.2',
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().user.id).toBe(a.user.id);
    expect(
      await prisma.notification.count({
        where: { userId: a.user.id, titleKey: 'notifications.security.login_method_linked' },
      }),
    ).toBe(1);
  });

  it("Google bog'lash: tasdiqlanmagan email saqlanmaydi; boshqa akkauntdagi usul IDENTITY_IN_USE (akkaunt oshkor qilinmaydi); PROVIDER_ALREADY_LINKED", async () => {
    const pa = '+998903100201';
    const pb = '+998903100202';
    const a = await phoneLogin(pa);
    const b = await phoneLogin(pb);
    await smsStepUp(pa, a.tokens.accessToken);
    const r = await http({
      method: 'POST',
      url: '/auth/link/google',
      headers: bearer(a.tokens.accessToken),
      payload: { idToken: googleToken('g-w23-1', 'unverified@gmail.com', false) },
    });
    expect(r.statusCode).toBe(200);
    const g = r.json().find((i: { provider: string }) => i.provider === 'google');
    expect(g).toMatchObject({ verified: true, detail: null });
    expect(
      (
        await prisma.authIdentity.findFirstOrThrow({
          where: { provider: 'google', providerUserId: 'g-w23-1' },
        })
      ).email,
    ).toBeNull();
    // Endi shu Google bilan kirish — A akkaunti
    const login = await http({
      method: 'POST',
      url: '/auth/google',
      payload: { idToken: googleToken('g-w23-1') },
    });
    expect(login.json().user.id).toBe(a.user.id);

    await smsStepUp(pb, b.tokens.accessToken);
    const inUse = await http({
      method: 'POST',
      url: '/auth/link/google',
      headers: bearer(b.tokens.accessToken),
      payload: { idToken: googleToken('g-w23-1') },
    });
    expect(inUse.statusCode).toBe(409);
    expect(inUse.json().code).toBe('IDENTITY_IN_USE');
    expect(inUse.json().details).toBeUndefined();
    expect(JSON.stringify(inUse.json())).not.toContain(a.user.id);
    expect(JSON.stringify(inUse.json())).not.toContain(pa.slice(-4));

    const second = await http({
      method: 'POST',
      url: '/auth/link/google',
      headers: bearer(a.tokens.accessToken),
      payload: { idToken: googleToken('g-w23-2') },
    });
    expect(second.json().code).toBe('PROVIDER_ALREADY_LINKED');
    // Noto'g'ri token — login yo'li bilan bir xil xato
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/link/google',
          headers: bearer(a.tokens.accessToken),
          payload: { idToken: 'bad-token-xxxxxxxx' },
        })
      ).json().code,
    ).toBe('INVALID_GOOGLE_TOKEN');
  });

  it("faqat Google bilan kirgan foydalanuvchi: Google orqali step-up (bir martalik, faqat o'z identifikatori) → telefon bog'laydi", async () => {
    const login = (
      await http({
        method: 'POST',
        url: '/auth/google',
        payload: { idToken: googleToken('g-only-1', 'gonly@gmail.com') },
      })
    ).json();
    const at = login.tokens.accessToken as string;
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/link/phone/request',
          headers: bearer(at),
          payload: { phone: '+998903100301' },
        })
      ).json().code,
    ).toBe('STEP_UP_REQUIRED');
    // parol ham, telefon ham yo'q
    expect(
      (await http({ method: 'POST', url: '/auth/step-up/sms', headers: bearer(at) })).json().code,
    ).toBe('NO_PHONE');
    // Boshqa (bog'lanmagan) Google hisobi bilan — rad
    await http({
      method: 'POST',
      url: '/auth/google',
      payload: { idToken: googleToken('g-other-1', 'other@gmail.com') },
    });
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/step-up',
          headers: bearer(at),
          payload: { method: 'google', idToken: googleToken('g-other-1') },
        })
      ).json().code,
    ).toBe('INVALID_CREDENTIALS');
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/step-up',
          headers: bearer(at),
          payload: { method: 'google', idToken: googleToken('g-never-1') },
        })
      ).json().code,
    ).toBe('INVALID_CREDENTIALS');
    const tok = googleToken('g-only-1', 'gonly@gmail.com');
    const su = await http({
      method: 'POST',
      url: '/auth/step-up',
      headers: bearer(at),
      payload: { method: 'google', idToken: tok },
    });
    expect(su.statusCode).toBe(200);
    // Xuddi shu token qayta — rad
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/step-up',
          headers: bearer(at),
          payload: { method: 'google', idToken: tok },
        })
      ).json().code,
    ).toBe('INVALID_CREDENTIALS');

    const phone = '+998903100301';
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/link/phone/request',
          headers: bearer(at),
          payload: { phone },
          remoteAddress: ipFor(phone),
        })
      ).statusCode,
    ).toBe(200);
    const linked = await http({
      method: 'POST',
      url: '/auth/link/phone/verify',
      headers: bearer(at),
      payload: { phone, code: lastOtp(app, phone) },
    });
    expect(linked.statusCode).toBe(200);
    expect(
      linked
        .json()
        .map((i: { provider: string }) => i.provider)
        .sort(),
    ).toEqual(['google', 'phone']);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: login.user.id } })).phone).toBe(
      phone,
    );
    // Validatsiya: noto'g'ri raqam
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/link/phone/verify',
          headers: bearer(at),
          payload: { phone: '123', code: '000000' },
        })
      ).statusCode,
    ).toBe(400);
  });

  it('Telegram va Apple: faqat Telegram foydalanuvchisi Telegram bilan step-up qiladi; Apple private relay belgilanadi', async () => {
    const tgLogin = (
      await http({
        method: 'POST',
        url: '/auth/telegram',
        payload: telegramPayload(880001, 'w23user'),
      })
    ).json();
    const at = tgLogin.tokens.accessToken as string;
    expect((await identities(at))[0]).toMatchObject({
      provider: 'telegram',
      detail: '@w23user',
      verified: true,
    });
    // boshqa Telegram hisobi bilan — rad
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/step-up',
          headers: bearer(at),
          payload: { method: 'telegram', data: telegramPayload(880002) },
        })
      ).json().code,
    ).toBe('INVALID_CREDENTIALS');
    // soxta imzo
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/step-up',
          headers: bearer(at),
          payload: {
            method: 'telegram',
            data: { ...telegramPayload(880001), hash: 'f'.repeat(64) },
          },
        })
      ).json().code,
    ).toBe('INVALID_TELEGRAM_HASH');
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/step-up',
          headers: bearer(at),
          payload: { method: 'telegram', data: telegramPayload(880001) },
        })
      ).statusCode,
    ).toBe(200);

    const apple = await http({
      method: 'POST',
      url: '/auth/link/apple',
      headers: bearer(at),
      payload: {
        identityToken: appleToken({
          sub: 'apple-w23',
          email: 'abc@privaterelay.appleid.com',
          email_verified: 'true',
          is_private_email: 'true',
        }),
      },
    });
    expect(apple.statusCode).toBe(200);
    expect(apple.json().find((i: { provider: string }) => i.provider === 'apple')).toMatchObject({
      privateRelay: true,
      verified: true,
    });
    // Apple aud tekshiruvi login yo'li bilan bir xil
    const badAud = await http({
      method: 'POST',
      url: '/auth/link/apple',
      headers: bearer(at),
      payload: { identityToken: appleToken({ sub: 'apple-w23-x', aud: 'com.evil.app' }) },
    });
    expect(badAud.statusCode).toBe(401);
    // Apple orqali step-up
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/step-up',
          headers: bearer(at),
          payload: { method: 'apple', identityToken: appleToken({ sub: 'apple-w23' }) },
        })
      ).statusCode,
    ).toBe(200);
  });

  it("uzish: step-up, IDOR (404), oxirgi tasdiqlangan usul himoyasi, telefon tozalanadi, bildirishnoma, parallel so'rovlar", async () => {
    const phone = '+998903100501';
    const a = await phoneLogin(phone);
    const at = a.tokens.accessToken;
    const [phoneId] = (await identities(at)).map((i) => i.id as string);
    // step-up'siz — rad
    expect(
      (
        await http({ method: 'DELETE', url: `/auth/identities/${phoneId}`, headers: bearer(at) })
      ).json().code,
    ).toBe('STEP_UP_REQUIRED');
    await smsStepUp(phone, at);
    // yagona usul
    const last = await http({
      method: 'DELETE',
      url: `/auth/identities/${phoneId}`,
      headers: bearer(at),
    });
    expect(last.statusCode).toBe(400);
    expect(last.json().code).toBe('LAST_IDENTITY');
    // noto'g'ri id
    expect(
      (await http({ method: 'DELETE', url: '/auth/identities/not-a-uuid', headers: bearer(at) }))
        .statusCode,
    ).toBe(400);

    // Tasdiqlanmagan email qo'shildi — telefonni baribir uzib bo'lmaydi (qolgan yagona usul bilan kirib bo'lmaydi)
    await http({
      method: 'POST',
      url: '/auth/link/email',
      headers: bearer(at),
      payload: { email: 'w23unlink@example.com', password: PASSWORD },
    });
    expect(
      (
        await http({ method: 'DELETE', url: `/auth/identities/${phoneId}`, headers: bearer(at) })
      ).json().code,
    ).toBe('LAST_IDENTITY');
    // tasdiqlanmagan emailning o'zini uzish mumkin
    const emailId = (await identities(at)).find((i) => i.provider === 'email')!.id as string;
    expect(
      (await http({ method: 'DELETE', url: `/auth/identities/${emailId}`, headers: bearer(at) }))
        .statusCode,
    ).toBe(200);

    // IDOR: B ning identifikatori
    const pb = '+998903100502';
    const b = await phoneLogin(pb);
    const bId = (await identities(b.tokens.accessToken))[0].id as string;
    const idor = await http({
      method: 'DELETE',
      url: `/auth/identities/${bId}`,
      headers: bearer(at),
    });
    expect(idor.statusCode).toBe(404);
    expect(await prisma.authIdentity.count({ where: { id: bId } })).toBe(1);

    // Telegram + Google bog'lab, parallel ravishda ikkalasini va telefonni uzish — kamida bittasi qoladi
    await http({
      method: 'POST',
      url: '/auth/link/telegram',
      headers: bearer(at),
      payload: telegramPayload(880501),
    });
    await http({
      method: 'POST',
      url: '/auth/link/google',
      headers: bearer(at),
      payload: { idToken: googleToken('g-w23-5') },
    });
    const all = await identities(at);
    expect(all).toHaveLength(3);
    const results = await Promise.all(
      all.map((i) =>
        http({ method: 'DELETE', url: `/auth/identities/${i.id as string}`, headers: bearer(at) }),
      ),
    );
    expect(results.filter((r) => r.statusCode === 200)).toHaveLength(2);
    expect(results.filter((r) => r.json().code === 'LAST_IDENTITY')).toHaveLength(1);
    expect(await prisma.authIdentity.count({ where: { userId: a.user.id } })).toBe(1);

    // Telefon uzilgan bo'lsa — akkauntning telefoni tozalangan
    const left = await prisma.authIdentity.findFirstOrThrow({ where: { userId: a.user.id } });
    const u = await prisma.user.findUniqueOrThrow({ where: { id: a.user.id } });
    if (left.provider !== 'phone') expect(u.phone).toBeNull();
    expect(
      await prisma.notification.count({
        where: { userId: a.user.id, titleKey: 'notifications.security.login_method_unlinked' },
      }),
    ).toBe(3);
    expect(
      await prisma.auditLog.count({
        where: { actorUserId: a.user.id, action: 'auth.identity.unlink' },
      }),
    ).toBe(3);
  });

  it("cheklov: uzish endpointi IP bo'yicha throttle qilinadi", async () => {
    const phone = '+998903100601';
    const a = await phoneLogin(phone);
    await smsStepUp(phone, a.tokens.accessToken);
    const codes: number[] = [];
    for (let i = 0; i < 25; i++) {
      const r = await http({
        method: 'DELETE',
        url: '/auth/identities/00000000-0000-7000-8000-000000000000',
        headers: bearer(a.tokens.accessToken),
        remoteAddress: '10.66.250.1',
      });
      codes.push(r.statusCode);
    }
    expect(codes).toContain(404);
    expect(codes).toContain(429);
  });
});
