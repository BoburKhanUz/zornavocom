import type { Metadata } from 'next';
import { getLocale } from 'next-intl/server';
import { PresaleView } from '@/components/presale/presale-view';
import { presaleMessages } from '@/components/presale/i18n';
import { isLocale } from '@/i18n/config';
import { presaleMetadata } from '@/lib/metadata';

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await getLocale();
  return presaleMetadata(
    (await params).id,
    presaleMessages[isLocale(locale) ? locale : 'uz-Latn'].label,
  );
}

export default async function PresalePage({ params }: Props) {
  const { id } = await params;
  return <PresaleView id={id} />;
}
