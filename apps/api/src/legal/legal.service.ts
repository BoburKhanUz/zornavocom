import { Injectable } from '@nestjs/common';
import {
  LEGAL_DOCUMENTS,
  legalDocBySlug,
  type LegalDocument,
  type LegalSlug,
  type LegalUpdate,
  type Locale,
} from '@zornavo/shared';
import { Errors } from '../common/errors/app-exception';
import { PrismaService } from '../prisma/prisma.service';
import { pickLocalizedText, seoDescription, transliterateMarkdown } from './legal-text';
import { effectiveOf, pickVersions } from './legal-versions';

type Titles = Partial<Record<Locale, string>>;

const titleFor = (titles: Titles, locale: Locale, fallback: string): string => {
  if (titles[locale]) return titles[locale]!;
  if (locale === 'uz-Cyrl' && titles['uz-Latn']) return transliterateMarkdown(titles['uz-Latn']);
  return titles['uz-Latn'] ?? titles.ru ?? titles.en ?? fallback;
};

/**
 * Ommaviy huquqiy hujjatlar: kuchdagi versiya (har til uchun; uz-Cyrl yo'q bo'lsa uz-Latn dan transliteratsiya,
 * en yo'q bo'lsa ru/uz + klientda ogohlantirish) va kutilayotgan o'zgarishlar (banner).
 * Manba — `contract_templates` (versiyalangan); shablon/versiya yo'q bo'lsa — admin statik sahifasi (`cms_pages`).
 */
@Injectable()
export class LegalService {
  constructor(private readonly prisma: PrismaService) {}

  async document(slug: LegalSlug, locale: Locale, now = new Date()): Promise<LegalDocument> {
    const def = legalDocBySlug(slug);
    if (!def) throw Errors.notFound('Hujjat topilmadi', 'LEGAL_DOCUMENT_NOT_FOUND');
    const t = await this.prisma.contractTemplate.findFirst({
      where: { code: def.code, isActive: true },
      include: {
        versions: {
          where: { status: 'published' },
          include: { texts: { select: { locale: true, body: true, sha256: true } } },
        },
      },
    });
    const { current, upcoming } = t
      ? pickVersions(t.versions, now)
      : { current: null, upcoming: null };
    const picked = current ? pickLocalizedText(current.texts, locale) : null;
    if (t && current && picked) {
      return {
        slug,
        code: def.code,
        title: titleFor((t.titleI18n ?? {}) as Titles, locale, def.code),
        body: picked.body,
        locale: picked.locale,
        requestedLocale: locale,
        fallback: picked.fallback,
        source: 'contract',
        version: current.version,
        versionId: current.id,
        publishedAt: current.publishedAt?.toISOString() ?? null,
        effectiveAt: effectiveOf(current)?.toISOString() ?? null,
        sha256: picked.text.sha256,
        upcoming: upcoming
          ? {
              version: upcoming.version,
              versionId: upcoming.id,
              publishedAt: upcoming.publishedAt!.toISOString(),
              effectiveAt: effectiveOf(upcoming)!.toISOString(),
              changelog: upcoming.changelog,
            }
          : null,
        seoDescription: seoDescription(picked.body),
      };
    }
    // Zaxira: admin statik sahifasi (W4 editorial — 4 tilda, xom HTML rad etiladi). Versiyasiz.
    const page = await this.prisma.cmsPage.findFirst({
      where: { slug, status: 'published' },
      include: { contents: true },
    });
    const content = page ? pickLocalizedText(page.contents, locale) : null;
    if (!page || !content)
      throw Errors.notFound("Hujjat hali e'lon qilinmagan", 'LEGAL_DOCUMENT_NOT_FOUND');
    const title = content.text.title || def.code;
    return {
      slug,
      code: def.code,
      title: content.fallback === 'transliterated' ? transliterateMarkdown(title) : title,
      body: content.body,
      locale: content.locale,
      requestedLocale: locale,
      fallback: content.fallback,
      source: 'page',
      version: 0,
      versionId: null,
      publishedAt: page.publishedAt?.toISOString() ?? null,
      effectiveAt: page.publishedAt?.toISOString() ?? null,
      sha256: null,
      upcoming: null,
      seoDescription: content.text.seoDescription ?? seoDescription(content.body),
    };
  }

  /** E'lon qilingan, lekin hali kuchga kirmagan yangi versiyalar (birinchi versiyalar emas) — banner uchun. */
  async updates(locale: Locale, now = new Date()): Promise<{ items: LegalUpdate[] }> {
    const templates = await this.prisma.contractTemplate.findMany({
      where: {
        code: { in: LEGAL_DOCUMENTS.map((d) => d.code) },
        isActive: true,
        audience: 'listener',
      },
      include: {
        versions: {
          where: { status: 'published' },
          select: { id: true, version: true, status: true, publishedAt: true, effectiveAt: true },
        },
      },
    });
    const items: LegalUpdate[] = [];
    for (const t of templates) {
      const { current, upcoming } = pickVersions(t.versions, now);
      if (!current || !upcoming) continue;
      const def = LEGAL_DOCUMENTS.find((d) => d.code === t.code)!;
      items.push({
        slug: def.slug,
        code: t.code,
        title: titleFor((t.titleI18n ?? {}) as Titles, locale, t.code),
        version: upcoming.version,
        publishedAt: upcoming.publishedAt!.toISOString(),
        effectiveAt: effectiveOf(upcoming)!.toISOString(),
      });
    }
    items.sort(
      (a, b) =>
        a.effectiveAt.localeCompare(b.effectiveAt) ||
        LEGAL_DOCUMENTS.findIndex((d) => d.slug === a.slug) -
          LEGAL_DOCUMENTS.findIndex((d) => d.slug === b.slug),
    );
    return { items };
  }
}
