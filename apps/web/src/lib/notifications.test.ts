import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { notificationText } from './notifications';
import en from '../messages/en.json';
import ru from '../messages/ru.json';
import uzCyrl from '../messages/uz-Cyrl.json';
import uzLatn from '../messages/uz-Latn.json';

const ALL = { 'uz-Latn': uzLatn, 'uz-Cyrl': uzCyrl, ru, en } as const;

describe('notificationText — notifications.legal_update (4 til)', () => {
  for (const [locale, messages] of Object.entries(ALL)) {
    it(locale, () => {
      const t = createTranslator({ locale, messages, namespace: 'notifications' }) as never;
      const r = notificationText(
        {
          titleKey: 'notifications.legal_update',
          params: { document: 'Foydalanish shartlari', date: '2027-01-25', version: 2 },
        },
        t,
        locale,
      );
      expect(r.title).toContain('Foydalanish shartlari');
      // ISO sana joriy tilda formatlanadi (25 Jan 2027 / 25 янв. 2027 ...)
      expect(r.body).toContain('2027');
      expect(r.body).toContain('25');
      expect(r.body).not.toContain('2027-01-25');
      expect(r.body).not.toContain('{');
    });
  }
  it("noma'lum kalit — umumiy matn", () => {
    const t = createTranslator({ locale: 'en', messages: en, namespace: 'notifications' }) as never;
    expect(notificationText({ titleKey: 'notifications.something_new', params: null }, t)).toEqual({
      title: 'New notification',
      body: null,
    });
  });
});

// ---------------------------------------------------------------- w18: barcha turlar
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { relativeTime } from './notifications';
import { notificationHref } from './notification-links';

