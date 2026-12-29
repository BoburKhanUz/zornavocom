import type { Locale } from '@zornavo/shared';
import { getLocale, getTranslations } from 'next-intl/server';
import { JsonLd } from '@/components/seo/json-ld';
import { ListPage } from '@/components/seo/list-page';
import { seoTranslator } from '@/components/seo/i18n';
import { readServerRuntimeConfig } from '@/lib/runtime-config';
import { siteJsonLd } from '@/lib/structured-data';
import { AlternateLinks } from '@/components/seo/alternate-links';
import { HomeView } from '@/components/views/home-view';

function tashkentGreeting(): 'morning' | 'afternoon' | 'evening' | 'night' {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      hour: 'numeric',
      hourCycle: 'h23',
      timeZone: 'Asia/Tashkent',
    }).format(new Date()),
  );
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 18) return 'afternoon';
  if (hour >= 18 && hour < 23) return 'evening';
  return 'night';
}

export default async function HomePage() {
  const site = readServerRuntimeConfig().siteUrl.replace(/\/+$/, '');
  return (
    <>
      <AlternateLinks path="/" />
      <JsonLd data={siteJsonLd(site, (await getTranslations('meta'))('description'))} />
      <ListPage kind="home">
        <HomeView
          heading={seoTranslator((await getLocale()) as Locale)('siteHeading')}
          greeting={tashkentGreeting()}
        />
      </ListPage>
    </>
  );
}
