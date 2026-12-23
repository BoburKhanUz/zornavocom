import { Suspense } from 'react';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { isLocale } from '@zornavo/panel-ui/i18n';
import { LOCALE_COOKIE } from '@zornavo/panel-ui/security';
import { DEFAULT_LOCALE } from '@zornavo/shared';
import { serverT } from '@/lib/dictionaries';
import { ReleaseWizard } from '@/components/release-wizard';

export async function generateMetadata(): Promise<Metadata> {
  const cookieLocale = (await cookies()).get(LOCALE_COOKIE)?.value;
  return { title: serverT(isLocale(cookieLocale) ? cookieLocale : DEFAULT_LOCALE)('nav.upload') };
}

export default function NewReleasePage() {
  return (
    <Suspense>
      <ReleaseWizard />
    </Suspense>
  );
}
