import type { StyleProp, ViewStyle } from 'react-native';
import { useTranslation } from 'react-i18next';
import { IconButton } from '@/components/ui/IconButton';

/** Ikkilamchi qatordagi "Qo'shiq matni" tugmasi. Matn yo'q yoki bayroq (`listener.lyrics`) o'chiq bo'lsa ko'rsatilmaydi. */
export function LyricsButton({
  visible,
  color,
  onPress,
  style,
}: {
  visible: boolean;
  color: string;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const { t } = useTranslation();
  if (!visible) return null;
  return (
    <IconButton
      icon="document-text-outline"
      label={t('player.lyrics')}
      color={color}
      size={22}
      onPress={onPress}
      testID="player-lyrics"
      style={style}
    />
  );
}
