/**
 * Tahrirlash oynalari uchun umumiy hisob-kitob: forma holati → API tanasi va "faqat o'zgargan maydonlar".
 * Kunlar platforma vaqtida (Asia/Tashkent): boshlanish — kun boshi, tugash — kun oxiri.
 */
import {
  LOCALES,
  PLAN_CODES,
  type AdCampaign,
  type AdCreativeView,
  type AdminHomeSectionConfig,
  type AdminRole,
  type HomeBanner,
  type Locale,
  type Plan,
  type PromoCode,
} from '@zornavo/shared';
import { zonedDayEndIso, zonedDayStartIso, zonedParts } from '@zornavo/panel-ui';
import { placementsFor, type CreativeFormat, type CreativePlacement } from './ad-creatives';
import { bannerTarget } from './banner-form';

export type Localized = Record<Locale, string>;
export const emptyLocalized = (): Localized => ({ 'uz-Latn': '', 'uz-Cyrl': '', ru: '', en: '' });
export const fullLocalized = (v?: Partial<Record<string, string>> | null): Localized => ({
  ...emptyLocalized(),
  ...Object.fromEntries(LOCALES.map((l) => [l, v?.[l] ?? ''])),
});

/** ISO payt → Toshkent kuni ("2026-12-31"), bo'sh bo'lsa "". */
export const dayOf = (iso: string | null | undefined): string => zonedParts(iso).date;
export const dayStart = (day: string): string | null => zonedDayStartIso(day) ?? null;
/** Kun oxiri 23:59:59 (millisoniyasiz — bir xil kun doim bir xil qiymat beradi). */
export const dayEnd = (day: string): string | null =>
  zonedDayEndIso(day)?.replace(/\.\d{3}Z$/, '.000Z') ?? null;

/**
 * `next` dan faqat `base` dan farq qilgan maydonlar. Ikkalasi ham bitta `build` funksiyasidan chiqadi, shu sabab
 * tegilmagan maydon (masalan soati bor sana) serverga qayta yuborilmaydi va buzilmaydi.
 */
export function changedFields<T extends object>(base: T, next: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(next).filter(
      ([k, v]) => JSON.stringify(v) !== JSON.stringify((base as Record<string, unknown>)[k]),
    ),
  ) as Partial<T>;
}
export const isEmptyPatch = (p: object) => Object.keys(p).length === 0;

const pickLocales = (v: Localized, locales: Locale[]) =>
  Object.fromEntries(
    LOCALES.filter((l) => locales.includes(l)).map((l) => [l, v[l].trim()]),
  ) as Partial<Localized>;
const sortLocales = (v: Locale[]) => LOCALES.filter((l) => v.includes(l));

// ---------------------------------------------------------------- bannerlar

export interface BannerForm {
  title: Localized;
  targetUrl: string;
  startsAt: string;
  endsAt: string;
  locales: Locale[];
}
export const bannerForm = (b: HomeBanner | null, today: string): BannerForm =>
  b
    ? {
        title: fullLocalized(b.title),
        targetUrl: b.targetUrl,
        startsAt: dayOf(b.startsAt),
        endsAt: dayOf(b.endsAt),
        locales: [...b.locales],
      }
    : {
        title: emptyLocalized(),
        targetUrl: '',
        startsAt: today,
        endsAt: '',
        locales: ['uz-Latn'],
      };
export function bannerPayload(f: BannerForm) {
  const targetUrl = f.targetUrl.trim();
  return {
    title: pickLocales(f.title, f.locales),
    targetUrl,
    ...(bannerTarget(targetUrl) ?? {}),
    startsAt: dayStart(f.startsAt),
    endsAt: f.endsAt ? dayEnd(f.endsAt) : null,
    locales: sortLocales(f.locales),
  };
}
/** Server faqat ilova ichidagi havolani qabul qiladi; tegilmagan eski havola tekshirilmaydi. */
export const bannerLinkOk = (value: string, original?: string) =>
  value.trim() === original || bannerTarget(value) !== null;

