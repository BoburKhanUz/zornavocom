'use client';

import type { UserMe } from '@zornavo/shared';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { qk } from '@/lib/query-keys';
import { sk } from '@/lib/social-keys';
import { useAuth } from '@/stores/auth';
import { useSettings } from '@/stores/settings';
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

/** Shaxsiy tavsiyalar yoqiqmi: standart — ha (eski API javobida maydon bo'lmasa ham). */
export function personalRecsOn(user: Pick<UserMe, 'preferences'> | null | undefined): boolean {
  return user?.preferences?.personalizedRecommendations !== false;
}

/**
 * Shaxsiy tavsiyalar (`users.preferences.personalizedRecommendations`, `PATCH /me`). Cheklovni server qo'llaydi;
 * bu yerda faqat tanlov yuboriladi va ekrandagi eski tavsiyalar darhol almashtiriladi.
 */
export function RecommendationsPrivacySection() {
  const t = useTranslations('settings');
  const qc = useQueryClient();
  const user = useAuth((s) => s.user);
  const setUser = useAuth((s) => s.setUser);
  const [pending, setPending] = useState<boolean | null>(null);
  if (!user) return null;

  const change = (v: boolean) => {
    if (pending !== null) return;
    setPending(v);
    void api
      .updateMe({ personalizedRecommendations: v })
      .then((u) => {
        setUser(u);
        // Keshdagi eski (shaxsiy yoki umumiy) tanlov qolmasin
        qc.removeQueries({ queryKey: sk.recommendations });
        qc.removeQueries({ queryKey: sk.discoverWeekly });
        void qc.invalidateQueries({ queryKey: qk.home });
      })
      .catch(() => toast({ message: t('saveFailed'), tone: 'error' }))
      .finally(() => setPending(null));
  };

  return (
    <Section title={t('recommendations')}>
      <div data-testid="settings-personal-recs">
        <Switch
          checked={pending ?? personalRecsOn(user)}
          onChange={change}
          label={t('personalRecs')}
          hint={t('personalRecsHint')}
        />
      </div>
      <Link
        href="/how-recommendations-work"
        className="flex min-h-14 items-center justify-between gap-3 font-medium hover:text-accent"
      >
        {t('howRecsWork')}
        <ChevronRight className="size-5 shrink-0 text-fg-3" aria-hidden />
      </Link>
    </Section>
  );
}

/** YouTube kliplariga berilgan ruxsat (shu qurilmada): yoqilsa ogohlantirish chiqmaydi, o'chirilsa yana so'raladi. */
export function YoutubePrivacySection() {
  const t = useTranslations('settings');
  const userId = useAuth((s) => s.user?.id);
  const consentId = useSettings((s) => s.youtubeConsentUserId);
  const setConsent = useSettings((s) => s.setYoutubeConsent);
  if (!userId) return null;
  return (
    <Section title={t('youtubeClips')}>
      <div data-testid="settings-youtube-consent">
        <Switch
          checked={consentId === userId}
          onChange={(v) => setConsent(v ? userId : null)}
          label={t('youtubeConsent')}
          hint={t('youtubeConsentHint')}
        />
      </div>
    </Section>
  );
}
