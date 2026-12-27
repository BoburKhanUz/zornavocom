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
import { qualityAllowed, SELECTABLE_QUALITIES, type SelectableQuality } from '@/features/quality';
import { useEffectiveQuality } from '@/features/useQuality';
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
    toast({
      message: v === null ? t('profile.sleepCancelled') : t('profile.sleepSet', { label }),
      tone: 'success',
    });
  };
  return (
    <View>
      <Text variant="heading" style={styles.title} accessibilityRole="header">
        {t('profile.sleepTimer')}
      </Text>
      {endsAt ? (
        <Text variant="caption" style={styles.hint}>
          {t('profile.sleepActive', {
            time: new Date(endsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          })}
        </Text>
      ) : null}
      {SLEEP_OPTIONS.map((m) => {
        const label = t('common.minutes', { count: m });
        return (
          <SheetRow key={m} icon="time-outline" label={label} onPress={() => choose(m, label)} />
        );
      })}
      <SheetRow
        icon="musical-note-outline"
        label={t('profile.sleepEndOfTrack')}
        selected={atEnd}
        onPress={() => choose('end', t('profile.sleepEndOfTrack'))}
      />
      {endsAt || atEnd ? (
        <SheetRow
          icon="close-circle-outline"
          destructive
          label={t('profile.sleepOff')}
          onPress={() => choose(null, '')}
        />
      ) : null}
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
  const pref = useSettings((s) => s.audioQuality);
  const setQuality = useSettings((s) => s.setAudioQuality);
  const authed = useAuth((s) => s.status === 'authed');
  // Tarif chegarasi: bepul tarifda "Yuqori" qulflangan (server baribir cheklaydi — bu faqat UI'da halollik).
  // Belgilangan qator — amaldagi sifat (tanlov ∧ chegara; `auto` → eng yuqori ruxsat etilgan).
  const { quality, max } = useEffectiveQuality();
  const choose = (q: SelectableQuality) => {
    if (!qualityAllowed(q, max)) {
      onClose();
      openPremiumUpsell('quality');
      return;
    }
    const prev = pref;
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
    <View testID="quality-sheet">
      <Text variant="heading" style={styles.title} accessibilityRole="header">
        {t('profile.audioQuality')}
      </Text>
      {SELECTABLE_QUALITIES.map((q) => {
        const allowed = qualityAllowed(q, max);
        return (
          <SheetRow
            key={q}
            testID={`quality-${q}`}
            label={t(`profile.quality_${q}`)}
            hint={t(`profile.qualityHint_${q}`)}
            selected={quality === q}
            trailing={allowed ? undefined : t('profile.qualityLocked')}
            onPress={() => choose(q)}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  title: { paddingHorizontal: 20, paddingBottom: 8 },
  hint: { paddingHorizontal: 20, paddingBottom: 8 },
});