/** Har bir tanlangan til uchun sarlavha bor. */
export const titlesReady = (title: Localized, locales: Locale[]) =>
  locales.length > 0 && locales.every((l) => title[l].trim() !== '');

// ---------------------------------------------------------------- bosh sahifa bo'limlari

/** API ro'yxati qo'shimcha beradi: `position` va har til uchun e'lon qilingan `order`. */
export type HomeSectionRow = AdminHomeSectionConfig & {
  position?: number;
  order?: Partial<Record<Locale, number>>;
};
export interface SectionForm {
  type: AdminHomeSectionConfig['type'];
  title: Localized;
  locales: Locale[];
  startsAt: string;
  endsAt: string;
}
export const sectionForm = (s: HomeSectionRow | null): SectionForm => ({
  type: s?.type ?? 'new_releases',
  title: fullLocalized(s?.title),
  locales: s ? [...s.locales] : [...LOCALES],
  startsAt: dayOf(s?.startsAt),
  endsAt: dayOf(s?.endsAt),
});
export const sectionPayload = (f: SectionForm) => ({
  type: f.type,
  title: pickLocales(f.title, f.locales),
  locales: sortLocales(f.locales),
  startsAt: f.startsAt ? dayStart(f.startsAt) : null,
  endsAt: f.endsAt ? dayEnd(f.endsAt) : null,
});
/** Tildagi bo'limlar: avval saqlanmagan tartib (`pending` id'lar), keyin e'lon qilingan tartib, keyin umumiy o'rin. */
export function orderedSections(
  all: HomeSectionRow[],
  locale: Locale,
  pending?: string[],
): HomeSectionRow[] {
  const at = (s: HomeSectionRow, i: number) => s.order?.[locale] ?? s.position ?? i;
  const base = all
    .map((s, i) => ({ s, at: at(s, i) }))
    .filter((x) => x.s.locales.includes(locale))
    .sort((a, b) => a.at - b.at)
    .map((x) => x.s);
  if (!pending) return base;
  const rank = (s: HomeSectionRow) => {
    const i = pending.indexOf(s.id);
    return i < 0 ? pending.length : i;
  };
  return [...base].sort((a, b) => rank(a) - rank(b));
}

// ---------------------------------------------------------------- premyeralar

export type PremiereTarget = 'track' | 'album' | 'video';
export interface PremiereForm {
  kind: 'premiere' | 'featured';
  targetType: PremiereTarget;
  targetId: string;
  startsAt: string;
  endsAt: string;
  slot: string;
  /** 'all' — barcha tillar. */ locale: Locale | 'all';
}
export const premierePayload = (f: PremiereForm) => ({
  kind: f.kind,
  targetType: f.targetType,
  targetId: f.targetId,
  startsAt: f.startsAt,
  endsAt: f.endsAt,
  slot: Number(f.slot),
  locale: f.locale === 'all' ? null : f.locale,
});
/** Butun son [min, max] oralig'ida. */
export const intIn = (v: string, min: number, max: number) =>
  /^\d+$/.test(v.trim()) && Number(v) >= min && Number(v) <= max;

// ---------------------------------------------------------------- reklama

export interface AdForm {
  name: string;
  advertiser: string;
  type: AdCampaign['type'];
  url: string;
  every: string;
  start: string;
  end: string;
}
export const adForm = (a: AdCampaign | null): AdForm => ({
  name: a?.name ?? '',
  advertiser: a && a.advertiser !== '—' ? a.advertiser : '',
  type: a?.type ?? 'video',
  url: a?.clickUrl ?? 'https://',
  every: String(a?.frequencyEveryNTracks ?? 4),
  start: dayOf(a?.startsAt),
  end: dayOf(a?.endsAt),
});
/** Nishon (`targeting`) formada yo'q, shuning uchun tahrirda yuborilmaydi — serverdagi qiymat saqlanadi. */
export const adPayload = (f: AdForm) => ({
  name: f.name.trim(),
  advertiser: f.advertiser.trim(),
  type: f.type,
  startsAt: dayStart(f.start) ?? '',
  endsAt: dayEnd(f.end) ?? '',
  frequencyEveryNTracks: Number(f.every),
  clickUrl: f.url.trim(),
});

