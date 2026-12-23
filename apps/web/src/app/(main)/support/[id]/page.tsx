import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { SupportTicketView } from '@/components/account/support-views';

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('account.support'))('title'), robots: { index: false } };
}

export default async function Page({ params }: Props) {
  return <SupportTicketView id={(await params).id} />;
}
