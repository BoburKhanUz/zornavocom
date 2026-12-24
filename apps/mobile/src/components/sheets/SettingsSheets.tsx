import { useQuery } from '@tanstack/react-query';
import { LOCALES } from '@zornavo/shared';
import { View, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import { api } from '@/api';
import { Text } from '@/components/ui/Text';
import { LOCALE_LABELS, setLocale } from '@/i18n';
import { usePlayer } from '@/player';
import { useAuth } from '@/stores/auth';
import { useSettings } from '@/stores/settings';
import { toast } from '@/stores/toast';
import { qualityAllowed } from '@/features/quality';
import { SheetRow } from './SheetRow';
import { openPremiumUpsell } from '@/stores/freeTier';

export const SLEEP_OPTIONS = [5, 15, 30, 45, 60] as const;

export function SleepTimerSheet({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const setSleepTimer = usePlayer((s) => s.setSleepTimer);
  const endsAt = usePlayer((s) => s.sleepTimerEndsAt);
  const atEnd = usePlayer((s) => s.sleepAtTrackEnd);
  const choose = (v: number | 'end' | null, label: string) => {
    setSleepTimer(v);
    onClose();
    toast({ message: v === null ? t('profile.sleepCancelled') : t('profile.sleepSet', { label }), tone: 'success' });
  };
  return (
    <View>
      <Text variant="heading" style={styles.title} accessibilityRole="header">
        {t('profile.sleepTimer')}
      </Text>
      {endsAt ? (
        <Text variant="caption" style={styles.hint}>
          {t('profile.sleepActive', { time: new Date(endsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) })}
        </Text>
      ) : null}
      {SLEEP_OPTIONS.map((m) => {
        const label = t('common.minutes', { count: m });
        return <SheetRow key={m} icon="time-outline" label={label} onPress={() => choose(m, label)} />;
      })}
      <SheetRow icon="musical-note-outline" label={t('profile.sleepEndOfTrack')} selected={atEnd} onPress={() => choose('end', t('profile.sleepEndOfTrack'))} />
      {endsAt || atEnd ? <SheetRow icon="close-circle-outline" destructive label={t('profile.sleepOff')} onPress={() => choose(null, '')} /> : null}
    </View>
  );
}

export function LanguageSheet({ onClose }: { onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const setPref = useSettings((s) => s.setLocale);
  return (
    <View>
      <Text variant="heading" style={styles.title} accessibilityRole="header">
        {t('profile.language')}
      </Text>
      {LOCALES.map((l) => (
        <SheetRow
          key={l}
          label={LOCALE_LABELS[l]}
          selected={i18n.language === l}
          onPress={() => {
            setPref(l);
            setLocale(l);
            onClose();
          }}
        />
      ))}
    </View>
  );
}

export function QualitySheet({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const quality = useSettings((s) => s.audioQuality);
  const setQuality = useSettings((s) => s.setAudioQuality);
  const authed = useAuth((s) => s.status === 'authed');
  // Tarif chegarasi: bepul tarifda "Yuqori" qulflangan (server baribir cheklaydi — bu faqat UI'da halollik)
  const ent = useQuery({ queryKey: ['entitlements'], queryFn: api.player.entitlements, enabled: authed, staleTime: 5 * 60_000 });
  const max = ent.data?.maxQuality;
  const choose = (q: 'low' | 'normal' | 'high') => {
    if (!qualityAllowed(q, max)) {
      onClose();
      openPremiumUpsell('quality');
      return;
    }
    const prev = quality;
    setQuality(q);
    onClose();
    // Sifat profilga yoziladi — stream server tarafida shu bo'yicha tanlanadi (boshqa qurilmalarda ham)
    if (authed)
      api.me.update({ audioQuality: q }).catch(() => {
        setQuality(prev);
        toast({ message: t('profile.qualitySaveFailed'), tone: 'error' });
      });
  };
  return (
    <View>
      <Text variant="heading" style={styles.title} accessibilityRole="header">
        {t('profile.audioQuality')}
      </Text>
      {(['low', 'normal', 'high'] as const).map((q) => (
        <SheetRow
          key={q}
          label={t(`profile.quality_${q}`)}
          hint={t(`profile.qualityHint_${q}`)}
          selected={quality === q && qualityAllowed(q, max)}
          trailing={qualityAllowed(q, max) ? undefined : t('profile.qualityLocked')}
          onPress={() => choose(q)}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  title: { paddingHorizontal: 20, paddingBottom: 8 },
  hint: { paddingHorizontal: 20, paddingBottom: 8 },
});