export interface CreativeForm {
  name: string;
  placements: CreativePlacement[];
  clickUrl: string;
  durationSec: string;
  skippableSec: string;
}
const secText = (ms: number | null | undefined) => (ms == null ? '' : String(ms / 1000));
export const creativeForm = (c: AdCreativeView): CreativeForm => ({
  name: c.name,
  placements: [...c.placements],
  clickUrl: c.clickUrl ?? '',
  durationSec: secText(c.durationMs),
  skippableSec: secText(c.skippableAfterMs),
});
/** Davomiylik faqat audioda qo'lda (videoniki fayldan), o'tkazib yuborish faqat videoda. */
export function creativePayload(f: CreativeForm, format: CreativeFormat) {
  return {
    name: f.name.trim(),
    placements: placementsFor(format).filter((p) => f.placements.includes(p)),
    clickUrl: f.clickUrl.trim() || null,
    ...(format === 'audio'
      ? { durationMs: f.durationSec ? Math.round(Number(f.durationSec) * 1000) : null }
      : {}),
    ...(format === 'video'
      ? { skippableAfterMs: f.skippableSec ? Math.round(Number(f.skippableSec) * 1000) : null }
      : {}),
  };
}

// ---------------------------------------------------------------- tariflar va promokodlar

type Period = Plan['prices'][number]['period'];
export interface PlanForm {
  name: Localized;
  maxMembers: string;
  trialDays: string;
  /** Tarifda bor davrlar (hech qaysisi bo'lmasa — oylik). */ prices: {
    period: Period;
    amount: string;
  }[];
}
export const planForm = (p: Plan): PlanForm => ({
  name: fullLocalized(p.name),
  maxMembers: String(p.maxMembers),
  trialDays: String(p.trialDays),
  prices: p.prices.length
    ? p.prices.map((x) => ({ period: x.period, amount: String(x.amountUzs) }))
    : [{ period: 'month', amount: '' }],
});
/**
 * Faqat o'zgargan qiymatlar. Server sinov muddatini narxlar bilan birga kelsa faqat shu narxlarga yozadi —
 * shuning uchun ikkalasi o'zgarganda barcha narxlar yuboriladi.
 */
export function planPatch(plan: Plan, f: PlanForm): Partial<Omit<Plan, 'code'>> {
  const before = planForm(plan);
  const patch: Partial<Omit<Plan, 'code'>> = {};
  const name = pickLocales(f.name, [...LOCALES]) as Localized;
  if (LOCALES.some((l) => name[l] !== before.name[l])) patch.name = name;
  if (Number(f.maxMembers) !== plan.maxMembers) patch.maxMembers = Number(f.maxMembers);
  const trial = Number(f.trialDays) !== plan.trialDays;
  if (trial) patch.trialDays = Number(f.trialDays);
  const filled = f.prices.filter((x) => x.amount !== '');
  const changed = filled.filter(
    (x) => plan.prices.find((p) => p.period === x.period)?.amountUzs !== Number(x.amount),
  );
  if (changed.length)
    patch.prices = (trial ? filled : changed).map((x) => ({
      period: x.period,
      amountUzs: Number(x.amount),
    }));
  return patch;
}
export const planValid = (f: PlanForm) =>
  LOCALES.every((l) => f.name[l].trim() !== '') &&
  intIn(f.maxMembers, 1, 6) &&
  intIn(f.trialDays, 0, 90) &&
  f.prices.every((p) => intIn(p.amount, 0, 100_000_000));

export interface PromoForm {
  code: string;
  discount: string;
  plans: PromoCode['plans'];
  max: string;
  expires: string;
}
export const promoForm = (p: PromoCode | null): PromoForm => ({
  code: p?.code ?? '',
  discount: String(p?.discountPercent ?? 20),
  plans: p ? [...p.plans] : [],
  max: p?.maxRedemptions ? String(p.maxRedemptions) : '',
  expires: dayOf(p?.expiresAt),
});
/** `plans` bo'sh — barcha tariflar uchun amal qiladi (server qoidasi). */
export const promoPayload = (f: PromoForm) => ({
  discountPercent: Number(f.discount),
  plans: PLAN_CODES.filter((c) => f.plans.includes(c)),
  maxRedemptions: f.max ? Number(f.max) : null,
  expiresAt: f.expires ? dayEnd(f.expires) : null,
});

