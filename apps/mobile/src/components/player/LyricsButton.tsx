import { useTranslation } from 'react-i18next';
import { IconButton } from '@/components/ui/IconButton';

/**
 * Ikkilamchi qatordagi "Qo'shiq matni" tugmasi. Trek ma'lumoti yuklanguncha yoki matn yo'q bo'lsa — o'chiq
 * (ekran o'quvchiga "matn yo'q" deyiladi). Bayroq (`listener.lyrics`) o'chiq bo'lsa umuman ko'rsatilmaydi.
 */
export function LyricsButton({
  enabled,
  hasLyrics,
  color,
  onPress,
}: {
  enabled: boolean;
  hasLyrics: boolean;
  color: string;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  if (!enabled) return null;
  return (
    <IconButton
      icon="document-text-outline"
      label={hasLyrics ? t('player.lyrics') : t('player.noLyricsShort')}
      color={color}
      size={22}
      disabled={!hasLyrics}
      onPress={onPress}
      testID="player-lyrics"
    />
  );
}
