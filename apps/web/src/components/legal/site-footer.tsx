'use client';

import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { AppStoreLinks } from '@/components/listener/app-promo';
import { LEGAL_LINKS } from '@/lib/legal';

/** Futer: huquqiy hujjatlar havolalari (oferta, maxfiylik, cookie ...). */
export function SiteFooter() {
  const t = useTranslations('legal');
  const tr = useTranslations('recsInfo');
  return (
    <footer className="mx-auto mt-8 w-full max-w-[1680px] border-t border-line px-4 py-8 text-sm text-fg-3 md:px-6 print:hidden">
      <nav aria-label={t('documents')}>
        <ul className="flex flex-wrap gap-x-5 gap-y-2">
          {LEGAL_LINKS.map((l) => (
            <li key={l.slug}>
              <Link href={l.href} className="transition-colors hover:text-fg hover:underline">
                {t(l.key)}
              </Link>
            </li>
          ))}
          <li>
            <Link
              href="/how-recommendations-work"
              className="transition-colors hover:text-fg hover:underline"
            >
              {tr('title')}
            </Link>
          </li>
        </ul>
      </nav>
      <AppStoreLinks />
      <p className="mt-4">{t('footerRights', { year: new Date().getFullYear() })}</p>
    </footer>
  );
}
