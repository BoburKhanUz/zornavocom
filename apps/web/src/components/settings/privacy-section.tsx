'use client';

import type { UserMe } from '@zornavo/shared';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { Section, Switch } from './controls';

/** Erta tinglash nishonlari ommaviy profilda ko'rinadimi: standart — ha (eski API javobida maydon bo'lmasa ham). */
export function supporterBadgesShown(
  user: Pick<UserMe, 'preferences'> | null | undefined,
): boolean {
  return user?.preferences?.showSupporterBadges !== false;
}

/**
 * Maxfiylik: qo'llab-quvvatlovchi nishonlarini ommaviy profilda ko'rsatish (`users.preferences.showSupporterBadges`,
 * `PATCH /me`). Faqat kirgan foydalanuvchi uchun. Optimistik: xato bo'lsa eski holat qaytadi.
 */
export function PrivacySection() {
  const t = useTranslations('settings');
  const user = useAuth((s) => s.user);
  const setUser = useAuth((s) => s.setUser);
  const [pending, setPending] = useState<boolean | null>(null);
  if (!user) return null;
  const shown = pending ?? supporterBadgesShown(user);

  const change = (v: boolean) => {
    setPending(v);
    void api
      .updateMe({ showSupporterBadges: v })
      .then((u) => {
        setUser(u);
        toast({ message: t('saved') });
      })
      .catch(() => toast({ message: t('saveFailed'), tone: 'error' }))
      .finally(() => setPending(null));
  };

  return (
    <Section title={t('publicProfile')}>
      <div data-testid="settings-supporter-badges">
        <Switch
          checked={shown}
          onChange={change}
          label={t('supporterBadges')}
          hint={t('supporterBadgesHint')}
        />
      </div>
    </Section>
  );
}
