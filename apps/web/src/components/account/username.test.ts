import { VALIDATION_MESSAGES, usernamePath } from '@zornavo/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createHttpUsernamesApi } from '@/lib/api/usernames';
import type { HttpRequest } from '@/lib/api/social';
import { localUsernameState } from './username-section';

describe('username: mahalliy tekshiruv (tarmoqsiz)', () => {
  it("bo'sh yoki joriy nom — tekshirilmaydi; strukturaviy xato — kod; to'g'ri — server tekshiruvi (null)", () => {
    expect(localUsernameState('', null)).toEqual({ kind: 'idle' });
    expect(localUsernameState('  @Aziza ', 'aziza')).toEqual({ kind: 'idle' });
    expect(localUsernameState('ab', null)).toEqual({ kind: 'invalid', code: 'USERNAME_TOO_SHORT' });
    expect(localUsernameState('a..b', null)).toEqual({
      kind: 'invalid',
      code: 'USERNAME_CONSECUTIVE_SYMBOLS',
    });
    expect(localUsernameState('азиза', null)).toEqual({
      kind: 'invalid',
      code: 'USERNAME_INVALID_CHARS',
    });
    expect(localUsernameState('12345', null)).toEqual({
      kind: 'invalid',
      code: 'USERNAME_DIGITS_ONLY',
    });
    expect(localUsernameState('aziza.music', null)).toBeNull();
  });

  it("har bir validatsiya kodi 4 tilda tarjima qilingan (matn kodning o'zi emas)", () => {
    for (const loc of ['uz-Latn', 'uz-Cyrl', 'ru', 'en'] as const) {
      for (const code of [
        'USERNAME_TOO_SHORT',
        'USERNAME_INVALID_CHARS',
        'MFA_CODE_INVALID',
        'PHONE_INVALID',
      ] as const) {
        expect(VALIDATION_MESSAGES[loc][code]).toBeTruthy();
        expect(VALIDATION_MESSAGES[loc][code]).not.toBe(code);
      }
    }
    expect(usernamePath('@Aziza.Music')).toBe('/u/aziza.music');
  });
});

describe('username HTTP klienti', () => {
  it("to'g'ri yo'llar, metod va javob sxemasi", async () => {
    const calls: Array<{ path: string; method?: string; body?: unknown }> = [];
    const status = {
      username: 'aziza',
      changedAt: null,
      nextChangeAt: null,
      cooldownDays: 30,
      releaseDays: 14,
    };
    const request = vi.fn(
      async (
        path: string,
        opts?: { method?: string; body?: unknown; schema?: { parse(v: unknown): unknown } },
      ) => {
        calls.push({ path, method: opts?.method, body: opts?.body });
        const body = path.includes('availability')
          ? { username: 'aziza', available: true, reason: null, validationCode: null }
          : path.startsWith('/users/')
            ? {
                id: '11111111-1111-4111-8111-111111111111',
                displayName: 'A',
                avatarUrl: null,
                username: 'aziza',
                followerCount: 0,
                followingCount: 0,
                publicPlaylistCount: 0,
                isFollowing: false,
                isSelf: false,
                memberSince: '2026-01',
                redirected: true,
              }
            : status;
        return opts?.schema ? opts.schema.parse(body) : body;
      },
    ) as unknown as HttpRequest;
    const api = createHttpUsernamesApi(request);
    await api.status();
    expect((await api.check('A b&c')).available).toBe(true);
    await api.set('aziza');
    expect((await api.profile('Old.Name')).redirected).toBe(true);
    expect(calls).toEqual([
      { path: '/me/username', method: undefined, body: undefined },
      { path: '/me/username/availability?username=A%20b%26c', method: undefined, body: undefined },
      { path: '/me/username', method: 'PUT', body: { username: 'aziza' } },
      { path: '/users/by-username/old.name', method: undefined, body: undefined },
    ]);
  });
});

describe('username mock API', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('ZORNAVO_MOCKS_COMPILED', 'true');
    localStorage.clear();
  });

  it("band/rezerv nomlar, cooldown, eski nom yo'naltirishi — API bilan bir xil kodlar", async () => {
    const { createMockApi } = await import('@/lib/api/mock');
    const { MOCK_OTP_CODE } = await import('@/lib/api/mock/constants');
    const api = createMockApi({ latencyMs: 0 });
    await api.auth.requestPhoneOtp({ phone: '+998901234567' });
    await api.auth.verifyPhoneOtp({
      phone: '+998901234567',
      code: MOCK_OTP_CODE,
      displayName: 'Demo',
    });
    expect((await api.usernames.status()).username ?? null).toBeNull();
    expect(await api.usernames.check('Dilnoza')).toMatchObject({
      available: false,
      reason: 'taken',
    });
    expect(await api.usernames.check('admin')).toMatchObject({
      available: false,
      reason: 'reserved',
    });
    expect(await api.usernames.check('ab')).toMatchObject({
      available: false,
      reason: 'invalid',
      validationCode: 'USERNAME_TOO_SHORT',
    });
    await expect(api.usernames.set('dilnoza')).rejects.toMatchObject({ code: 'USERNAME_TAKEN' });
    await expect(api.usernames.set('zornavo.team')).rejects.toMatchObject({
      code: 'USERNAME_RESERVED',
    });
    await expect(api.usernames.set('a')).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ message: 'USERNAME_TOO_SHORT' }],
    });

    // Birinchi o'rnatish — cooldown'siz; keyingisi 30 kun bloklanadi.
    const first = await api.usernames.set('@Demo.User');
    expect(first).toMatchObject({ username: 'demo.user', nextChangeAt: expect.any(String) });
    expect((await api.me()).username).toBe('demo.user');
    await expect(api.usernames.set('demo.two')).rejects.toMatchObject({
      code: 'USERNAME_CHANGE_COOLDOWN',
      details: { nextChangeAt: first.nextChangeAt },
    });

    const profile = await api.usernames.profile('Dilnoza');
    expect(profile).toMatchObject({
      displayName: 'Dilnoza',
      username: 'dilnoza',
      redirected: false,
    });
    expect((await api.social.user(profile.id)).username).toBe('dilnoza');
    expect((await api.usernames.profile('demo.user')).isSelf).toBe(true);
    await expect(api.usernames.profile('no.such.user')).rejects.toMatchObject({
      statusCode: 404,
      code: 'USER_NOT_FOUND',
    });
  });
});
