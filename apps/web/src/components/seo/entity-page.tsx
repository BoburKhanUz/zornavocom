import type { Locale } from '@zornavo/shared';
import { getLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { describeEntity, entityPath, isGuestRequest } from '@/lib/metadata';
import { readServerRuntimeConfig } from '@/lib/runtime-config';
import { entityQueryKey, loadEntity, type EntityKind } from '@/lib/ssr/loaders';
import { entityJsonLd } from '@/lib/structured-data';
import { HydratedData } from './hydrated-data';
import { seoTranslator } from './i18n';
import { JsonLd } from './json-ld';

/**
 * Katalog sahifasi qobig'i. Mehmon (va robot) uchun ma'lumot HTML'da tayyor keladi; ma'lumot bo'lmasa "sahifa yo'q" + `noindex`.
 * Kirgan foydalanuvchida shaxsiy holat (yoqtirgan, 18+ filtri, o'z yopiq pleylisti) bor — unga ko'rinish avvalgidek
 * brauzerda o'z sessiyasi bilan yuklanadi.
 */
export async function EntityPage({
  kind,
  id,
  children,
}: {
  kind: EntityKind;
  id: string;
  children: ReactNode;
}) {
  if (!(await isGuestRequest())) return children;
  const locale = (await getLocale()) as Locale;
  const r = await loadEntity(kind, id, locale);
  if (r.status === 'not_found') notFound();
  if (r.status !== 'ok') return children;
  const site = readServerRuntimeConfig().siteUrl.replace(/\/+$/, '');
  const t = seoTranslator(locale);
  const seo = describeEntity(kind, r.data, t);
  return (
    <>
      <JsonLd
        data={entityJsonLd(kind, r.data, {
          site,
          locale,
          url: `${site}${entityPath(kind, seo.ref)}`,
          homeLabel: t('home'),
          description: seo.description,
        })}
      />
      <HydratedData queryKey={entityQueryKey(kind, id)} data={r.data} at={r.at}>
        {children}
      </HydratedData>
    </>
  );
}