/** Worker/API yaratadigan barcha `titleKey` lar (worker templates.ts — push/email matnlari manbai). */
const TEMPLATE_KEYS = [
  ...readFileSync(
    path.resolve(__dirname, '../../../worker/src/notifications/templates.ts'),
    'utf8',
  ).matchAll(/^\s*'(notifications\.[a-z0-9_.]+)': \{$/gm),
]
  .map((m) => m[1]!)
  .filter((k) => k !== 'notifications.system');

/** API/worker kodida ishlatilgan kalitlar (grep bilan bir xil manba) — shablonlar to'liqmi. */
function usedKeys(): string[] {
  const files = [
    '../../../api/src/social/comments.service.ts',
    '../../../api/src/admin/royalties/admin-payout-accounts.controller.ts',
    '../../../api/src/billing/subscription-lifecycle.service.ts',
    '../../../api/src/billing/renewal.service.ts',
    '../../../api/src/billing/subscriptions.service.ts',
    '../../../worker/src/domain-events/domain-events.processor.ts',
    '../../../worker/src/notifications/notifications.processor.ts',
    '../../../worker/src/notifications/legal-change.ts',
    '../../../worker/src/notifications/artist-weekly.ts',
    '../../../worker/src/privacy/privacy.processor.ts',
  ];
  const keys = new Set<string>();
  for (const f of files) {
    const src = readFileSync(path.resolve(__dirname, f), 'utf8');
    for (const m of src.matchAll(/'(notifications\.[a-z0-9_]+(?:\.[a-z0-9_]+)?)'/g))
      keys.add(m[1]!);
  }
  // SecurityNotifier: `notifications.security.${event}` — hodisalar `notifier.notify(userId, '<event>')`.
  for (const f of [
    'auth/auth.service.ts',
    'auth/email-auth.service.ts',
    'admin/users/users-admin.service.ts',
  ]) {
    const src = readFileSync(path.resolve(__dirname, '../../../api/src', f), 'utf8');
    for (const m of src.matchAll(
      /notifier\.notify\([^,]+,\s*(?:[^']*\?\s*)?'([a-z_]+)'(?:\s*:\s*'([a-z_]+)')?/g,
    )) {
      keys.add(`notifications.security.${m[1]}`);
      if (m[2]) keys.add(`notifications.security.${m[2]}`);
    }
  }
  return [...keys];
}

const SAMPLE_PARAMS: Record<string, unknown> = {
  artist: 'Shahzoda',
  plays: '1 240 (+12%)',
  followers: '35',
  track: 'Yangi tong',
  balance: '120 000',
  title: 'Yangi tong',
  actorName: 'Ali',
  trackTitle: 'Qo‘shiq',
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

describe('w18: barcha bildirishnoma turlari 4 tilda', () => {
  it('API/worker ishlatadigan har bir kalit uchun shablon bor', () => {
    const missing = usedKeys().filter((k) => !TEMPLATE_KEYS.includes(k));
    expect(missing).toEqual([]);
    expect(TEMPLATE_KEYS.length).toBeGreaterThan(40);
    expect(usedKeys()).toEqual(
      expect.arrayContaining([
        'notifications.security.mfa_replaced',
        'notifications.security.mfa_enabled',
        'notifications.security.password_reset',
      ]),
    );
    expect(TEMPLATE_KEYS).toContain('notifications.payout_account_rejected');
    expect(TEMPLATE_KEYS).toContain('notifications.security.password_changed');
  });
  for (const [locale, messages] of Object.entries(ALL)) {
    it(`${locale}: har bir kalit sarlavha + matn bilan, o'rinbosarlar to'ldirilgan`, () => {
      const t = createTranslator({ locale, messages, namespace: 'notifications' }) as never;
      const fallback = (messages as { notifications: { fallback: string } }).notifications.fallback;
      for (const key of TEMPLATE_KEYS) {
        const r = notificationText({ titleKey: key, params: SAMPLE_PARAMS }, t, locale);
        expect(r.title, key).not.toBe(fallback);
        expect(r.title, key).not.toMatch(/[{}]|notifications\./);
        expect(r.body, key).toBeTruthy();
        expect(r.body!, key).not.toMatch(/[{}]|notifications\./);
      }
    });
  }
  it("yetishmagan parametr — bo'sh (xato/kalit ko'rinmaydi), ISO sana formatlanadi", () => {
    const t = createTranslator({ locale: 'en', messages: en, namespace: 'notifications' }) as never;
    const r = notificationText(
      {
        titleKey: 'notifications.billing.activated',
        params: { until: '2027-02-01T00:00:00.000Z' },
      },
      t,
      'en',
    );
    expect(r.title).toBe('Premium activated');
    expect(r.body).toContain('2027');
    expect(r.body).not.toContain('T00:00');
    const empty = notificationText(
      { titleKey: 'notifications.payout_account_rejected', params: {} },
      t,
      'en',
    );
    expect(empty.body).toContain('Reason: .');
  });
  it('nisbiy vaqt', () => {
    const now = Date.parse('2026-12-22T12:00:00Z');
    expect(relativeTime('2026-12-22T11:59:50Z', 'en', now)).toEqual({ kind: 'justNow' });
    expect(relativeTime('2026-12-22T11:55:00Z', 'en', now)).toEqual({ kind: 'minutes', count: 5 });
    expect(relativeTime('2026-12-22T09:00:00Z', 'en', now)).toEqual({ kind: 'hours', count: 3 });
    expect(relativeTime('2026-12-21T12:00:00Z', 'en', now)).toEqual({ kind: 'yesterday' });
    expect(relativeTime('2026-12-19T12:00:00Z', 'en', now)).toEqual({ kind: 'days', count: 3 });
    expect(relativeTime('2026-11-01T12:00:00Z', 'uz-Latn', now)).toEqual({
      kind: 'date',
      text: '2026-yil 1-noyabr',
    });
  });
});

describe('w18: deep link (notificationTarget → web marshrut)', () => {
  const id = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
  const cases: Array<
    [string, { type: string; data: Record<string, unknown> | null }, string | null]
  > = [
    [
      'reliz (route)',
      { type: 'new_release', data: { route: `/album/${id}`, targetType: 'album', targetId: id } },
      `/album/${id}`,
    ],
    [
      'reliz (target)',
      { type: 'new_release', data: { targetType: 'track', targetId: id } },
      `/track/${id}`,
    ],
    [
      'izohga javob',
      { type: 'comment_reply', data: { trackId: id, commentId: 'x' } },
      `/track/${id}#comments`,
    ],
    ['artist', { type: 'moderation_result', data: { route: `/artist/${id}` } }, `/artist/${id}`],
    ['pleylist', { type: 'marketing', data: { deepLink: `/playlist/${id}` } }, `/playlist/${id}`],
    [
      'huquqiy hujjat (route)',
      { type: 'system', data: { route: '/terms', code: 'terms_of_use' } },
      '/terms',
    ],
    ['huquqiy hujjat (code)', { type: 'system', data: { code: 'privacy_policy' } }, '/privacy'],
    [
      'obuna',
      { type: 'subscription', data: { link: '/account/subscription' } },
      '/account/subscription',
    ],
    ["to'lov (ma'lumotsiz)", { type: 'payment', data: null }, '/account/subscription'],
    [
      'xavfsizlik',
      { type: 'system', data: { kind: 'security', event: 'mfa_enabled' } },
      '/settings/security',
    ],
    [
      'maxfiylik eksporti',
      { type: 'system', data: { route: '/settings/privacy' } },
      '/settings/privacy',
    ],
    [
      'zornavo:// sxema',
      { type: 'marketing', data: { deepLink: `zornavo://album/${id}` } },
      `/album/${id}`,
    ],
    [
      "video (web sahifasi yo'q)",
      { type: 'moderation_result', data: { route: `/video/${id}` } },
      null,
    ],
    ["noma'lum", { type: 'support', data: { route: '/partners/application' } }, null],
    ["yo'l in'ektsiyasi", { type: 'new_release', data: { route: '/album/../../admin' } }, null],
    ['protokol-nisbiy', { type: 'marketing', data: { deepLink: '//evil.example/x' } }, null],
    ['javascript: havola', { type: 'marketing', data: { deepLink: 'javascript:alert(1)' } }, null],
    ['http (https emas)', { type: 'marketing', data: { deepLink: 'http://example.com' } }, null],
  ];
  for (const [name, n, want] of cases) {
    it(name, () => expect(notificationHref(n)?.href ?? null).toBe(want));
  }
  it('tashqi https havola — external', () => {
    expect(
      notificationHref({ type: 'marketing', data: { deepLink: 'https://zornavo.com/promo' } }),
    ).toEqual({ href: 'https://zornavo.com/promo', external: true });
  });
});
