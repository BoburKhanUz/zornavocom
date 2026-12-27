import { compareCatalogs, formatCatalogIssues, LOCALES } from '@zornavo/shared';
import { ExpoPushClient, isExpoToken } from './expo-push';
import { channelAllowed, effectiveQuietHours, quietDelayMs, type QuietHours } from './policy';
import { brand } from '@zornavo/brand';
import {
  EMAIL_LOCKUP,
  emailLogoUrl,
  escapeHtml,
  normalizeLocale,
  renderEmail,
  renderText,
  TEMPLATES,
} from './templates';

describe('shablonlar (4 til)', () => {
  it("har bir kalit barcha tillarda, bo'sh emas", () => {
    for (const [key, set] of Object.entries(TEMPLATES)) {
      for (const l of LOCALES) {
        expect(set[l]?.title).toBeTruthy();
        expect(set[l]?.body).toBeTruthy();
        // parametrlar barcha tillarda bir xil
        const params = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
        expect([key, params(set[l].body)]).toEqual([key, params(set['uz-Latn'].body)]);
      }
    }
  });
  it("umumiy katalog tekshiruvi (@zornavo/shared): bo'sh qiymat, parametrlar (sarlavha ham), kirillda lotin qolmagan", () => {
    const by = (l: (typeof LOCALES)[number]) =>
      Object.fromEntries(Object.entries(TEMPLATES).map(([k, set]) => [k, set[l]]));
    const issues = compareCatalogs(
      by('uz-Latn'),
      { 'uz-Cyrl': by('uz-Cyrl'), ru: by('ru'), en: by('en') },
      { allowLatin: ['Studio', 'Wrapped'] },
    );
    expect(formatCatalogIssues(issues)).toBe('');
  });
  it('interpolatsiya va til tanlash', () => {
    expect(
      renderText('notifications.subscription_expiring', 'ru', { date: '2026-01-01' }).body,
    ).toContain('1 января 2026');
    expect(
      renderText('notifications.subscription_expiring', 'uz-Latn', { date: '2026-01-01' }).body,
    ).toContain('1-yanvar, 2026');
    expect(
      renderText('notifications.subscription_expiring', 'uz-Cyrl', { date: '2026-12-31T20:00:00Z' })
        .body,
    ).toContain('1-январ, 2027'); // Toshkent vaqti (UTC+5)
    expect(renderText('notifications.unknown', 'xx', {}).title).toBe('ZoʻrNavo');
    expect(normalizeLocale('fr')).toBe('uz-Latn');
    expect(normalizeLocale('uz-Cyrl')).toBe('uz-Cyrl');
  });
  it('email: foydalanuvchi matni HTML sifatida talqin qilinmaydi, xavfli havola tashlanadi', () => {
    const m = renderEmail(
      'notifications.campaign',
      'en',
      { title: '<script>alert(1)</script>', body: '"><img src=x onerror=1>' },
      'javascript:alert(1)',
    );
    expect(m.html).not.toContain('<script>');
    // Yagona <img> — sarlavhadagi brend lockupi; foydalanuvchi kiritgani escape qilingan.
    expect(m.html.match(/<img/g)).toHaveLength(1);
    expect(m.html).not.toContain('onerror=1>');
    expect(m.html).toContain('&lt;img src=x onerror=1&gt;');
    expect(m.html).toContain('&lt;script&gt;');
    expect(m.html).not.toContain('javascript:');
    expect(m.subject).toBe('<script>alert(1)</script>'); // mavzu — oddiy matn sarlavha
    const ok = renderEmail('notifications.system', 'uz-Latn', {}, 'https://zornavo.com/a?b=1&c=2');
    expect(ok.html).toContain('https://zornavo.com/a?b=1&amp;c=2');
    expect(escapeHtml(`'&`)).toBe('&#39;&amp;');
  });
  it("email sarlavhasi: lockup PNG (sayt manzilidan), alt = brend nomi, o'lchamlar; matnli qismda nom", () => {
    const m = renderEmail('notifications.system', 'uz-Latn', {}, null, {
      webUrl: 'https://staging.zornavo.com/',
    });
    const img = /<img [^>]*>/.exec(m.html)?.[0] ?? '';
    expect(emailLogoUrl('https://staging.zornavo.com/')).toBe(
      'https://staging.zornavo.com/brand/lockup-email@2x.png',
    );
    expect(img).toContain('src="https://staging.zornavo.com/brand/lockup-email@2x.png"');
    expect(img).toContain(`alt="${brand.name}"`);
    expect(img).toContain(`width="${EMAIL_LOCKUP.width}"`);
    expect(img).toContain(`height="${EMAIL_LOCKUP.height}"`);
    expect(m.html).toContain('<a href="https://staging.zornavo.com/"');
    expect(m.text).toContain(brand.name);
    expect(m.text).not.toContain('<img');
    // webUrl berilmasa (yoki http(s) emas) — asosiy domen
    expect(renderEmail('notifications.system', 'en', {}, null).html).toContain(
      'src="https://zornavo.com/brand/lockup-email@2x.png"',
    );
    expect(
      renderEmail('notifications.system', 'en', {}, null, { webUrl: 'javascript:x' }).html,
    ).not.toContain('javascript:');
  });
  it('email lockup PNG fayli mavjud va @2x o‘lchamda', () => {
    const { readFileSync } = jest.requireActual<typeof import('node:fs')>('node:fs');
    const { join } = jest.requireActual<typeof import('node:path')>('node:path');
    const png = readFileSync(join(__dirname, '../../../web/public', EMAIL_LOCKUP.path));
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([
      EMAIL_LOCKUP.width * 2,
      EMAIL_LOCKUP.height * 2,
    ]);
  });
});

