import type { LegalSlug, Locale } from '@zornavo/shared';
import { Info } from 'lucide-react';
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { formatLegalDate, LEGAL_LINKS, LEGAL_TITLE_KEYS, LOCALE_NAME_KEYS } from '@/lib/legal';
import { localeAlternates } from '@/lib/hreflang-server';
import { loadLegalDocument } from '@/lib/legal-server';
import { cn } from '@/lib/utils/cn';
import Link from 'next/link';
import { LegalMarkdown } from './legal-markdown';
import { PrintButton } from './print-button';

/** SEO: sarlavha, tavsif, kanonik manzil va hreflang (`?lang=` manzillari), OpenGraph. */
export async function legalMetadata(slug: LegalSlug): Promise<Metadata> {
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations('legal');
  const doc = await loadLegalDocument(slug, locale);
  const title = doc?.title ?? t(LEGAL_TITLE_KEYS[slug]);
  const description = doc?.seoDescription ?? undefined;
  const alternates = await localeAlternates(`/${slug}`);
  return {
    title,
    description,
    alternates,
    openGraph: { title, description, type: 'article', url: alternates.canonical },
    robots: { index: true, follow: true },
  };
}

export async function LegalPage({ slug }: { slug: LegalSlug }) {
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations('legal');
  const doc = await loadLegalDocument(slug, locale);
  const title = doc?.title ?? t(LEGAL_TITLE_KEYS[slug]);

  return (
    <div className="mx-auto flex max-w-6xl gap-10 px-4 pb-16 pt-6 md:px-6 lg:pt-10">
      <article
        className="legal-print min-w-0 max-w-3xl flex-1"
        aria-labelledby="legal-title"
        lang={doc?.locale ?? locale}
      >
        <header className="border-b border-line pb-6">
          <p className="text-sm font-semibold uppercase tracking-wider text-accent">
            {t('documents')}
          </p>
          <h1
            id="legal-title"
            className="mt-2 text-3xl font-extrabold tracking-tight text-fg md:text-4xl"
          >
            {title}
          </h1>
          {doc && doc.source === 'contract' && (
            <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-fg-3">
              <span>{t('version', { version: doc.version })}</span>
              {doc.effectiveAt && (
                <>
                  <span aria-hidden>·</span>
                  <span>
                    {t('effectiveFrom', { date: formatLegalDate(doc.effectiveAt, locale) })}
                  </span>
                </>
              )}
            </p>
          )}
          <div className="mt-4">
            <PrintButton label={t('print')} />
          </div>
        </header>

        {doc?.upcoming && (
          <aside
            role="note"
            className="mt-6 flex gap-3 rounded-xl border border-accent/40 bg-accent/10 p-4 text-sm text-fg"
          >
            <Info className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
            <p>
              {t('upcoming', {
                version: doc.upcoming.version,
                date: formatLegalDate(doc.upcoming.effectiveAt, locale),
              })}
            </p>
          </aside>
        )}
        {doc && doc.fallback !== 'none' && (
          <aside
            role="note"
            className="mt-6 flex gap-3 rounded-xl border border-line bg-surface p-4 text-sm text-fg-2"
          >
            <Info className="mt-0.5 size-4 shrink-0 text-fg-3" aria-hidden />
            <p>
              {doc.fallback === 'transliterated'
                ? t('noticeTransliterated')
                : t('noticeOtherLocale', { language: t(LOCALE_NAME_KEYS[doc.locale]) })}
            </p>
          </aside>
        )}

        <div className="mt-6">
          {doc ? (
            <LegalMarkdown source={doc.body} />
          ) : (
            <p className="leading-relaxed text-fg-2">{t('placeholder')}</p>
          )}
        </div>
      </article>

      <nav
        aria-label={t('documents')}
        className="sticky top-24 hidden h-fit w-60 shrink-0 lg:block print:hidden"
      >
        <p className="text-xs font-semibold uppercase tracking-wider text-fg-3">{t('documents')}</p>
        <ul className="mt-3 space-y-1">
          {LEGAL_LINKS.map((l) => (
            <li key={l.slug}>
              <Link
                href={l.href}
                aria-current={l.slug === slug ? 'page' : undefined}
                className={cn(
                  'block rounded-lg px-3 py-2 text-sm transition-colors hover:bg-hover hover:text-fg',
                  l.slug === slug ? 'bg-surface font-semibold text-fg' : 'text-fg-2',
                )}
              >
                {t(l.key)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
