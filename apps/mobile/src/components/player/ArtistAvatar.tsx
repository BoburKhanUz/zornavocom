import type { ArtistSummary } from '@zornavo/shared';
import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { PressableScale } from '@/components/ui/PressableScale';
import { Text } from '@/components/ui/Text';
import { darken, getCoverColor } from '@/lib/coverColor';

/** Ism bosh harflari (ikki so'z — ikki harf). Testlanadi. */
export function artistInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const pick = (w: string) => Array.from(w)[0] ?? '';
  return (
    parts.length > 1 ? pick(parts[0]!) + pick(parts[parts.length - 1]!) : pick(parts[0] ?? '')
  ).toUpperCase();
}

/**
 * To'liq pleyer: sarlavha yonidagi kichik dumaloq artist rasmi (bir nechta ijrochi — birinchisi). Rasm bo'lmasa yoki
 * yuklanmasa — muqova rangidagi doira va bosh harflar. Bosilganda artist sahifasi (pleyer oldin yopiladi).
 */
export function ArtistAvatar({
  artists,
  coverUrl,
  size = 40,
  onPress,
}: {
  artists: ArtistSummary[];
  coverUrl: string | null | undefined;
  size?: number;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const artist = artists[0];
  const [failed, setFailed] = useState(false);
  if (!artist) return null;
  const uri = failed ? null : artist.avatarUrl;
  const bg = darken(getCoverColor(coverUrl), 0.15);
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="link"
      accessibilityLabel={t('player.artistAvatar', { name: artist.name })}
      scaleTo={0.92}
      hitSlop={4}
      testID="player-artist-avatar"
      style={[styles.ring, { width: size + 4, height: size + 4, borderRadius: (size + 4) / 2 }]}
    >
      <View
        style={[
          styles.circle,
          { width: size, height: size, borderRadius: size / 2, backgroundColor: bg },
        ]}
      >
        {uri ? (
          <Image
            source={{ uri }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            transition={160}
            cachePolicy="memory-disk"
            onError={() => setFailed(true)}
          />
        ) : (
          <Text
            variant="label"
            color="#fff"
            style={{ fontSize: Math.round(size * 0.38), lineHeight: Math.round(size * 0.46) }}
            maxFontSizeMultiplier={1}
            testID="player-artist-initials"
          >
            {artistInitials(artist.name)}
          </Text>
        )}
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  ring: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  circle: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
});
