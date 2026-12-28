'use client';

import { Home, LayoutGrid, Library, Search } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils/cn';

export function MobileNav() {
  const t = useTranslations('nav');
  const pathname = usePathname();
  const items = [
    { href: '/', icon: Home, label: t('home'), exact: true },
    { href: '/search', icon: Search, label: t('search') },
    { href: '/genres', icon: LayoutGrid, label: t('genres') },
    { href: '/library', icon: Library, label: t('library') },
  ];
  return (
    <nav
      aria-label={t('main')}
      className="print:hidden fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.06] bg-bg/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden"
    >
      <ul className="grid h-[var(--mobile-nav-h)] grid-cols-4">
        {items.map(({ href, icon: Icon, label, exact }) => {
          const active = exact
            ? pathname === href
            : pathname === href || pathname.startsWith(`${href}/`);
          return (
            <li key={href}>
              <Link
                href={href}
                prefetch
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex h-full flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors active:scale-95',
                  active ? 'text-accent' : 'text-fg-3 hover:text-fg',
                )}
              >
                <Icon className="size-6" strokeWidth={active ? 2.4 : 2} aria-hidden />
                <span className="max-w-full truncate px-1">{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
