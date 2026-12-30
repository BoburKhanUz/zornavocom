import { Linking, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Text } from '@/components/ui/Text';

const POLICY_URL = 'https://policies.google.com/privacy';

/**
 * YouTube klipi oldidan ogohlantirish: IP va qurilma ma'lumoti Google'ga uzatilishi. «Davom etish» bosilmaguncha
 * WebView ochilmaydi. Balandlik matnga moslashadi (katta shrift, kichik ekran).
 */
export function YoutubeNotice({
  onContinue,
  onCancel,
}: {
  onContinue: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  return (
    <View style={styles.box} testID="youtube-notice">
      <Text variant="subheading" accessibilityRole="header" style={styles.center}>
        {t('media.youtubeNoticeTitle')}
      </Text>
      <Text variant="body" style={styles.center}>
        {t('media.youtubeNoticeText')}
      </Text>
      <View style={styles.actions}>
        <Button
          title={t('media.youtubeNoticeContinue')}
          onPress={onContinue}
          testID="youtube-continue"
        />
        <Button title={t('media.youtubeNoticeCancel')} kind="secondary" onPress={onCancel} />
      </View>
      {/* Button o'zi chapga tortiladi — markazlash uchun qator ichida */}
      <View style={styles.actions}>
        <Button
          title={t('media.youtubeNoticePolicy')}
          kind="ghost"
          onPress={() => void Linking.openURL(POLICY_URL)}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    width: '100%',
    minHeight: 200,
    padding: 16,
    gap: 10,
    backgroundColor: '#000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: { textAlign: 'center' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10 },
});
