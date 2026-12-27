import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { EmailActionView } from '@/components/views/email-action-view';

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: (await getTranslations('auth.action'))('meta.change'),
    robots: { index: false },
    referrer: 'no-referrer',
  };
}

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  return <EmailActionView kind="change" token={typeof token === 'string' ? token : ''} />;
}
