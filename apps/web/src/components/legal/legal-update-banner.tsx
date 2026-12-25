'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Locale } from '@zornavo/shared';
import { ScrollText, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { formatLegalDate } from '@/lib/legal';
import { useAuth } from '@/stores/auth';

const dismissKey = (code: string, version: number) => `zv-legal-dismissed-${code}-${version}`;

/**
 * Huquqiy hujjat o'zgarishi banneri (13²-modda):
 *  - kirgan foydalanuvchi joriy (kuchga kirgan) oferta/maxfiylik versiyasini hali qabul qilmagan bo'lsa — "Roziman";
 *  - aks holda e'lon qilingan, lekin hali kuchga kirmagan yangi tahrir haqida xabar (sana + havola), yopsa bo'ladi.
 */
export function LegalUpdateBanner() {
  const t = useTranslations('legal');
  const locale = useLocale() as Locale;
  const authed = useAuth((s) => s.status === 'authenticated');
  const qc = useQueryClient();
  const pathname = usePathname();
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [done, setDone] = useState(false);

  const updates = useQuery({
    queryKey: ['legal', 'updates', locale],
    queryFn: () => api.legal.updates(locale),
    staleTime: 10 * 60_000,
  });
  const acceptance = useQuery({
    queryKey: ['legal', 'acceptance'],
    queryFn: () => api.legal.acceptance(),
    enabled: authed,
    staleTime: 10 * 60_000,
  });
  const accept = useMutation({
    mutationFn: () => api.legal.accept(),
    onSuccess: (data) => {
      qc.setQueryData(['legal', 'acceptance'], data);
      setDone(true);
    },
  });

  useEffect(() => {
    try {
      const keys = (updates.data ?? [])
        .map((u) => dismissKey(u.code, u.version))
        .filter((k) => localStorage.getItem(k) === '1');
      setDismissed(new Set(keys));
    } catch {
      /* localStorage yo'q */
    }
  }, [updates.data]);

  const box =
    'mx-4 mb-2 mt-3 flex items-start gap-3 rounded-2xl border border-accent/40 bg-accent/10 p-4 text-sm text-fg md:mx-6 print:hidden';

  if (authed && (acceptance.data?.needsAcceptance || done)) {
    const required = acceptance.data?.items.find((i) => i.required);
    return (
      <section role="region" aria-label={t('bannerRegion')} className={box}>
        <ScrollText className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden />
        {done && !acceptance.data?.needsAcceptance ? (
          <p className="flex-1" role="status">
            {t('bannerAccepted')}
          </p>
        ) : (
          <div className="flex flex-1 flex-wrap items-center gap-3">
            <p className="min-w-0 flex-1">{t('bannerAcceptRequired')}</p>
            <Link
              href={`/${required?.slug ?? 'terms'}`}
              className="font-medium text-accent underline underline-offset-2"
            >
              {t('bannerMore')}
            </Link>
            <button
              type="button"
              disabled={accept.isPending}
              onClick={() => accept.mutate()}
              className="rounded-full bg-accent px-4 py-2 font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60"
            >
              {t('bannerAccept')}
            </button>
          </div>
        )}
      </section>
    );
  }

  // Hujjat sahifasining o'zida xabar matn ustida ko'rsatiladi — banner takrorlanmaydi.
  const item = (updates.data ?? []).find(
    (u) => !dismissed.has(dismissKey(u.code, u.version)) && pathname !== `/${u.slug}`,
  );
  if (!item) return null;
  const close = () => {
    try {
      localStorage.setItem(dismissKey(item.code, item.version), '1');
    } catch {
      /* e'tiborsiz */
    }
    setDismissed((s) => new Set(s).add(dismissKey(item.code, item.version)));
  };
  return (
    <section role="region" aria-label={t('bannerRegion')} className={box}>
      <ScrollText className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden />
      <p className="min-w-0 flex-1">
        {t('bannerUpcoming', {
          title: item.title,
          date: formatLegalDate(item.effectiveAt, locale),
        })}{' '}
        <Link
          href={`/${item.slug}`}
          className="font-medium text-accent underline underline-offset-2"
        >
          {t('bannerMore')}
        </Link>
      </p>
      <button
        type="button"
        onClick={close}
        aria-label={t('bannerDismiss')}
        className="rounded-full p-1 text-fg-2 hover:bg-hover hover:text-fg"
      >
        <X className="size-4" aria-hidden />
      </button>
    </section>
  );
}
