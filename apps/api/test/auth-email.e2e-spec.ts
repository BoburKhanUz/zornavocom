import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import { createSign, generateKeyPairSync } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { MailerService } from '../src/auth/mail/mailer.service';
import { AppleVerifier } from '../src/auth/strategies/apple.verifier';
import { sha256Hex } from '../src/common/security/crypto.util';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  bootApp,
  flushRedis,
  injector,
  lastMailToken,
  lastOtp,
  resetDb,
  verifyEmail,
  type Inject,
} from './utils';

const PASSWORD = 'Str0ngPassw0rd!';
const bearer = (t: string) => ({ authorization: `Bearer ${t}` });

/** Sinov Apple kaliti: AppleVerifier.fetchFn shu JWKS'ni qaytaradi. */
const appleKeys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const APPLE_KID = 'test-kid-1';
function appleToken(
  claims: Record<string, unknown>,
  opts: { kid?: string; key?: typeof appleKeys.privateKey } = {},
) {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid: opts.kid ?? APPLE_KID })).toString(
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
    .sign(opts.key ?? appleKeys.privateKey)
    .toString('base64url');
  return `${header}.${payload}.${sig}`;
}

describe('Auth e2e: email tasdiqlash, parol, email almashtirish, Apple, sessiyalar', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let prisma: PrismaService;
  let ipSeq = 10;
  /** Har test o'z IP'sidan (IP bo'yicha soatlik cheklovlar bir-biriga ta'sir qilmasin). */
  const ip = () => `10.77.0.${ipSeq++}`;

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    prisma = app.get(PrismaService);
    await resetDb(prisma);
    const jwk = {
      ...appleKeys.publicKey.export({ format: 'jwk' }),
      kid: APPLE_KID,
      alg: 'RS256',
      use: 'sig',
    };
    app.get(AppleVerifier).fetchFn = (async () =>
      new Response(JSON.stringify({ keys: [jwk] }), { status: 200 })) as typeof fetch;
  });

  after(async () => {
    await app.close();
  });

  async function register(email: string, remoteAddress = ip()) {
    const res = await http({
      method: 'POST',
      url: '/auth/email/register',
      payload: { email, password: PASSWORD, displayName: 'Test' },
      remoteAddress,
    });
    expect(res.statusCode).toBe(202);
  }
  const login = (email: string, password = PASSWORD, headers: Record<string, string> = {}) =>
    http({
      method: 'POST',
      url: '/auth/email/login',
      payload: { email, password },
      headers,
      remoteAddress: ip(),
    });

  it("ro'yxatdan o'tish → tasdiqlanmagan kirish rad → havola → kirish; token bir martalik", async () => {
    const email = 'verify@example.com';
    await register(email);
    const denied = await login(email);
    expect(denied.statusCode).toBe(403);
    expect(denied.json().code).toBe('EMAIL_NOT_VERIFIED');
    // Noto'g'ri parol — tasdiqlanmagan holat oshkor qilinmaydi.
    expect((await login(email, 'wrong-password')).json().code).toBe('INVALID_CREDENTIALS');

    const mail = app.get(MailerService).lastTo(email, 'email_verify');
    expect(mail?.params.link).toMatch(/^http:\/\/localhost:3000\/verify-email#token=[^?&]+$/);
    const token = lastMailToken(app, email);
    const ok = await http({ method: 'POST', url: '/auth/email/verify', payload: { token } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({ status: 'verified', email });
    const reuse = await http({ method: 'POST', url: '/auth/email/verify', payload: { token } });
    expect(reuse.statusCode).toBe(400);
    expect(reuse.json().code).toBe('INVALID_EMAIL_TOKEN');
    expect(
      (await http({ method: 'POST', url: '/auth/email/verify', payload: { token: 'short' } }))
        .statusCode,
    ).toBe(400);

    const res = await login(email);
    expect(res.statusCode).toBe(200);
    const user = await prisma.user.findFirstOrThrow({ where: { email } });
    expect(user.emailVerifiedAt).not.toBeNull();
  });

  it('qayta yuborish: bir xil javob, cooldown, IP cheklovi', async () => {
    const email = 'resend@example.com';
    const addr = ip();
    await register(email, addr);
    const first = lastMailToken(app, email);
    const known = await http({
      method: 'POST',
      url: '/auth/email/verify/resend',
      payload: { email },
      remoteAddress: addr,
    });
    const unknown = await http({
      method: 'POST',
      url: '/auth/email/verify/resend',
      payload: { email: 'nobody@example.com' },
      remoteAddress: addr,
    });
    expect(known.statusCode).toBe(202);
    expect(known.json()).toEqual(unknown.json());
    // Cooldown ichida yangi xat yuborilmaydi — eski token amal qiladi.
    expect(lastMailToken(app, email)).toBe(first);
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/email/verify/resend',
          payload: { email: 'not-an-email' },
          remoteAddress: addr,
        })
      ).statusCode,
    ).toBe(400);
    // IP bo'yicha soatlik chegara (default 20).
    const flood = ip();
    let last = 0;
    for (let i = 0; i < 21; i++)
      last = (
        await http({
          method: 'POST',
          url: '/auth/email/verify/resend',
          payload: { email: `x${i}@example.com` },
          remoteAddress: flood,
        })
      ).statusCode;
    expect(last).toBe(429);
  });

  it('parolni tiklash: bir xil javob, bir martalik token, barcha sessiyalar bekor', async () => {
    const email = 'reset@example.com';
    await register(email);
    await verifyEmail(app, email);
    const s1 = (await login(email)).json();
    const s2 = (await login(email)).json();
    expect(s1.tokens.accessToken).toBeTruthy();

    const addr = ip();
    const known = await http({
      method: 'POST',
      url: '/auth/password/forgot',
      payload: { email },
      remoteAddress: addr,
    });
    const unknown = await http({
      method: 'POST',
      url: '/auth/password/forgot',
      payload: { email: 'ghost@example.com' },
      remoteAddress: addr,
    });
    expect(known.statusCode).toBe(202);
    expect(known.json()).toEqual(unknown.json());
    expect(app.get(MailerService).lastTo('ghost@example.com')).toBeUndefined();

    // SEC2-N07: tiklash tokeni query'da emas, fragmentda
    expect(app.get(MailerService).lastTo(email, 'password_reset')?.params.link).toMatch(
      /^http:\/\/localhost:3000\/reset-password#token=[^?&]+$/,
    );
    const token = lastMailToken(app, email, 'password_reset');
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/password/reset',
          payload: { token, password: 'short' },
        })
      ).statusCode,
    ).toBe(400);
    const reset = await http({
      method: 'POST',
      url: '/auth/password/reset',
      payload: { token, password: 'N3wPassw0rd!!' },
    });
    expect(reset.statusCode).toBe(204);
    const again = await http({
      method: 'POST',
      url: '/auth/password/reset',
      payload: { token, password: 'Other1Passw0rd' },
    });
    expect(again.json().code).toBe('INVALID_EMAIL_TOKEN');

    // Eski sessiyalar: access ham, refresh ham rad.
    expect(
      (await http({ method: 'GET', url: '/me', headers: bearer(s1.tokens.accessToken) }))
        .statusCode,
    ).toBe(401);
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/refresh',
          payload: { refreshToken: s2.tokens.refreshToken },
        })
      ).statusCode,
    ).toBe(401);
    const revoked = await prisma.session.findMany({ where: { user: { email } } });
    expect(revoked.every((s) => s.revokeReason === 'password_changed')).toBe(true);
    expect((await login(email)).statusCode).toBe(401);
    expect((await login(email, 'N3wPassw0rd!!')).statusCode).toBe(200);
  });

  it('parolni almashtirish: joriy parol talab, boshqa sessiyalar bekor', async () => {
    const email = 'change-pass@example.com';
    await register(email);
    await verifyEmail(app, email);
    const a = (await login(email)).json();
    const b = (await login(email)).json();
    const wrong = await http({
      method: 'POST',
      url: '/auth/password/change',
      headers: bearer(a.tokens.accessToken),
      payload: { currentPassword: 'nope', newPassword: 'N3wPassw0rd!!' },
    });
    expect(wrong.statusCode).toBe(401);
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/password/change',
          payload: { currentPassword: PASSWORD, newPassword: 'N3wPassw0rd!!' },
        })
      ).statusCode,
    ).toBe(401);
    const ok = await http({
      method: 'POST',
      url: '/auth/password/change',
      headers: bearer(a.tokens.accessToken),
      payload: { currentPassword: PASSWORD, newPassword: 'N3wPassw0rd!!' },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({ revoked: 1 });
    expect(
      (await http({ method: 'GET', url: '/me', headers: bearer(a.tokens.accessToken) })).statusCode,
    ).toBe(200);
    expect(
      (await http({ method: 'GET', url: '/me', headers: bearer(b.tokens.accessToken) })).statusCode,
    ).toBe(401);
  });

  it('email almashtirish: step-up, yangi manzilni tasdiqlash, eski manzilga xabar, band manzil', async () => {
    const email = 'old@example.com';
    await register(email);
    await verifyEmail(app, email);
    await register('taken@example.com');
    const s = (await login(email)).json();
    const h = bearer(s.tokens.accessToken);
    const noStepUp = await http({
      method: 'POST',
      url: '/auth/email/change',
      headers: h,
      payload: { newEmail: 'new@example.com' },
    });
    expect(noStepUp.statusCode).toBe(403);
    expect(noStepUp.json().code).toBe('STEP_UP_REQUIRED');
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/step-up',
          headers: h,
          payload: { method: 'password', password: PASSWORD },
        })
      ).statusCode,
    ).toBe(200);

    const taken = await http({
      method: 'POST',
      url: '/auth/email/change',
      headers: h,
      payload: { newEmail: 'taken@example.com' },
    });
    expect(taken.statusCode).toBe(202);
    expect(
      app.get(MailerService).lastTo('taken@example.com', 'email_change_verify'),
    ).toBeUndefined();

    const res = await http({
      method: 'POST',
      url: '/auth/email/change',
      headers: h,
      payload: { newEmail: 'New@Example.com' },
    });
    expect(res.statusCode).toBe(202);
    const token = lastMailToken(app, 'new@example.com', 'email_change_verify');
    // Boshqa maqsad tokeni (verify) bu yerda ishlamaydi.
    expect(
      (await http({ method: 'POST', url: '/auth/email/verify', payload: { token } })).json().code,
    ).toBe('INVALID_EMAIL_TOKEN');
    const confirm = await http({
      method: 'POST',
      url: '/auth/email/change/confirm',
      payload: { token },
    });
    expect(confirm.statusCode).toBe(200);
    expect(confirm.json()).toEqual({ status: 'verified', email: 'new@example.com' });
    expect(app.get(MailerService).lastTo(email, 'email_changed_notice')).toBeDefined();
    expect((await login(email)).statusCode).toBe(401);
    const me = (await login('new@example.com')).json();
    expect(me.user.email).toBe('new@example.com');
  });

  it("MFA_NOT_ENROLLED: omili yo'q foydalanuvchi /auth/mfa/verify", async () => {
    const phone = '+998903300001';
    await http({
      method: 'POST',
      url: '/auth/phone/request',
      payload: { phone },
      remoteAddress: ip(),
    });
    const s = (
      await http({
        method: 'POST',
        url: '/auth/phone/verify',
        payload: { phone, code: lastOtp(app, phone) },
      })
    ).json();
    const res = await http({
      method: 'POST',
      url: '/auth/mfa/verify',
      headers: bearer(s.tokens.accessToken),
      payload: { code: '123456' },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe('MFA_NOT_ENROLLED');
  });

  it("sessiyalar: ro'yxat, boshqalarini bekor qilish, hamma joydan chiqish", async () => {
    const email = 'sessions@example.com';
    await register(email);
    await verifyEmail(app, email);
    const a = (await login(email)).json();
    const b = (await login(email)).json();
    const c = (await login(email)).json();
    const list = await http({
      method: 'GET',
      url: '/auth/sessions',
      headers: bearer(a.tokens.accessToken),
    });
    expect(list.json()).toHaveLength(3);
    expect(list.json().filter((x: { current: boolean }) => x.current)).toHaveLength(1);
    const others = await http({
      method: 'DELETE',
      url: '/auth/sessions',
      headers: bearer(a.tokens.accessToken),
    });
    expect(others.json()).toEqual({ revoked: 2 });
    expect(
      (await http({ method: 'GET', url: '/me', headers: bearer(b.tokens.accessToken) })).statusCode,
    ).toBe(401);
    const d = (await login(email)).json();
    const all = await http({
      method: 'POST',
      url: '/auth/logout/all',
      headers: bearer(d.tokens.accessToken),
    });
    expect(all.statusCode).toBe(200);
    expect(all.json()).toEqual({ revoked: 2 });
    expect(
      (await http({ method: 'GET', url: '/me', headers: bearer(a.tokens.accessToken) })).statusCode,
    ).toBe(401);
    expect(
      (await http({ method: 'GET', url: '/me', headers: bearer(d.tokens.accessToken) })).statusCode,
    ).toBe(401);
    expect((await http({ method: 'POST', url: '/auth/logout/all' })).statusCode).toBe(401);
    void c;
  });

  it("Apple: imzo/aud/nonce tekshiruvi, yangi akkaunt, mavjud email bilan ACCOUNT_EXISTS, bog'lash", async () => {
    const nonce = 'raw-nonce-0123456789';
    const ok = await http({
      method: 'POST',
      url: '/auth/apple',
      payload: {
        identityToken: appleToken({
          sub: 'apple-1',
          email: 'relay@privaterelay.appleid.com',
          email_verified: 'true',
          is_private_email: 'true',
          nonce: sha256Hex(nonce),
        }),
        nonce,
        fullName: { givenName: 'Ali', familyName: 'Valiyev' },
      },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().isNewUser).toBe(true);
    expect(ok.json().user.displayName).toBe('Ali Valiyev');
    const again = await http({
      method: 'POST',
      url: '/auth/apple',
      payload: { identityToken: appleToken({ sub: 'apple-1' }) },
    });
    expect(again.json().isNewUser).toBe(false);
    expect(again.json().user.id).toBe(ok.json().user.id);

    const badAud = await http({
      method: 'POST',
      url: '/auth/apple',
      payload: { identityToken: appleToken({ sub: 'apple-2', aud: 'com.evil.app' }) },
    });
    expect(badAud.json().code).toBe('INVALID_APPLE_TOKEN');
    const badNonce = await http({
      method: 'POST',
      url: '/auth/apple',
      payload: { identityToken: appleToken({ sub: 'apple-2', nonce: 'other' }), nonce },
    });
    expect(badNonce.json().code).toBe('INVALID_APPLE_TOKEN');
    const expired = await http({
      method: 'POST',
      url: '/auth/apple',
      payload: { identityToken: appleToken({ sub: 'apple-2', exp: 1000 }) },
    });
    expect(expired.json().code).toBe('INVALID_APPLE_TOKEN');
    const forged = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/apple',
          payload: { identityToken: appleToken({ sub: 'apple-2' }, { key: forged }) },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (await http({ method: 'POST', url: '/auth/apple', payload: { identityToken: 'x' } }))
        .statusCode,
    ).toBe(400);

    // Tasdiqlangan email bilan mavjud akkaunt — avtomatik bog'lanmaydi.
    const email = 'apple-owner@example.com';
    await register(email);
    await verifyEmail(app, email);
    const conflict = await http({
      method: 'POST',
      url: '/auth/apple',
      payload: { identityToken: appleToken({ sub: 'apple-3', email, email_verified: true }) },
    });
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json().code).toBe('ACCOUNT_EXISTS');
    expect(conflict.json().details).toEqual({ methods: ['email'] });
    expect(
      await prisma.authIdentity.count({ where: { provider: 'apple', providerUserId: 'apple-3' } }),
    ).toBe(0);

    // Egasi kirib, step-up bilan bog'laydi; keyin Apple bilan kira oladi.
    const s = (await login(email)).json();
    const h = bearer(s.tokens.accessToken);
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/link/apple',
          headers: h,
          payload: { identityToken: appleToken({ sub: 'apple-3', email, email_verified: true }) },
        })
      ).statusCode,
    ).toBe(403);
    await http({
      method: 'POST',
      url: '/auth/step-up',
      headers: h,
      payload: { method: 'password', password: PASSWORD },
    });
    const linked = await http({
      method: 'POST',
      url: '/auth/link/apple',
      headers: h,
      payload: { identityToken: appleToken({ sub: 'apple-3', email, email_verified: true }) },
    });
    expect(linked.statusCode).toBe(200);
    expect(
      linked
        .json()
        .map((i: { provider: string }) => i.provider)
        .sort(),
    ).toEqual(['apple', 'email']);
    const viaApple = await http({
      method: 'POST',
      url: '/auth/apple',
      payload: { identityToken: appleToken({ sub: 'apple-3', email, email_verified: true }) },
    });
    expect(viaApple.json().user.id).toBe(s.user.id);
    // Boshqa akkauntga bog'langan Apple identifikatorini o'g'irlab bo'lmaydi (step-up qilgan bo'lsa ham).
    const phone = '+998903300002';
    await http({
      method: 'POST',
      url: '/auth/phone/request',
      payload: { phone },
      remoteAddress: ip(),
    });
    const other = (
      await http({
        method: 'POST',
        url: '/auth/phone/verify',
        payload: { phone, code: lastOtp(app, phone) },
      })
    ).json();
    const oh = bearer(other.tokens.accessToken);
    await flushRedis(); // telefon bo'yicha daqiqalik OTP cheklovi
    expect(
      (await http({ method: 'POST', url: '/auth/step-up/sms', headers: oh, remoteAddress: ip() }))
        .statusCode,
    ).toBe(200);
    expect(
      (
        await http({
          method: 'POST',
          url: '/auth/step-up',
          headers: oh,
          payload: { method: 'sms', code: lastOtp(app, phone) },
        })
      ).statusCode,
    ).toBe(200);
    const steal = await http({
      method: 'POST',
      url: '/auth/link/apple',
      headers: oh,
      payload: { identityToken: appleToken({ sub: 'apple-3' }) },
    });
    expect(steal.statusCode).toBe(409);
    expect(steal.json().code).toBe('IDENTITY_IN_USE');
  });
});
