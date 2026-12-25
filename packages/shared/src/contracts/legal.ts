import { z } from 'zod';
import { LOCALES } from '../enums';

/**
 * Huquqiy hujjatlar (ommaviy oferta, maxfiylik, cookie, mualliflik huquqi, hamjamiyat qoidalari, reklama siyosati).
 *
 * Haqiqat manbai — versiyalangan `contract_templates` / `contract_versions` / `contract_version_texts`
 * (Markdown, `sha256`). Shablon yo'q bo'lsa — admin "statik sahifalar" (`cms_pages`) zaxira sifatida.
 * Matn hech qachon HTML sifatida render qilinmaydi: klient Markdown'ni xom HTML'siz React elementlariga aylantiradi.
 *
 * "Elektron tijorat to'g'risida"gi Qonun 13²-modda (12.12.2026 dan): qoidalar o'zgarishi kamida 30 kun oldin
 * e'lon qilinadi → yangi versiya uchun `effectiveAt ≥ publishedAt + N kun` (`legal_change_notice_days`).
 */
export const LEGAL_DOCUMENTS = [
  {
    slug: 'terms',
    code: 'terms_of_use',
    file: 'terms-of-service',
    audience: 'listener',
    requiresAcceptance: true,
  },
  {
    slug: 'privacy',
    code: 'privacy_policy',
    file: 'privacy-policy',
    audience: 'listener',
    requiresAcceptance: true,
  },
  {
    slug: 'cookies',
    code: 'cookie_policy',
    file: 'cookie-policy',
    audience: 'listener',
    requiresAcceptance: false,
  },
  {
    slug: 'copyright',
    code: 'copyright_policy',
    file: 'copyright-policy',
    audience: 'listener',
    requiresAcceptance: false,
  },
  {
    slug: 'community-guidelines',
    code: 'community_guidelines',
    file: 'community-guidelines',
    audience: 'listener',
    requiresAcceptance: false,
  },
  {
    slug: 'advertising-policy',
    code: 'advertising_policy',
    file: 'advertising-policy',
    audience: 'advertiser',
    requiresAcceptance: false,
  },
] as const;

/** Studio shartnomalari (artist.zornavo.com / leybl.zornavo.com) — docs/legal dan seed qilinadi. */
export const LEGAL_AGREEMENTS = [
  { code: 'artist_distribution', file: 'artist-agreement', audience: 'artist' },
  { code: 'label_distribution', file: 'label-agreement', audience: 'label' },
] as const;

export type LegalDocumentDef = (typeof LEGAL_DOCUMENTS)[number];
export type LegalSlug = LegalDocumentDef['slug'];
export type LegalCode = LegalDocumentDef['code'];
export const LEGAL_SLUGS = LEGAL_DOCUMENTS.map((d) => d.slug) as [LegalSlug, ...LegalSlug[]];
export const legalSlugSchema = z.enum(LEGAL_SLUGS);
/** Ro'yxatdan o'tishda qabul qilinadigan (va yangilanganda qayta qabul qilinadigan) hujjatlar. */
export const LEGAL_ACCEPTANCE_CODES = LEGAL_DOCUMENTS.filter((d) => d.requiresAcceptance).map(
  (d) => d.code,
) as ['terms_of_use', 'privacy_policy'];
export const legalDocBySlug = (slug: string) => LEGAL_DOCUMENTS.find((d) => d.slug === slug);
export const legalDocByCode = (code: string) => LEGAL_DOCUMENTS.find((d) => d.code === code);

/** Sozlama kaliti: yangi versiya kuchga kirishigacha minimal kunlar (qonun bo'yicha kamida 30). */
export const LEGAL_NOTICE_SETTING = 'legal_change_notice_days' as const;
export const LEGAL_NOTICE_DEFAULT_DAYS = 30;

/** Matn qaysi tildan olingani: `none` — so'ralgan tilning o'zi; `transliterated` — uz-Latn dan kirillga; `other_locale` — boshqa til. */
export const LEGAL_FALLBACKS = ['none', 'transliterated', 'other_locale'] as const;

const iso = z.string().datetime({ offset: true });

export const legalUpcomingSchema = z.object({
  version: z.number().int().positive(),
  versionId: z.string().uuid(),
  publishedAt: iso,
  effectiveAt: iso,
  changelog: z.string().nullable(),
});

export const legalDocumentSchema = z.object({
  slug: legalSlugSchema,
  code: z.string(),
  title: z.string(),
  /** Markdown (xom HTML'siz render qilinadi). */
  body: z.string(),
  /** Matnning haqiqiy tili. */
  locale: z.enum(LOCALES),
  requestedLocale: z.enum(LOCALES),
  fallback: z.enum(LEGAL_FALLBACKS),
  /** `contract` — versiyalangan shablon; `page` — admin statik sahifasi (versiyasiz). */
  source: z.enum(['contract', 'page']),
  version: z.number().int().nonnegative(),
  versionId: z.string().uuid().nullable(),
  publishedAt: iso.nullable(),
  effectiveAt: iso.nullable(),
  sha256: z.string().nullable(),
  /** E'lon qilingan, lekin hali kuchga kirmagan keyingi versiya (banner). */
  upcoming: legalUpcomingSchema.nullable(),
  seoDescription: z.string().nullable(),
});
export type LegalDocument = z.infer<typeof legalDocumentSchema>;

export const legalUpdateSchema = z.object({
  slug: legalSlugSchema,
  code: z.string(),
  title: z.string(),
  version: z.number().int().positive(),
  publishedAt: iso,
  effectiveAt: iso,
});
export const legalUpdatesSchema = z.object({ items: z.array(legalUpdateSchema) });
export type LegalUpdate = z.infer<typeof legalUpdateSchema>;

export const legalAcceptanceItemSchema = z.object({
  code: z.enum(LEGAL_ACCEPTANCE_CODES),
  slug: legalSlugSchema,
  currentVersion: z.number().int().nonnegative(),
  acceptedVersion: z.number().int().nullable(),
  acceptedAt: iso.nullable(),
  /** Joriy (kuchdagi) versiya hali qabul qilinmagan. */
  required: z.boolean(),
});
export const legalAcceptanceStatusSchema = z.object({
  items: z.array(legalAcceptanceItemSchema),
  needsAcceptance: z.boolean(),
});
export type LegalAcceptanceStatus = z.infer<typeof legalAcceptanceStatusSchema>;

export const legalAcceptSchema = z
  .object({
    codes: z
      .array(z.enum(LEGAL_ACCEPTANCE_CODES))
      .min(1)
      .max(LEGAL_ACCEPTANCE_CODES.length)
      .optional(),
  })
  .strict();
export type LegalAccept = z.infer<typeof legalAcceptSchema>;

export const legalDocumentQuerySchema = z.object({ locale: z.enum(LOCALES).optional() });

/** Fon vazifasi: yangi versiya haqida foydalanuvchilarga bo'laklab bildirishnoma. */
export const legalChangeNotifyJobSchema = z.object({
  versionId: z.string().uuid(),
  /** Keyset: shu userId dan keyingilar (birinchi bo'lak — null). */
  afterUserId: z.string().uuid().nullable().default(null),
});

export const LEGAL_ENDPOINTS = {
  document: (slug: LegalSlug) => `/legal/documents/${slug}`,
  updates: '/legal/updates',
  acceptance: '/legal/acceptance',
} as const;
