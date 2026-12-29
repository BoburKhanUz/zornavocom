import type { Metadata } from 'next';
import { ShortLinkView } from '@/components/social/views';

export const metadata: Metadata = { robots: { index: false, follow: true } };

export default async function ShortLinkPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <ShortLinkView code={code} />;
}
