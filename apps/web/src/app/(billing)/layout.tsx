import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getMessages } from 'next-intl/server';
import type { ReactNode } from 'react';
import { billingMessages } from '@/components/billing/i18n';
import { AppShell } from '@/components/layout/app-shell';
import { isLocale } from '@/i18n/config';

/** Billing sahifalari: umumiy xabarlarga `billing.*` nomlar maydoni qo'shiladi (alohida JSON fayllar). */
export default async function BillingLayout({ children }: { children: ReactNode }) {
  const locale = await getLocale();
  const messages = await getMessages();
  const billing = billingMessages[isLocale(locale) ? locale : 'uz-Latn'];
  return (
    <NextIntlClientProvider
      locale={locale}
      messages={{ ...messages, billing }}
      timeZone="Asia/Tashkent"
    >
      <AppShell>{children}</AppShell>
    </NextIntlClientProvider>
  );
}
