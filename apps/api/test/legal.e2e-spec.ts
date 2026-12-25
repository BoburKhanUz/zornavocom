/**
 * Huquqiy hujjatlar: docs/legal seed (idempotent), ommaviy API (til zaxiralari), 13²-modda chop etish qoidasi
 * (30 kun, birinchi versiya istisno, sozlanadigan muddat), bildirishnoma vazifasi navbatga, qabul qilish yozuvlari.
 */
import { after, before, describe, it } from 'node:test';
import { expect } from 'expect';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { JOBS, QUEUES } from '@zornavo/shared';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { seedLegal } from '../prisma/seed-legal';
import { QueueProducer } from '../src/queues/queue-producer.service';
import { SettingsService } from '../src/settings/settings.service';
import { AdminFixture, bearer, type Staff } from './admin-helpers';
import { bootApp, flushRedis, injector, resetDb, type Inject } from './utils';

const DAY = 86_400_000;
const LEGAL_DIR = resolve(__dirname, '../../../docs/legal');

describe('Huquqiy hujjatlar (legal)', () => {
  let app: NestFastifyApplication;
  let http: Inject;
  let fx: AdminFixture;
  let admin: Staff;
  let plain: Staff;

  before(async () => {
    await flushRedis();
    app = await bootApp();
    http = injector(app);
    fx = new AdminFixture(app, http);
    await resetDb(fx.prisma);
    admin = await fx.staff('+998903100501', 'contracts.manage');
    plain = await fx.staff('+998903100502', 'users.read');
  });

  after(async () => {
    await app.close();
  });

  const publish = (versionId: string, payload: object = {}) =>
    http({
      method: 'POST',
      url: `/admin/contracts/versions/${versionId}/publish`,
      headers: bearer(admin.at),
      payload,
    });
  const draft = (templateId: string, texts: Record<string, string>) =>
    http({
      method: 'POST',
      url: `/admin/contracts/templates/${templateId}/draft`,
      headers: bearer(admin.at),
      payload: { texts, changelog: 'Test' },
    });
  const queuedNotify = (versionId: string) =>
    app.get(QueueProducer).getJob(QUEUES.notifications, `legal-notify-${versionId}-start`);

  it("seed: docs/legal → shablonlar + 1-versiya (sha256) + statik sahifalar; qayta ishga tushirish hech narsani o'zgartirmaydi", async () => {
    const r1 = await seedLegal(fx.prisma, LEGAL_DIR);
    expect(r1.versionsCreated).toEqual(
      expect.arrayContaining([
        'terms_of_use',
        'privacy_policy',
        'cookie_policy',
        'copyright_policy',
        'community_guidelines',
        'advertising_policy',
        'artist_distribution',
        'label_distribution',
      ]),
    );
    expect(r1.pagesCreated).toHaveLength(6);
    const terms = await fx.prisma.contractTemplate.findUniqueOrThrow({
      where: { code: 'terms_of_use' },
      include: { versions: { include: { texts: true } } },
    });
    expect(terms.audience).toBe('listener');
    expect(terms.versions).toHaveLength(1);
    expect(terms.versions[0]).toMatchObject({ version: 1, status: 'published' });
    for (const t of terms.versions[0].texts)
      expect(t.sha256).toBe(createHash('sha256').update(t.body, 'utf8').digest('hex'));
    expect(terms.versions[0].texts.map((t) => t.locale).sort()).toEqual(['ru', 'uz-Latn']);
    const artist = await fx.prisma.contractTemplate.findUniqueOrThrow({
      where: { code: 'artist_distribution' },
    });
    expect(artist).toMatchObject({ audience: 'artist', requiresSignature: true });
    expect(
      await fx.prisma.cmsPage.count({
        where: {
          slug: {
            in: [
              'terms',
              'privacy',
              'cookies',
              'copyright',
              'community-guidelines',
              'advertising-policy',
            ],
          },
          status: 'published',
        },
      }),
    ).toBe(6);

    const r2 = await seedLegal(fx.prisma, LEGAL_DIR);
    expect(r2.versionsCreated).toEqual([]);
    expect(r2.pagesCreated).toEqual([]);
    expect(await fx.prisma.contractVersion.count()).toBe(8);
  });

  it("ommaviy hujjat: kuchdagi versiya; uz-Cyrl — transliteratsiya; en — ru zaxira; noto'g'ri slug/til", async () => {
    const uz = await http({ method: 'GET', url: '/legal/documents/terms?locale=uz-Latn' });
    expect(uz.statusCode).toBe(200);
    expect(uz.headers['cache-control']).toContain('public');
    expect(uz.json()).toMatchObject({
      slug: 'terms',
      code: 'terms_of_use',
      source: 'contract',
      version: 1,
      locale: 'uz-Latn',
      fallback: 'none',
      title: 'Foydalanish shartlari',
      upcoming: null,
    });
    expect(uz.json().body).toContain('ommaviy oferta');
    expect(uz.json().sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(uz.json().seoDescription?.length).toBeGreaterThan(40);

    const ru = await http({
      method: 'GET',
      url: '/legal/documents/privacy',
      headers: { 'accept-language': 'ru-RU,ru;q=0.9' },
    });
    expect(ru.json()).toMatchObject({
      locale: 'ru',
      fallback: 'none',
      title: 'Политика конфиденциальности',
    });

    const cy = (await http({ method: 'GET', url: '/legal/documents/terms?locale=uz-Cyrl' })).json();
    expect(cy).toMatchObject({
      locale: 'uz-Cyrl',
      requestedLocale: 'uz-Cyrl',
      fallback: 'transliterated',
      title: 'Фойдаланиш шартлари',
    });
    expect(cy.body).toMatch(/[А-Яа-яЎўҚқҒғҲҳ]{5,}/);
    expect(cy.body).toContain('](/privacy)'); // havola manzili o'girilmaydi
    expect(cy.body).toContain('ZoʻrNavo');
    expect(cy.body).toContain('`terms_of_use`');

    const en = (await http({ method: 'GET', url: '/legal/documents/cookies?locale=en' })).json();
    expect(en).toMatchObject({
      requestedLocale: 'en',
      locale: 'ru',
      fallback: 'other_locale',
      title: 'Cookie policy',
    });

    expect((await http({ method: 'GET', url: '/legal/documents/unknown' })).statusCode).toBe(404);
    expect(
      (await http({ method: 'GET', url: '/legal/documents/terms?locale=de' })).json(),
    ).toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });
  });

  it("statik sahifa zaxirasi: shablon bo'lmasa admin sahifasi beriladi (versiyasiz)", async () => {
    await fx.prisma.contractTemplate.update({
      where: { code: 'community_guidelines' },
      data: { isActive: false },
    });
    const r = (
      await http({ method: 'GET', url: '/legal/documents/community-guidelines?locale=ru' })
    ).json();
    expect(r).toMatchObject({ source: 'page', version: 0, versionId: null, locale: 'ru' });
    await fx.prisma.contractTemplate.update({
      where: { code: 'community_guidelines' },
      data: { isActive: true },
    });
  });

  it("ro'yxatdan o'tish joriy oferta va maxfiylik versiyalarini qayd etadi (IP bilan); holat endpointi", async () => {
    const login = await fx.phoneLogin('+998903100510');
    const rows = await fx.prisma.userTermsAcceptance.findMany({
      where: { userId: login.user.id },
      orderBy: { code: 'asc' },
    });
    expect(rows.map((r) => [r.code, r.version, r.source])).toEqual([
      ['privacy_policy', 1, 'registration'],
      ['terms_of_use', 1, 'registration'],
    ]);
    expect(rows[0].ip).toBeTruthy();
    expect(rows[0].textSha256).toMatch(/^[0-9a-f]{64}$/);
    const st = await http({
      method: 'GET',
      url: '/legal/acceptance',
      headers: bearer(login.tokens.accessToken),
    });
    expect(st.statusCode).toBe(200);
    expect(st.json()).toMatchObject({ needsAcceptance: false });
    expect((await http({ method: 'GET', url: '/legal/acceptance' })).statusCode).toBe(401);
    // Qabul yozuvi o'zgarmaydi (DB trigger).
    await expect(
      fx.prisma.userTermsAcceptance.update({ where: { id: rows[0].id }, data: { version: 99 } }),
    ).rejects.toThrow();
  });

  it('13²-modda: yangi versiya effectiveAt < publishedAt + 30 kun — rad; berilmasa +30 kun; bildirishnoma vazifasi navbatda; eski versiya kuchda qoladi', async () => {
    const tpl = await fx.prisma.contractTemplate.findUniqueOrThrow({
      where: { code: 'terms_of_use' },
    });
    const d = await draft(tpl.id, {
      'uz-Latn':
        '# Shartlar v2\n\nYangi tahrir matni, ancha uzunroq paragraf — sinov uchun yozilgan.',
      ru: '# Условия v2\n\nНовая редакция.',
    });
    expect(d.json().version).toBe(2);

    expect(
      (
        await http({
          method: 'POST',
          url: `/admin/contracts/versions/${d.json().id}/publish`,
          headers: bearer(plain.at),
          payload: {},
        })
      ).statusCode,
    ).toBe(403);

    const early = await publish(d.json().id, {
      effectiveAt: new Date(Date.now() + 10 * DAY).toISOString(),
    });
    expect(early.statusCode).toBe(400);
    expect(early.json()).toMatchObject({
      statusCode: 400,
      code: 'LEGAL_NOTICE_PERIOD',
      details: { noticeDays: 30 },
    });
    expect(new Date(early.json().details.minEffectiveAt).getTime()).toBeGreaterThan(
      Date.now() + 29.9 * DAY,
    );
    expect(
      (await fx.prisma.contractVersion.findUniqueOrThrow({ where: { id: d.json().id } })).status,
    ).toBe('draft');
    expect(await queuedNotify(d.json().id)).toBeUndefined();

    const before = Date.now();
    const ok = await publish(d.json().id);
    expect(ok.statusCode).toBe(200);
    const eff = new Date(ok.json().effectiveAt).getTime();
    expect(eff).toBeGreaterThanOrEqual(before + 30 * DAY - 5_000);
    expect(eff).toBeLessThanOrEqual(Date.now() + 30 * DAY + 5_000);

    const job = await queuedNotify(d.json().id);
    expect(job?.name).toBe(JOBS.legalChangeNotify);
    expect(job?.data).toEqual({ versionId: d.json().id, afterUserId: null });

    // v1 hali kuchda (retired emas), v2 — kutilayotgan; banner ro'yxatida.
    const v1 = await fx.prisma.contractVersion.findFirstOrThrow({
      where: { templateId: tpl.id, version: 1 },
    });
    expect(v1.status).toBe('published');
    const doc = (
      await http({ method: 'GET', url: '/legal/documents/terms?locale=uz-Latn' })
    ).json();
    expect(doc.version).toBe(1);
    expect(doc.upcoming).toMatchObject({ version: 2, versionId: d.json().id });
    const upd = (await http({ method: 'GET', url: '/legal/updates?locale=ru' })).json();
    expect(upd.items).toEqual([
      expect.objectContaining({
        slug: 'terms',
        code: 'terms_of_use',
        version: 2,
        title: 'Пользовательское соглашение',
      }),
    ]);
    // Admin ro'yxati: joriy versiya 1, kutilayotgan 2.
    const list = (
      await http({ method: 'GET', url: '/admin/contracts/templates', headers: bearer(admin.at) })
    ).json();
    const row = list.find((t: { code: string }) => t.code === 'terms_of_use');
    expect(row).toMatchObject({ version: 1, upcoming: { version: 2 } });

    // Aniq sana (≥ 30 kun) qabul qilinadi; boshqa kutilayotgan versiya almashtiriladi (retired).
    const d3 = await draft(tpl.id, { 'uz-Latn': 'v3' });
    const at = new Date(Date.now() + 40 * DAY).toISOString();
    const p3 = await publish(d3.json().id, { effectiveAt: at });
    expect(p3.statusCode).toBe(200);
    expect(p3.json().effectiveAt).toBe(at);
    expect(
      (await fx.prisma.contractVersion.findUniqueOrThrow({ where: { id: d.json().id } })).status,
    ).toBe('retired');
    expect(
      (await fx.prisma.contractVersion.findUniqueOrThrow({ where: { id: v1.id } })).status,
    ).toBe('published');
    expect((await http({ method: 'GET', url: '/legal/documents/terms' })).json()).toMatchObject({
      version: 1,
      upcoming: { version: 3 },
    });
  });

  it('muddat sozlanadi (legal_change_notice_days); 30 dan kam qiymat rad etiladi', async () => {
    const settings = app.get(SettingsService);
    await expect(settings.set('legal_change_notice_days', 10)).rejects.toThrow();
    await settings.set('legal_change_notice_days', 45);
    const tpl = await fx.prisma.contractTemplate.findUniqueOrThrow({
      where: { code: 'privacy_policy' },
    });
    const d = await draft(tpl.id, { 'uz-Latn': 'privacy v2' });
    const r = await publish(d.json().id, {
      effectiveAt: new Date(Date.now() + 35 * DAY).toISOString(),
    });
    expect(r.json()).toMatchObject({ code: 'LEGAL_NOTICE_PERIOD', details: { noticeDays: 45 } });
    const ok = await publish(d.json().id);
    expect(new Date(ok.json().effectiveAt).getTime()).toBeGreaterThan(Date.now() + 44.9 * DAY);
    await settings.set('legal_change_notice_days', 30);
  });

  it("birinchi versiya istisno: darhol (yoki istalgan sana) kuchga kiradi, bildirishnoma yo'q", async () => {
    const tpl = await http({
      method: 'POST',
      url: '/admin/contracts/templates',
      headers: bearer(admin.at),
      payload: {
        code: 'label_bonus_terms',
        audience: 'label',
        title: { 'uz-Latn': 'Bonus' },
        requiresSignature: true,
      },
    });
    expect(tpl.statusCode).toBeLessThan(300);
    const d = await draft(tpl.json().id, { 'uz-Latn': 'v1' });
    const now = Date.now();
    const p = await publish(d.json().id, { effectiveAt: new Date(now).toISOString() });
    expect(p.statusCode).toBe(200);
    expect(Math.abs(new Date(p.json().effectiveAt).getTime() - now)).toBeLessThan(5_000);
    expect(await queuedNotify(d.json().id)).toBeUndefined();
    // Ikkinchisi esa 30 kunlik qoidaga bo'ysunadi.
    const d2 = await draft(tpl.json().id, { 'uz-Latn': 'v2' });
    expect(
      (await publish(d2.json().id, { effectiveAt: new Date(now + DAY).toISOString() })).json().code,
    ).toBe('LEGAL_NOTICE_PERIOD');
  });

  it('kuchga kirgach: yangi versiya amal qiladi, foydalanuvchidan qayta qabul so\'raladi va "Roziman" qayd etiladi', async () => {
    // effectiveAt chop etilgach o'zgarmaydi (DB trigger) — kuchga kirgan holatni to'g'ridan-to'g'ri yaratamiz.
    const tpl = await fx.prisma.contractTemplate.findUniqueOrThrow({
      where: { code: 'terms_of_use' },
    });
    const user = await fx.phoneLogin('+998903100511');
    const max = (
      await fx.prisma.contractVersion.aggregate({
        where: { templateId: tpl.id },
        _max: { version: true },
      })
    )._max.version!;
    const v = await fx.prisma.contractVersion.create({
      data: { templateId: tpl.id, version: max + 1, status: 'draft' },
    });
    const body = '# Shartlar (kuchda)\n\nYangi tahrir.';
    await fx.prisma.contractVersionText.create({
      data: {
        versionId: v.id,
        locale: 'uz-Latn',
        body,
        sha256: createHash('sha256').update(body).digest('hex'),
      },
    });
    await fx.prisma.contractVersion.update({
      where: { id: v.id },
      data: {
        status: 'published',
        publishedAt: new Date(Date.now() - 31 * DAY),
        effectiveAt: new Date(Date.now() - DAY),
      },
    });

    const doc = (await http({ method: 'GET', url: '/legal/documents/terms?locale=ru' })).json();
    expect(doc).toMatchObject({ version: max + 1, locale: 'uz-Latn', fallback: 'other_locale' });

    const st = (
      await http({
        method: 'GET',
        url: '/legal/acceptance',
        headers: bearer(user.tokens.accessToken),
      })
    ).json();
    expect(st.needsAcceptance).toBe(true);
    expect(st.items.find((i: { code: string }) => i.code === 'terms_of_use')).toMatchObject({
      currentVersion: max + 1,
      acceptedVersion: 1,
      required: true,
    });

    expect(
      (
        await http({
          method: 'POST',
          url: '/legal/acceptance',
          headers: bearer(user.tokens.accessToken),
          payload: { codes: ['nope'] },
        })
      ).statusCode,
    ).toBe(400);
    const acc = await http({
      method: 'POST',
      url: '/legal/acceptance',
      headers: bearer(user.tokens.accessToken),
      payload: {},
    });
    expect(acc.statusCode).toBe(200);
    expect(acc.json().needsAcceptance).toBe(false);
    const row = await fx.prisma.userTermsAcceptance.findFirstOrThrow({
      where: { userId: user.user.id, versionId: v.id },
    });
    expect(row).toMatchObject({ code: 'terms_of_use', version: max + 1, source: 'banner' });
    expect(row.ip).toBeTruthy();
    // Idempotent.
    await http({
      method: 'POST',
      url: '/legal/acceptance',
      headers: bearer(user.tokens.accessToken),
      payload: {},
    });
    expect(
      await fx.prisma.userTermsAcceptance.count({
        where: { userId: user.user.id, versionId: v.id },
      }),
    ).toBe(1);
  });
});
