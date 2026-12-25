'use client';

import { ChevronRight, LifeBuoy, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useId } from 'react';
import { useAuth } from '@/stores/auth';

/** Sozlamalar: "Maxfiylik va maʼlumotlar" va "Yordam" sahifalariga havolalar. */
export function AccountLinks() {
  const t = useTranslations('account.links');
  const user = useAuth((s) => s.user);
  const id = useId();
  if (!user) return null;
  const items = [
    {
      href: '/settings/privacy',
      icon: ShieldCheck,
      title: t('privacy'),
      hint: t('privacyHint'),
      testId: 'settings-privacy-link',
    },
    {
      href: '/support',
      icon: LifeBuoy,
      title: t('support'),
      hint: t('supportHint'),
      testId: 'settings-support-link',
    },
  ];
  return (
    <section
      aria-labelledby={id}
      className="rounded-2xl border border-white/[0.06] bg-surface p-3 md:p-4"
    >
      <h2 id={id} className="sr-only">
        {t('privacy')}
      </h2>
      <ul>
        {items.map(({ href, icon: Icon, title, hint, testId }) => (
          <li key={href}>
            <Link
              href={href}
              data-testid={testId}
              className="flex items-center gap-3 rounded-xl px-2 py-3 transition-colors hover:bg-white/[0.04]"
            >
              <Icon className="size-5 shrink-0 text-accent" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{title}</span>
                <span className="block text-sm text-fg-2">{hint}</span>
              </span>
              <ChevronRight className="size-5 text-fg-3" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
