import { describe, expect, it } from 'vitest';
import type { AdCampaign, AdCreativeView, AdminRole, HomeBanner, Plan } from '@zornavo/shared';
import * as contracts from '@zornavo/shared';
import {
  adForm,
  adPayload,
  bannerForm,
  bannerLinkOk,
  bannerPayload,
  changedFields,
  creativeForm,
  creativePayload,
  dayEnd,
  dayOf,
  dayStart,
  isrcOk,
  labelPatch,
  mergeRoles,
  orderedSections,
  planForm,
  planPatch,
  promoForm,
  promoPayload,
  pushAudience,
  pushChannel,
  sectionForm,
  sectionPayload,
  slugFrom,
  trackPayload,
  type HomeSectionRow,
} from './edit-forms';

const UUID = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
const L = (v: string) => ({ 'uz-Latn': v, 'uz-Cyrl': v, ru: v, en: v });

describe('kunlar Toshkent vaqtida', () => {
  it('kun boshi va oxiri, qaytib oʻqilganda oʻsha kun', () => {
    expect(dayStart('2026-12-31')).toBe('2026-12-30T19:00:00.000Z');
    expect(dayEnd('2026-12-31')).toBe('2026-12-31T18:59:59.000Z');
    expect(dayOf(dayEnd('2026-12-31'))).toBe('2026-12-31');
    expect(dayEnd('')).toBeNull();
  });
});

describe('banner', () => {
  const row: HomeBanner = {
    id: 'b',
    title: L('Bayram'),
    imageUrl: null,
    targetUrl: 'zornavo://playlist/new-year',
    startsAt: '2026-12-20T10:30:00.000Z',
    endsAt: null,
    locales: ['uz-Latn', 'ru'],
    active: true,
  };
  it('tegilmagan maydon yuborilmaydi (soati bor sana buzilmaydi)', () => {
    const f = bannerForm(row, '2026-12-29');
    expect(changedFields(bannerPayload(f), bannerPayload({ ...f }))).toEqual({});
    expect(changedFields(bannerPayload(f), bannerPayload({ ...f, endsAt: '2026-12-31' }))).toEqual({
      endsAt: '2026-12-31T18:59:59.000Z',
    });
  });
  it('yangi havola turi va id bilan ketadi, sxemadan oʻtadi', () => {
    const f = { ...bannerForm(row, ''), targetUrl: ` zornavo://album/${UUID} ` };
    const p = bannerPayload(f);
    expect(p).toMatchObject({ targetType: 'album', targetId: UUID });
    expect(contracts.bannerPatchSchema.safeParse(p).success).toBe(true);
  });
  it('https havolani server rad etadi; eski qiymatga tegilmasa ruxsat', () => {
    expect(bannerLinkOk('https://zornavo.com')).toBe(false);
    expect(bannerLinkOk(row.targetUrl, row.targetUrl)).toBe(true);
    expect(bannerLinkOk(row.targetUrl)).toBe(false);
  });
});

describe('bosh sahifa', () => {
  const s = (id: string, x: Partial<HomeSectionRow> = {}): HomeSectionRow => ({
    id,
    type: 'trending',
    title: L(id),
    locales: ['uz-Latn', 'ru'],
    visible: true,
    startsAt: null,
    endsAt: null,
    ...x,
  });
  it('eʼlon qilingan tartib tilga bogʻliq, saqlanmagan tartib ustun', () => {
    const all = [
      s('a', { position: 0, order: { ru: 2 } }),
      s('b', { position: 1, order: { ru: 0 } }),
      s('c', { position: 2, locales: ['ru'], order: { ru: 1 } }),
    ];
    const ids = (l: HomeSectionRow[]) => l.map((x) => x.id);
    expect(ids(orderedSections(all, 'uz-Latn'))).toEqual(['a', 'b']);
    expect(ids(orderedSections(all, 'ru'))).toEqual(['b', 'c', 'a']);
    expect(ids(orderedSections(all, 'ru', ['a', 'b']))).toEqual(['a', 'b', 'c']);
  });
  it('boʻlim sxemadan oʻtadi, tozalangan sana null boʻladi', () => {
    const p = sectionPayload({ ...sectionForm(s('a')), startsAt: '2026-12-31' });
    expect(contracts.homeSectionPatchSchema.safeParse(p).success).toBe(true);
    expect(p.endsAt).toBeNull();
  });
});

describe('reklama', () => {
  it('nishon yuborilmaydi, «—» reklama beruvchi nomi emas', () => {
    const a = {
      name: 'A',
      advertiser: '—',
      type: 'video',
      startsAt: '2026-12-01T00:00:00.000Z',
      endsAt: '2026-12-09T00:00:00.000Z',
      clickUrl: 'https://a.uz',
      frequencyEveryNTracks: 4,
    } as AdCampaign;
    const f = adForm(a);
    expect(f.advertiser).toBe('');
    expect(changedFields(adPayload(f), adPayload({ ...f, every: '5' }))).toEqual({
      frequencyEveryNTracks: 5,
    });
    expect(adPayload(f)).not.toHaveProperty('targeting');
  });
  it('davomiylik faqat audioda, oʻtkazish faqat videoda', () => {
    const f = creativeForm({
      name: 'K',
      placements: ['between_tracks'],
      clickUrl: null,
      durationMs: 15000,
      skippableAfterMs: null,
    } as unknown as AdCreativeView);
    expect(creativePayload(f, 'audio')).toEqual({
      name: 'K',
      placements: ['between_tracks'],
      clickUrl: null,
      durationMs: 15000,
    });
    const v = creativePayload({ ...f, placements: ['video_preroll'], skippableSec: '5' }, 'video');
    expect(v).toEqual({
      name: 'K',
      placements: ['video_preroll'],
      clickUrl: null,
      skippableAfterMs: 5000,
    });
  });
});

