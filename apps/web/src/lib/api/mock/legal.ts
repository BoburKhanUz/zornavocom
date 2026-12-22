import { legalDocBySlug, type LegalDocument, type LegalSlug, type Locale } from '@zornavo/shared';

/**
 * Mock rejim uchun qisqa namunaviy matn (to'liq hujjatlar API'da — docs/legal seed). Faqat dev/demo build'da.
 */
const TITLES: Record<LegalSlug, Record<'uz-Latn' | 'ru', string>> = {
  terms: { 'uz-Latn': 'Foydalanish shartlari', ru: 'Пользовательское соглашение' },
  privacy: { 'uz-Latn': 'Maxfiylik siyosati', ru: 'Политика конфиденциальности' },
  cookies: { 'uz-Latn': 'Cookie siyosati', ru: 'Политика cookie' },
  copyright: { 'uz-Latn': 'Mualliflik huquqi siyosati', ru: 'Политика в отношении авторских прав' },
  'community-guidelines': { 'uz-Latn': 'Hamjamiyat qoidalari', ru: 'Правила сообщества' },
  'advertising-policy': { 'uz-Latn': 'Reklama siyosati', ru: 'Рекламная политика' },
};

export function mockLegalDocument(slug: LegalSlug, requested: Locale): LegalDocument {
  const locale = requested === 'ru' ? 'ru' : 'uz-Latn';
  const title = TITLES[slug][locale];
  const body =
    locale === 'ru'
      ? `> **ОБРАЗЕЦ** — демо-режим, полный текст доступен через API.\n\n## 1. Общие положения\n\nЭто демонстрационный текст документа «${title}».\n\n- Пункт первый\n- Пункт второй\n\nСм. также [Политику конфиденциальности](/privacy).`
      : `> **NAMUNA** — demo rejim, toʻliq matn API orqali beriladi.\n\n## 1. Umumiy qoidalar\n\nBu «${title}» hujjatining namunaviy matni.\n\n- Birinchi band\n- Ikkinchi band\n\nShuningdek qarang: [Maxfiylik siyosati](/privacy).`;
  return {
    slug,
    code: legalDocBySlug(slug)!.code,
    title,
    body,
    locale,
    requestedLocale: requested,
    fallback: locale === requested ? 'none' : 'other_locale',
    source: 'contract',
    version: 1,
    versionId: '00000000-0000-4000-8000-000000000001',
    publishedAt: '2026-12-12T00:00:00.000Z',
    effectiveAt: '2026-12-12T00:00:00.000Z',
    sha256: null,
    upcoming: null,
    seoDescription: null,
  };
}
