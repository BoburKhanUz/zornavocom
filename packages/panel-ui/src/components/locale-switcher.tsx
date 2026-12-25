'use client';
import { Check, Languages } from 'lucide-react';
import { LOCALES } from '@zornavo/shared';
import { LOCALE_LABELS, useI18n } from '../i18n/provider';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from './menu';
import { cn } from '../lib/cn';

export function LocaleSwitcher({ compact }: { compact?: boolean }) {
  const { locale, setLocale, t } = useI18n();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          'inline-flex h-10 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-fg-muted hover:bg-bg-hover hover:text-fg [@media(pointer:coarse)]:min-h-[44px]',
        )}
        aria-label={
          compact ? t('common.language') : `${t('common.language')}: ${LOCALE_LABELS[locale].short}`
        }
      >
        <Languages className="size-4" aria-hidden />
        {!compact && <span>{LOCALE_LABELS[locale].short}</span>}
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuLabel>{t('common.language')}</DropdownMenuLabel>
        {LOCALES.map((l) => (
          <DropdownMenuItem key={l} onSelect={() => setLocale(l)} lang={l}>
            <span className="flex-1">{LOCALE_LABELS[l].name}</span>
            {l === locale && <Check className="text-accent" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