describe('tarif va promokod', () => {
  const plan: Plan = {
    code: 'duo',
    name: L('Duo'),
    maxMembers: 2,
    trialDays: 30,
    prices: [
      { period: 'month', amountUzs: 39000 },
      { period: 'year', amountUzs: 350000 },
    ],
    active: true,
  };
  const f = planForm(plan);
  const month = (amount: string) =>
    f.prices.map((p) => (p.period === 'month' ? { ...p, amount } : p));
  it('oylik narx oʻzgarsa yillikka tegilmaydi', () => {
    expect(planPatch(plan, f)).toEqual({});
    expect(planPatch(plan, { ...f, prices: month('45000') })).toEqual({
      prices: [{ period: 'month', amountUzs: 45000 }],
    });
  });
  it('sinov muddati: yolgʻiz — faqat oʻzi, narx bilan — barcha narxlar', () => {
    expect(planPatch(plan, { ...f, trialDays: '14' })).toEqual({ trialDays: 14 });
    expect(planPatch(plan, { ...f, trialDays: '14', prices: month('45000') })).toEqual({
      trialDays: 14,
      prices: [
        { period: 'month', amountUzs: 45000 },
        { period: 'year', amountUzs: 350000 },
      ],
    });
  });
  it('promokod: boʻsh limit va muddat — null', () => {
    expect(promoPayload({ ...promoForm(null), plans: ['student', 'duo'] })).toEqual({
      discountPercent: 20,
      plans: ['duo', 'student'],
      maxRedemptions: null,
      expiresAt: null,
    });
    expect(promoPayload({ ...promoForm(null), max: '10', expires: '2026-12-31' })).toMatchObject({
      maxRedemptions: 10,
      expiresAt: '2026-12-31T18:59:59.000Z',
    });
  });
});

describe('leybl va trek', () => {
  const before = { name: 'A B', inn: '', status: 'pending' as const, verified: false };
  it('boʻsh STIR va «kutilmoqda» yuborilmaydi', () => {
    expect(labelPatch(before, { ...before })).toEqual({});
    const p = labelPatch(before, {
      name: ' Yangi ',
      inn: '305123456',
      status: 'active',
      verified: true,
    });
    expect(p).toEqual({ name: 'Yangi', inn: '305123456', status: 'active', verified: true });
    expect(contracts.labelPatchSchema.safeParse(p).success).toBe(true);
  });
  it('ISRC chiziqchasiz, boʻsh boʻlsa null', () => {
    const t = { title: ' T ', isrc: 'uz-abc-26-00001', genreId: '', explicit: false };
    const p = trackPayload(t);
    expect(p).toEqual({ title: 'T', isrc: 'UZABC2600001', genreId: null, explicit: false });
    expect(contracts.catalogTrackPatchSchema.safeParse(p).success).toBe(true);
    expect(trackPayload({ ...t, isrc: '' }).isrc).toBeNull();
    expect(isrcOk('UZ-ABC-26-1')).toBe(false);
  });
  it('nomdan manzil', () => {
    expect(slugFrom('Hip-Hop & Rap!')).toBe('hip-hop-rap');
    expect(slugFrom('Oʻzbek popi')).toBe('ozbek-popi');
  });
});

describe('rollar', () => {
  const r = (id: string, permissions: string[], name = id) =>
    ({ id, name, description: '', builtin: false, memberCount: 0, permissions }) as AdminRole;
  it('nom yangilanadi, saqlanmagan ruxsat va yangi rol yoʻqolmaydi, oʻchirilgan rol qolmaydi', () => {
    const prev = [r('a', ['x']), r('b', ['x']), r('c', ['x'])];
    const local = [r('a', ['x', 'y']), r('b', ['x']), r('c', ['x']), r('custom_1', ['x'])];
    const out = mergeRoles(prev, local, [r('a', ['x'], 'A2'), r('b', ['z'])]);
    expect(out.map((x) => [x.id, x.name, x.permissions])).toEqual([
      ['a', 'A2', ['x', 'y']],
      ['b', 'b', ['z']],
      ['custom_1', 'custom_1', ['x']],
    ]);
  });
});

describe('push', () => {
  it('yashirin filtrlar saqlanadi, segment almashsa kunlar olib tashlanadi', () => {
    const base = {
      segment: 'inactive7',
      locales: ['ru'],
      platforms: ['ios', 'web'],
      plans: ['duo'],
      inactiveDays: 30,
    };
    expect(pushAudience(base, 'inactive7', 'keep')).toEqual(base);
    expect(pushAudience(base, 'all', 'android')).toEqual({
      segment: 'all',
      locales: ['ru'],
      platforms: ['android'],
      plans: ['duo'],
    });
  });
  it('kanal', () => {
    expect(pushChannel(undefined)).toBe('push');
    expect(pushChannel(['telegram'])).toBe('telegram');
    expect(pushChannel(['push', 'telegram'])).toBe('both');
  });
});
