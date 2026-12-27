'use client';

import { maintenanceMessage } from '@zornavo/shared';
import { Wrench } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { usePublicSettings } from '@/lib/listener-config';

/** `settings.maintenance_mode` yoqilganda — sahifa tepasida ogohlantirish (admin xabari joriy tilda). */
export function MaintenanceBanner() {
  const t = useTranslations('listener.maintenance');
  const locale = useLocale();
  const settings = usePublicSettings();
  if (!settings.maintenance_mode.enabled) return null;
  const message = maintenanceMessage(settings, locale) ?? t('fallback');
  return (
    <section
      role="status"
      aria-label={t('title')}
      className="mx-4 mb-2 mt-3 flex items-start gap-3 rounded-2xl border border-accent/40 bg-accent/10 p-4 text-sm text-fg md:mx-6 print:hidden"
    >
      <Wrench className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden />
      <p className="flex-1">
        <span className="font-semibold">{t('title')}. </span>
        {message}
      </p>
    </section>
  );
}
