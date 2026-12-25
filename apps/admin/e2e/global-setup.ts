import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { authenticator } from 'otplib';
import { API_URL, PW, apiEnv } from './env.mjs';

const apiDir = path.resolve(import.meta.dirname, '../../api');
export const STATE_FILE = path.resolve(import.meta.dirname, '.state.json');
const totpAt = (secret: string, offsetSec: number) =>
  authenticator.clone({ epoch: Date.now() + offsetSec * 1000 }).generate(secret);

async function call<T>(method: string, url: string, body?: unknown, token?: string): Promise<T> {
  const r = await fetch(`${API_URL}${url}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${url} → ${r.status} ${text}`);
  return (text ? JSON.parse(text) : undefined) as T;
}

/**
 * Bazani tayyorlaydi (migratsiya + seed + fixture) va super admin orqali moderatorga 2FA enrolment tokeni
 * beradi (haqiqiy API: email login → birinchi xodim TOTP → step-up → POST /admin/users/:id/mfa-enrolment-token).
 * Migratsiya/seed webServer'lardan oldin `e2e/prepare.ts` da bajariladi.
 */
export default async function globalSetup() {
  const env = { ...process.env, ...apiEnv() };
  const fx = JSON.parse(
    execFileSync('pnpm', ['exec', 'ts-node', '--transpile-only', 'test/pw-fixture.ts'], {
      cwd: apiDir,
      env,
      encoding: 'utf8',
    })
      .trim()
      .split('\n')
      .pop()!,
  );

  type Tokens = { tokens: { accessToken: string } };
  const login = await call<Tokens>('POST', '/auth/email/login', {
    email: PW.superEmail,
    password: PW.superPassword,
  });
  let at = login.tokens.accessToken;
  // Super admin TOTP kaliti oldingi ishga tushirishdan (state fayl) — bo'lmasa birinchi xodim sifatida sozlanadi
  const prev = existsSync(STATE_FILE)
    ? (JSON.parse(readFileSync(STATE_FILE, 'utf8')) as { superSecret?: string })
    : {};
  let secret = prev.superSecret ?? '';
  if (!secret) {
    // Bootstrap: token talab qilinmaydi, lekin yangi parol bilan step-up kerak
    await call('POST', '/auth/step-up', { method: 'password', password: PW.superPassword }, at);
    const setup = await call<{ secret: string }>('POST', '/auth/mfa/totp/setup', {}, at);
    secret = setup.secret;
    await call('POST', '/auth/mfa/totp/confirm', { code: totpAt(secret, -30) }, at);
  }
  const v = await call<Tokens>('POST', '/auth/mfa/verify', { code: totpAt(secret, 0) }, at);
  at = v.tokens.accessToken;
  const issued = await call<{ token: string }>(
    'POST',
    `/admin/users/${fx.moderator.userId}/mfa-enrolment-token`,
    {},
    at,
  );
  writeFileSync(
    STATE_FILE,
    JSON.stringify({ ...fx, enrolmentToken: issued.token, superSecret: secret }),
  );
}
