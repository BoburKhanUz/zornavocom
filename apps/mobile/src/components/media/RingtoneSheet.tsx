import { RINGTONE_FORMATS, type RingtoneFormat, type RingtoneSummary } from '@zornavo/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { File, Paths } from 'expo-file-system';
import { router } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useState } from 'react';
import {
  Alert,
  AppState,
  PermissionsAndroid,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { api } from '@/api';
import { isApiError } from '@/api/errors';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Cover } from '@/components/ui/Cover';
import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { formatCount } from '@/lib/format';
import { recommendedRingtoneFormat, ringtoneShareType, safeFileName } from '@/lib/media';
import {
  androidSetFormat,
  createRingtoneSetter,
  RingtoneSetError,
  waitForActive,
} from '@/features/ringtoneSetter';
import {
  nativeRingtone,
  RINGTONE_KINDS,
  type RingtoneKind,
} from '../../../modules/zornavo-ringtone';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { colors, radius } from '@/theme';

const quotaKey = ['ringtones', 'quota'] as const;

async function downloadToCache(url: string, fileName: string): Promise<string> {
  const target = new File(Paths.cache, safeFileName(fileName));
  if (target.exists) target.delete();
  return (await File.downloadFileAsync(url, target)).uri;
}

/**
 * Faylni keshga yuklab, tizim ulashish oynasini ochadi: iOS'da «Fayllarga saqlash» / GarageBand,
 * Android'da fayl menejeri. Android'da "rington qilib o'rnatish" — `ZornavoRingtone` native moduli (pastda).
 */
async function saveAndShare(
  url: string,
  fileName: string,
  format: RingtoneFormat,
): Promise<'shared' | 'unavailable'> {
  const file = { uri: await downloadToCache(url, fileName) };
  if (!(await Sharing.isAvailableAsync())) return 'unavailable';
  const { mimeType, UTI } = ringtoneShareType(format);
  await Sharing.shareAsync(file.uri, { mimeType, UTI, dialogTitle: fileName });
  return 'shared';
}