// ---------------------------------------------------------------- leybllar, treklar

export interface LabelForm {
  name: string;
  /** Yangi STIR; bo'sh — o'zgarmaydi (ro'yxatda faqat yashirilgan ko'rinishi bor). */ inn: string;
  status: 'active' | 'suspended' | 'pending';
  verified: boolean;
}
export function labelPatch(before: LabelForm, f: LabelForm) {
  const { inn, status, ...rest } = changedFields(
    { ...before, name: before.name.trim() },
    { ...f, name: f.name.trim(), inn: f.inn.trim() },
  );
  return {
    ...rest,
    ...(inn ? { inn } : {}),
    // «Kutilmoqda» holatini server qo'lda qo'yishga ruxsat bermaydi.
    ...(status && status !== 'pending' ? { status } : {}),
  };
}

/** Ko'rsatish shakli (UZ-ABC-26-00001) → API shakli (UZABC2600001). */
export const cleanIsrc = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, '');
export const isrcOk = (v: string) => v === '' || /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(cleanIsrc(v));
export interface TrackForm {
  title: string;
  isrc: string;
  genreId: string;
  explicit: boolean;
}
export const trackPayload = (f: TrackForm) => ({
  title: f.title.trim(),
  isrc: cleanIsrc(f.isrc) || null,
  genreId: f.genreId || null,
  explicit: f.explicit,
});

/** Inglizcha nomdan manzil: "Hip-Hop & Rap" → "hip-hop-rap". */
export const slugFrom = (v: string, max = 80) =>
  v
    .toLowerCase()
    .replace(/[ʻʼ‘’'`]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, max)
    .replace(/^-+|-+$/g, '');
export const slugOk = (v: string, max = 80) => new RegExp(`^[a-z0-9-]{2,${max}}$`).test(v);

// ---------------------------------------------------------------- rollar

const samePerms = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((p) => b.includes(p));
/**
 * Serverdan yangi ro'yxat kelganda saqlanmagan belgilar yo'qolmasin: ruxsati qo'lda o'zgartirilgan rolda faqat
 * nom/tavsif yangilanadi, hali yaratilmagan rollar oxirida qoladi.
 */
export function mergeRoles(
  prev: AdminRole[] | undefined,
  local: AdminRole[],
  server: AdminRole[],
): AdminRole[] {
  const known = new Set([...(prev ?? []), ...server].map((r) => r.id));
  return [
    ...server.map((r) => {
      const mine = local.find((x) => x.id === r.id);
      const was = prev?.find((x) => x.id === r.id);
      return mine && was && !samePerms(mine.permissions, was.permissions)
        ? { ...r, permissions: mine.permissions }
        : r;
    }),
    ...local.filter((r) => !known.has(r.id)),
  ];
}

// ---------------------------------------------------------------- push kampaniyalar

export type PushChannel = 'push' | 'telegram' | 'both';
export const pushChannel = (channels: readonly string[] | undefined): PushChannel =>
  channels?.includes('telegram') ? (channels.includes('push') ? 'both' : 'telegram') : 'push';

interface AudienceBase {
  segment: string;
  platforms: string[];
}
/**
 * Forma auditoriyaning bir qismini ko'rsatadi. Asl kampaniyadagi qolgan filtrlar (til, tarif, faol emas kunlar)
 * saqlanadi — tahrir auditoriyani bilmasdan kengaytirib yubormasin. `keep` — platformalarga tegilmagan.
 */
export function pushAudience<A extends AudienceBase>(
  base: A,
  segment: A['segment'],
  platform: string,
): A {
  const out = {
    ...base,
    segment,
    platforms: platform === 'keep' ? base.platforms : platform === 'any' ? [] : [platform],
  };
  if (segment !== base.segment) delete (out as { inactiveDays?: number }).inactiveDays;
  return out;
}
