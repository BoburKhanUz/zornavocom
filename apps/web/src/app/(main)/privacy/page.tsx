import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('legal'))('privacy') };
}

export default async function Page() {
  const t = await getTranslations('legal');
  return (
    <article className="mx-auto max-w-2xl px-4 pb-16 pt-6 md:px-6">
      <h1 className="text-3xl font-extrabold tracking-tight md:text-4xl">{t('privacy')}</h1>
      <p className="mt-4 leading-relaxed text-fg-2">{t('placeholder')}</p>
    </article>
  );
}
