import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { localeAlternates } from '@/lib/hreflang-server';

/** Tavsiya algoritmlarining asosiy mezonlari (oferta 8.2). Matn kod bilan mos bo'lsin: docs/OQIM.md. */
const SECTIONS = {
  signals: 5,
  where: 4,
  common: 2,
  ads: 3,
  off: 5,
  more: 2,
} as const;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('recsInfo');
  const alternates = await localeAlternates('/how-recommendations-work');
  const title = t('title');
  const description = t('description');
  return {
    title,
    description,
    alternates,
    openGraph: { title, description, type: 'article', url: alternates.canonical },
    robots: { index: true, follow: true },
  };
}

export default async function Page() {
  const t = await getTranslations('recsInfo');
  return (
    <article className="mx-auto max-w-3xl px-4 pb-16 pt-6 md:px-6 lg:pt-10">
      <h1 className="text-3xl font-extrabold tracking-tight text-fg md:text-4xl">{t('title')}</h1>
      <p className="mt-4 leading-relaxed text-fg-2">{t('intro')}</p>
      {(Object.keys(SECTIONS) as (keyof typeof SECTIONS)[]).map((s) => (
        <section key={s} aria-labelledby={`recs-${s}`} className="mt-8">
          <h2 id={`recs-${s}`} className="text-xl font-bold text-fg">
            {t(`sections.${s}.title`)}
          </h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 leading-relaxed text-fg-2 marker:text-accent">
            {Array.from({ length: SECTIONS[s] }, (_, i) => (
              <li key={i}>{t(`sections.${s}.items.${i + 1}` as never)}</li>
            ))}
          </ul>
        </section>
      ))}
      <Link
        href="/settings/privacy"
        className="mt-10 inline-flex min-h-11 items-center rounded-full bg-accent px-6 font-semibold text-black hover:brightness-110"
      >
        {t('manage')}
      </Link>
    </article>
  );
}
