import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { NotFoundState } from '@/components/views/not-found-state';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('errors'))('notFoundTitle') };
}

/** Katalogda yo'q trek/artist/albom: menyu va pleyer joyida qoladi, sahifa `noindex`. */
export default function NotFound() {
  return <NotFoundState />;
}