export function RingtoneSheet({
  ringtone,
  onClose,
}: {
  ringtone: RingtoneSummary | null;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const authed = useAuth((s) => Boolean(s.user));
  const [format, setFormat] = useState<RingtoneFormat>(recommendedRingtoneFormat(Platform.OS));
  const [busy, setBusy] = useState(false);
  const quota = useQuery({
    queryKey: quotaKey,
    queryFn: api.ringtones.quota,
    enabled: Boolean(ringtone) && authed,
  });
  const q = quota.data;
  const exhausted = Boolean(q && !q.unlimited && (q.remaining ?? 0) <= 0);
  const formats = ringtone ? RINGTONE_FORMATS.filter((f) => ringtone.formats.includes(f)) : [];
  const recommended = recommendedRingtoneFormat(Platform.OS);
  const [kind, setKind] = useState<RingtoneKind>('ringtone');
  const [setting, setSetting] = useState(false);
  const setter = createRingtoneSetter({
    platform: Platform.OS,
    androidApi: Platform.OS === 'android' ? Number(Platform.Version) : 0,
    native: nativeRingtone,
    download: downloadToCache,
    requestStoragePermission: async () =>
      (await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.WRITE_EXTERNAL_STORAGE)) ===
      PermissionsAndroid.RESULTS.GRANTED,
    confirmOpenSettings: () =>
      new Promise<boolean>((resolve) =>
        Alert.alert(
          t('ringtone.writeSettingsTitle'),
          t('ringtone.writeSettingsBody'),
          [
            { text: t('ringtone.notNow'), style: 'cancel', onPress: () => resolve(false) },
            { text: t('ringtone.openSettings'), onPress: () => resolve(true) },
          ],
          { cancelable: true, onDismiss: () => resolve(false) },
        ),
      ),
    waitForForeground: () => waitForActive(AppState),
  });
  const setMode = setter.mode();

  /** Android: MediaStore + RingtoneManager; iOS: m4r + GarageBand yo'riqnomasi bilan ulashish oynasi. */
  const setAsRingtone = async () => {
    if (!ringtone) return;
    if (!authed) {
      onClose();
      router.push('/login');
      return;
    }
    if (setMode === 'ios_instructions') {
      Alert.alert(t('ringtone.iosSetTitle'), t('ringtone.iosSteps'), [
        { text: t('ringtone.notNow'), style: 'cancel' },
        { text: t('ringtone.iosShareM4r'), onPress: () => void runDownload('m4r') },
      ]);
      return;
    }
    const f = androidSetFormat(format, formats);
    if (!f) {
      toast({ message: t('ringtone.setUnsupported'), tone: 'error' });
      return;
    }
    setSetting(true);
    try {
      const res = await api.ringtones.download(ringtone.id, f);
      qc.setQueryData(quotaKey, res.quota);
      const r = await setter.set({
        url: res.url,
        fileName: res.fileName,
        title: ringtone.title,
        format: f,
        kind,
      });
      if (r === 'applied') toast({ message: t(`ringtone.applied_${kind}`), tone: 'success' });
      else if (r === 'saved')
        toast({ message: t('ringtone.savedToSystem'), tone: 'success', durationMs: 6000 });
    } catch (e) {
      if (isApiError(e) && e.code === 'RINGTONE_QUOTA_EXCEEDED') void quota.refetch();
      const message =
        isApiError(e) && e.code === 'RINGTONE_QUOTA_EXCEEDED'
          ? t('ringtone.quotaEmpty')
          : e instanceof RingtoneSetError && e.code === 'STORAGE_DENIED'
            ? t('ringtone.storageDenied')
            : t('ringtone.setFailed');
      toast({ message, tone: 'error' });
    } finally {
      setSetting(false);
    }
  };

  const download = () => runDownload(format);
  const runDownload = async (fmt: RingtoneFormat) => {
    if (!ringtone) return;
    if (!authed) {
      onClose();
      router.push('/login');
      return;
    }
    setBusy(true);
    try {
      const res = await api.ringtones.download(ringtone.id, fmt);
      qc.setQueryData(quotaKey, res.quota);
      const r = await saveAndShare(res.url, res.fileName, fmt);
      toast({
        message: r === 'shared' ? t('ringtone.saved') : t('ringtone.shareUnavailable'),
        tone: r === 'shared' ? 'success' : 'error',
      });
    } catch (e) {
      if (isApiError(e) && e.code === 'RINGTONE_QUOTA_EXCEEDED') void quota.refetch();
      toast({
        message:
          isApiError(e) && e.code === 'RINGTONE_QUOTA_EXCEEDED'
            ? t('ringtone.quotaEmpty')
            : t('media.error'),
        tone: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet visible={Boolean(ringtone)} onClose={onClose} scrollable={false}>
      {ringtone ? (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
          <View style={styles.head}>
            <Cover uri={ringtone.coverUrl} size={56} radius={8} />
            <View style={styles.flex}>
              <Text variant="overline">{t('ringtone.title')}</Text>
              <Text variant="subheading" numberOfLines={2}>
                {ringtone.title}
              </Text>
            </View>
          </View>
          <Text variant="label" style={styles.label}>
            {t('ringtone.format')}
          </Text>
          <View accessibilityRole="radiogroup" style={styles.formats}>
            {formats.map((f) => {
              const selected = f === format;
              return (
                <Pressable
                  key={f}
                  onPress={() => setFormat(f)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  style={[styles.format, selected && styles.formatOn]}
                  testID={`ringtone-format-${f}`}
                >
                  <Icon
                    name={selected ? 'radio-button-on' : 'radio-button-off'}
                    size={20}
                    color={selected ? colors.accent : colors.textSecondary}
                  />
                  <Text variant="bodyStrong">{f.toUpperCase()}</Text>
                  <Text variant="caption" style={styles.flex}>
                    {f === 'm4r' ? t('ringtone.forIphone') : t('ringtone.forAndroid')}
                  </Text>
                  {f === recommended ? (
                    <Text variant="caption" style={styles.badge}>
                      {t('ringtone.recommended')}
                    </Text>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
          {!authed ? (
            <Text variant="caption" style={styles.quota}>
              {t('ringtone.loginRequired')}
            </Text>
          ) : q ? (
            <Text variant="caption" style={[styles.quota, exhausted && { color: colors.error }]}>
              {q.unlimited
                ? t('ringtone.quotaUnlimited')
                : exhausted
                  ? t('ringtone.quotaEmpty')
                  : t('ringtone.quotaLeft', {
                      remaining: q.remaining ?? 0,
                      limit: q.limit ?? 0,
                      days: q.periodDays,
                    })}
            </Text>
          ) : null}
          {q && !q.unlimited ? (
            <Text variant="caption" style={styles.hint}>
              {t('ringtone.redownloadFree')}
            </Text>
          ) : null}
          <Button
            title={busy ? t('ringtone.preparing') : t('ringtone.download')}
            icon="download-outline"
            loading={busy}
            disabled={!formats.length || setting}
            onPress={() => void download()}
            fullWidth
            style={styles.btn}
            testID="ringtone-download"
          />
          {setMode === 'native' ? (
            <>
              <Text variant="label" style={styles.label}>
                {t('ringtone.setAs')}
              </Text>
              <View accessibilityRole="radiogroup" style={styles.kinds}>
                {RINGTONE_KINDS.map((k) => {
                  const selected = k === kind;
                  return (
                    <Pressable
                      key={k}
                      onPress={() => setKind(k)}
                      accessibilityRole="radio"
                      accessibilityState={{ selected }}
                      style={[styles.kind, selected && styles.formatOn]}
                      testID={`ringtone-kind-${k}`}
                    >
                      <Icon
                        name={
                          k === 'ringtone'
                            ? 'call-outline'
                            : k === 'notification'
                              ? 'notifications-outline'
                              : 'alarm-outline'
                        }
                        size={18}
                        color={selected ? colors.accent : colors.textSecondary}
                      />
                      <Text variant="caption" style={selected ? styles.kindOn : undefined}>
                        {t(`ringtone.kind_${k}`)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <Button
                title={t('ringtone.setButton')}
                kind="secondary"
                icon="musical-note-outline"
                loading={setting}
                disabled={!formats.length || busy}
                onPress={() => void setAsRingtone()}
                fullWidth
                style={styles.btn}
                testID="ringtone-set"
              />
            </>
          ) : setMode === 'ios_instructions' ? (
            <Button
              title={t('ringtone.iosSetButton')}
              kind="secondary"
              icon="musical-note-outline"
              disabled={!formats.includes('m4r') || busy}
              onPress={() => void setAsRingtone()}
              fullWidth
              style={styles.btn}
              testID="ringtone-set"
            />
          ) : null}
          {exhausted ? (
            <Button
              title={t('ringtone.goPremium')}
              kind="secondary"
              onPress={() => {
                onClose();
                router.push('/premium');
              }}
              fullWidth
              style={styles.btn}
            />
          ) : null}
          <Text variant="label" style={styles.label}>
            {t('ringtone.howTo')}
          </Text>
          <View style={styles.howto}>
            <Text variant="body">
              {Platform.OS === 'android' ? t('ringtone.androidSteps') : t('ringtone.iosSteps')}
            </Text>
          </View>
          <Text variant="caption" style={styles.hint}>
            {t('ringtone.downloads', { count: formatCount(ringtone.downloadCount, i18n.language) })}
          </Text>
        </ScrollView>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  scroll: { maxHeight: 620 },
  content: { paddingHorizontal: 20, paddingBottom: 12 },
  flex: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8 },
  label: { marginTop: 16, marginBottom: 8 },
  formats: { gap: 8 },
  format: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    minHeight: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  formatOn: { borderColor: colors.accent, backgroundColor: 'rgba(250,204,21,0.08)' },
  badge: { color: colors.accent },
  quota: { marginTop: 14 },
  hint: { marginTop: 6, color: colors.textMuted },
  btn: { marginTop: 14 },
  howto: { padding: 14, borderRadius: radius.md, backgroundColor: colors.surfaceRaised },
  kinds: { flexDirection: 'row', gap: 8 },
  kind: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minHeight: 56,
    paddingHorizontal: 6,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  kindOn: { color: colors.accent },
});
