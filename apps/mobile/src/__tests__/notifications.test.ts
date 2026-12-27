import { readFileSync } from 'fs';
import path from 'path';
import { QueryClient } from '@tanstack/react-query';
import {
  clientNotificationPageSchema,
  notificationPreferencesSchema,
  unreadCountSchema,
} from '@zornavo/shared';
import { createApiClient } from '@/api/client';
import { MOCK_OTP_CODE } from '@/api/mock/data';
import { createMockServer } from '@/api/mock/server';
import { createMemoryTokenStore } from '@/auth/tokenStore';
import { loginResponseSchema } from '@/api';
import { mobileAction, notificationAction } from '@/features/notificationLinks';
import { formatDateParam, notificationText, relativeTime } from '@/features/notificationText';
import { handlePushOpen } from '@/features/notifications/pushOpen';
import { NOTIF_KEYS } from '@/features/notifications/queries';
import { validateDeepLink } from '@/lib/deeplink';
import { i18n } from '@/i18n';

/** Worker push/email shablonlari — API/worker yaratadigan barcha `titleKey` lar manbai. */
const TEMPLATE_KEYS = [
  ...readFileSync(
    path.resolve(__dirname, '../../../worker/src/notifications/templates.ts'),
    'utf8',
  ).matchAll(/^\s*'(notifications\.[a-z0-9_.]+)': \{$/gm),
]
  .map((m) => m[1]!)
  .filter((k) => k !== 'notifications.system');

const PARAMS: Record<string, unknown> = {
  artist: 'Shahzoda',
  title: 'Yangi tong',
  actorName: 'Ali',
  trackTitle: 'Qoʻshiq',
  document: 'Shartlar',
  date: '2027-01-25',
  until: '2027-02-01T00:00:00.000Z',
  graceUntil: '2027-01-10T00:00:00.000Z',
  planCode: 'premium',
  amount: 50000,
  period: '2026-11',
  days: 7,
  link: 'https://zornavo.com/settings/privacy',
  label: 'Leybl',
  body: 'Matn',
  account: '8600 •••• 0003',
  holder: 'Artist',
  reason: 'Ism mos emas',
  at: '2026-12-01T10:00:00Z',
  provider: 'google',
};

describe('bildirishnoma matnlari: barcha turlar × 4 til', () => {
  it('shablonlar topildi (payout va security bilan)', () => {
    expect(TEMPLATE_KEYS.length).toBeGreaterThan(40);
    expect(TEMPLATE_KEYS).toEqual(
      expect.arrayContaining([
        'notifications.payout_account_rejected',
        'notifications.billing.renewed',
        'notifications.security.mfa_enabled',
      ]),
    );
  });
  it.each(['uz-Latn', 'uz-Cyrl', 'ru', 'en'])('%s', async (lng) => {
    await i18n.changeLanguage(lng);
    const fallback = i18n.t('notifications.fallback');
    for (const key of TEMPLATE_KEYS) {
      const r = notificationText({ titleKey: key, params: PARAMS }, i18n.t, lng);
      expect([key, r.title]).not.toEqual([key, fallback]);
      expect(r.title).not.toMatch(/\{\{|notifications\.|_title/);
      expect(r.body).toBeTruthy();
      expect(r.body!).not.toMatch(/\{\{|notifications\.|_body/);
    }
  });
  it("yetishmagan parametr bo'sh, ISO sana formatlanadi", async () => {
    await i18n.changeLanguage('uz-Latn');
    const r = notificationText(
      {
        titleKey: 'notifications.billing.activated',
        params: { until: '2027-02-01T00:00:00.000Z' },
      },
      i18n.t,
      'uz-Latn',
    );
    expect(r.body).toContain('1-fevral, 2027');
    const e = notificationText(
      { titleKey: 'notifications.payout_account_rejected', params: {} },
      i18n.t,
      'uz-Latn',
    );
    expect(e.body).not.toMatch(/\{\{/);
  });
  it('sana va nisbiy vaqt', () => {
    expect(formatDateParam('2027-01-25', 'uz-Cyrl')).toBe('25-январ, 2027');
    expect(formatDateParam('2026-12-31T20:00:00Z', 'uz-Latn')).toBe('1-yanvar, 2027'); // Toshkent UTC+5
    const now = Date.parse('2026-12-22T12:00:00Z');
    expect(relativeTime('2026-12-22T11:59:30Z', 'en', now)).toEqual({ kind: 'justNow' });
    expect(relativeTime('2026-12-22T11:00:00Z', 'en', now)).toEqual({ kind: 'hours', count: 1 });
    expect(relativeTime('2026-12-21T10:00:00Z', 'en', now)).toEqual({ kind: 'yesterday' });
    expect(relativeTime('2026-12-01T10:00:00Z', 'uz-Latn', now)).toEqual({
      kind: 'date',
      text: '1-dekabr, 2026',
    });
  });
});

describe('deep link: bildirishnoma → mobil harakat', () => {
  const id = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
  it.each([
    [
      { type: 'new_release', data: { route: `/album/${id}` } },
      { kind: 'route', path: `/album/${id}` },
    ],
    [
      { type: 'new_release', data: { targetType: 'track', targetId: id } },
      { kind: 'route', path: `/track/${id}` },
    ],
    [
      { type: 'comment_reply', data: { trackId: id } },
      { kind: 'route', path: `/track/${id}?comments=1` },
    ],
    [
      { type: 'moderation_result', data: { route: `/artist/${id}` } },
      { kind: 'route', path: `/artist/${id}` },
    ],
    [
      { type: 'marketing', data: { deepLink: `zornavo://playlist/${id}` } },
      { kind: 'route', path: `/playlist/${id}` },
    ],
    [
      { type: 'system', data: { route: '/terms', code: 'terms_of_use' } },
      { kind: 'legal', slug: 'terms' },
    ],
    [
      { type: 'system', data: { code: 'privacy_policy' } },
      { kind: 'legal', slug: 'privacy' },
    ],
    [
      { type: 'subscription', data: { link: '/account/subscription' } },
      { kind: 'route', path: '/premium/subscription' },
    ],
    [
      { type: 'payment', data: null },
      { kind: 'route', path: '/premium/subscription' },
    ],
    [
      { type: 'system', data: { kind: 'security' } },
      { kind: 'route', path: '/sessions' },
    ],
    [
      { type: 'marketing', data: { deepLink: 'https://zornavo.com/promo' } },
      { kind: 'external', url: 'https://zornavo.com/promo' },
    ],
    // W35: zornavo.com havolalari (ulashilgan pleylist, qisqa havola, profil) — brauzerda emas, ilova ichida
    [
      {
        type: 'marketing',
        data: { deepLink: 'https://zornavo.com/playlist/shared/AbCdEf_GhIjKl-MnOpQr12' },
      },
      { kind: 'route', path: '/playlist/shared/AbCdEf_GhIjKl-MnOpQr12' },
    ],
    [
      { type: 'marketing', data: { deepLink: 'https://www.zornavo.com/s/AbC123x?utm=tg' } },
      { kind: 'route', path: '/s/AbC123x' },
    ],
    [
      { type: 'marketing', data: { deepLink: 'https://zornavo.com/u/Aziza.Music' } },
      { kind: 'route', path: '/u/aziza.music' },
    ],
    [
      {
        type: 'marketing',
        data: { deepLink: 'https://evil.com/playlist/shared/AbCdEf_GhIjKl-MnOpQr12' },
      },
      { kind: 'external', url: 'https://evil.com/playlist/shared/AbCdEf_GhIjKl-MnOpQr12' },
    ],
    [{ type: 'marketing', data: { deepLink: 'javascript:alert(1)' } }, null],
    [{ type: 'new_release', data: { route: '/album/../admin' } }, null],
    [{ type: 'moderation_result', data: { route: `/video/${id}` } }, null],
    [{ type: 'support', data: { route: '/partners/application' } }, null],
  ])('%j', (n, want) => expect(notificationAction(n as never)).toEqual(want));

  it("ichki yo'llar ruxsat etilgan deep link marshrutlariga mos", () => {
    for (const t of [
      { kind: 'track', id },
      { kind: 'album', id },
      { kind: 'artist', id },
      { kind: 'playlist', id },
      { kind: 'subscription' },
    ] as const) {
      const a = mobileAction(t as never);
      expect(a?.kind).toBe('route');
      expect(validateDeepLink((a as { path: string }).path)).toBe((a as { path: string }).path);
    }
    expect(validateDeepLink('zornavo://notifications')).toBe('/notifications');
    expect(validateDeepLink('/notifications/settings')).toBe('/notifications/settings');
  });
});

describe('push bosilganda', () => {
  it("o'qilgan qiladi, nishonga o'tadi; nishon yo'q — inbox", async () => {
    const qc = new QueryClient();
    const opened: unknown[] = [];
    const read: string[][] = [];
    let inbox = 0;
    const deps = {
      open: (n: { type: string; data: Record<string, unknown> | null }) => {
        const a = notificationAction(n as never);
        if (a) opened.push(a);
        return Boolean(a);
      },
      markRead: async (ids: string[]) => {
        read.push(ids);
        return { unread: 4 };
      },
      openInbox: () => inbox++,
    };
    const id = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
    handlePushOpen({ notificationId: id, type: 'new_release', route: `/album/${id}` }, qc, deps);
    handlePushOpen(
      { notificationId: 'not-a-uuid', type: 'support', route: '/support/x' },
      qc,
      deps,
    );
    await new Promise((r) => setTimeout(r, 0));
    expect(read).toEqual([[id]]);
    expect(opened).toEqual([{ kind: 'route', path: `/album/${id}` }]);
    expect(inbox).toBe(1);
    expect(qc.getQueryData(NOTIF_KEYS.unread)).toBe(4);
    // Kesh GC taymerlari (5 daqiqa) jest jarayonini ushlab qolmasin (--runInBand / turbo ostida).
    qc.clear();
  });
});

describe("mock API: inbox, o'qildi, o'chirish, sozlamalar", () => {
  it('keyset sahifalash va amallar', async () => {
    const server = createMockServer();
    const client = createApiClient({
      transport: server.transport,
      tokenStore: createMemoryTokenStore(),
    });
    await client.post('/auth/phone/request', { phone: '+998901112233' }, { auth: 'none' });
    const login = await client.post(
      '/auth/phone/verify',
      { phone: '+998901112233', code: MOCK_OTP_CODE },
      { auth: 'none', schema: loginResponseSchema },
    );
    await client.setTokens(login);
    const p1 = await client.get('/me/notifications?limit=4', {
      auth: 'required',
      schema: clientNotificationPageSchema,
    });
    expect(p1.items).toHaveLength(4);
    expect(p1.nextCursor).toBeTruthy();
    const p2 = await client.get(`/me/notifications?limit=4&cursor=${p1.nextCursor}`, {
      auth: 'required',
      schema: clientNotificationPageSchema,
    });
    expect(p2.nextCursor).toBeNull();
    expect(new Set([...p1.items, ...p2.items].map((n) => n.id)).size).toBe(
      p1.items.length + p2.items.length,
    );
    const u0 = (
      await client.get('/me/notifications/unread-count', {
        auth: 'required',
        schema: unreadCountSchema,
      })
    ).unread;
    expect(u0).toBe(3);
    const first = p1.items[0]!;
    expect(
      (
        await client.post(
          '/me/notifications/read',
          { ids: [first.id] },
          { auth: 'required', schema: unreadCountSchema.passthrough() },
        )
      ).unread,
    ).toBe(2);
    expect(
      (
        await client.post(
          '/me/notifications/read',
          { all: true },
          { auth: 'required', schema: unreadCountSchema.passthrough() },
        )
      ).unread,
    ).toBe(0);
    await client.del(`/me/notifications/${first.id}`, { auth: 'required' });
    const after = await client.get('/me/notifications?limit=50', {
      auth: 'required',
      schema: clientNotificationPageSchema,
    });
    expect(after.items.find((n) => n.id === first.id)).toBeUndefined();
    const prefs = await client.get('/me/notification-preferences', {
      auth: 'required',
      schema: notificationPreferencesSchema,
    });
    expect(prefs.items.find((p) => p.type === 'marketing' && p.channel === 'push')?.enabled).toBe(
      false,
    );
    expect(prefs.items.some((p) => p.type === 'system')).toBe(false);
    const upd = await client.request('PUT', '/me/notification-preferences', {
      body: { items: [{ type: 'new_release', channel: 'push', enabled: false }] },
      auth: 'required',
      schema: notificationPreferencesSchema,
    });
    expect(upd.items.find((p) => p.type === 'new_release' && p.channel === 'push')?.enabled).toBe(
      false,
    );
    await expect(
      client.request('PUT', '/me/notification-preferences', {
        body: { items: [{ type: 'system', channel: 'push', enabled: false }] },
        auth: 'required',
      }),
    ).rejects.toMatchObject({ code: 'NOTIFICATION_TYPE_LOCKED' });
  });
});