describe('kanal siyosati', () => {
  it('SMS faqat tranzaksion; marketing email faqat rozilik bilan', () => {
    expect(channelAllowed('new_release', 'sms', true)).toBe(false);
    expect(channelAllowed('payment', 'sms', undefined)).toBe(true);
    expect(channelAllowed('marketing', 'email', undefined)).toBe(false);
    expect(channelAllowed('marketing', 'email', true)).toBe(true);
    expect(channelAllowed('new_release', 'push', false)).toBe(false);
    expect(channelAllowed('new_release', 'push', undefined)).toBe(true);
  });
  const q: QuietHours = { enabled: true, start: '22:00', end: '08:00', timezone: 'Asia/Tashkent' };
  it("sokin soatlar (yarim tundan o'tadi, Toshkent UTC+5)", () => {
    expect(quietDelayMs(q, new Date('2026-05-01T18:00:00Z'))).toBe(9 * 3600_000); // 23:00 → 08:00
    expect(quietDelayMs(q, new Date('2026-05-01T01:30:00Z'))).toBe(90 * 60_000); // 06:30 → 08:00
    expect(quietDelayMs(q, new Date('2026-05-01T07:00:00Z'))).toBe(0); // 12:00
    expect(quietDelayMs({ ...q, enabled: false }, new Date('2026-05-01T18:00:00Z'))).toBe(0);
  });
  it("foydalanuvchi sozlamasi globalni almashtiradi, noto'g'risi e'tiborsiz", () => {
    expect(
      effectiveQuietHours(q, { quietHours: { enabled: false, start: '00:00', end: '00:00' } })
        .enabled,
    ).toBe(false);
    expect(
      effectiveQuietHours(q, { quietHours: { enabled: true, start: '25:00', end: '1' } }),
    ).toEqual(q);
    expect(effectiveQuietHours(q, null)).toEqual(q);
  });
});

describe('ExpoPushClient', () => {
  const config = {
    get: (k: string) =>
      ({
        EXPO_PUSH_URL: 'https://push.test/send',
        EXPO_RECEIPTS_URL: 'https://push.test/receipts',
      })[k],
  };
  // Token seyfdan (push.expo) — env zaxirasi IntegrationConfigService ichida.
  const integrations = { get: async () => ({ accessToken: 'tok' }) };
  it('100 tadan partiyalar, Authorization sarlavhasi', async () => {
    const c = new ExpoPushClient(config as never, integrations as never);
    const calls: { body: unknown[]; auth: string }[] = [];
    c.fetchFn = (async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as unknown[];
      calls.push({ body, auth: (init.headers as Record<string, string>).authorization });
      return new Response(
        JSON.stringify({ data: body.map((_, i) => ({ status: 'ok', id: `t${i}` })) }),
        { status: 200 },
      );
    }) as never;
    const msgs = Array.from({ length: 250 }, (_, i) => ({
      to: `ExponentPushToken[${i}]`,
      title: 't',
      body: 'b',
    }));
    const tickets = await c.send(msgs);
    expect(tickets).toHaveLength(250);
    expect(calls.map((x) => x.body.length)).toEqual([100, 100, 50]);
    expect(calls[0].auth).toBe('Bearer tok');
  });
  it('429/5xx — vaqtinchalik xato (qayta urinish), 400 — har xabar xato tiketi', async () => {
    const c = new ExpoPushClient(config as never, integrations as never);
    c.fetchFn = (async () => new Response('', { status: 503 })) as never;
    await expect(c.send([{ to: 'ExponentPushToken[a]', title: 't', body: 'b' }])).rejects.toThrow(
      /503/,
    );
    c.fetchFn = (async () =>
      new Response(JSON.stringify({ errors: [{ message: 'bad' }] }), { status: 400 })) as never;
    await expect(c.send([{ to: 'ExponentPushToken[a]', title: 't', body: 'b' }])).resolves.toEqual([
      { status: 'error', message: 'bad' },
    ]);
  });
  it('token formati', () => {
    expect(isExpoToken('ExponentPushToken[abc]')).toBe(true);
    expect(isExpoToken('fcm:abc')).toBe(false);
  });
});
