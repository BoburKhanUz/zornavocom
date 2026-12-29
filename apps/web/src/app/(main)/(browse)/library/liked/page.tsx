import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { LikedView } from '@/components/views/library-views';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('library'))('liked') };
}

export default function Page() {
  return <LikedView />;
}
