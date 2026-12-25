import { formatDate, type PresaleCard } from '@zornavo/shared';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Cover } from '@/components/ui/Cover';
import { HorizontalList } from '@/components/Cards';
import { Icon } from '@/components/ui/Icon';
import { PressableScale } from '@/components/ui/PressableScale';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Text } from '@/components/ui/Text';
import { usePublicSettings } from '@/features/listener/clientConfig';
import { colors, radius } from '@/theme';
import { presaleApi, presaleKeys } from './api';
import { usePresaleT } from './i18n';

/**
 * "Erta tinglash" ilova ichidagi kirish nuqtalari (avval faqat `/presale/<id>` chuqur havolasi bor edi): bosh sahifa
 * "Premyeralar" javoni va premyera kartasi, artist va reliz sahifalaridagi banner. `presale_enabled` o'chiq bo'lsa —
 * hech narsa ko'rinmaydi va so'rov yuborilmaydi. Ma'lumot: `GET /presales/premieres` (sotuvdagi va yaqinlashayotgan).
 */
export function useActivePresales(): PresaleCard[] {
  const enabled = usePublicSettings().presale_enabled === true;
  const q = useQuery({
    queryKey: presaleKeys.premieres,
    queryFn: () => presaleApi().premieres(),
    enabled,
    staleTime: 60_000,
  });
  return enabled ? (q.data ?? []) : [];
}

/** Faol presale qidirish (sof funksiya — testlanadi). Sotuvdagi (`live`) birinchi, keyin eng yaqin premyera. */
export function findPresale(
  cards: readonly PresaleCard[],
  by: { albumId?: string; artistId?: string },
): PresaleCard | null {
  const match = cards.filter(
    (c) =>
      (by.albumId ? c.albumId === by.albumId : true) &&
      (by.artistId ? c.artistId === by.artistId : true),
  );
  if (!by.albumId && !by.artistId) return null;
  return (
    [...match].sort(
      (a, b) =>
        Number(b.status === 'live') - Number(a.status === 'live') ||
        Date.parse(a.premiereAt) - Date.parse(b.premiereAt),
    )[0] ?? null
  );
}

export const presaleHref = (id: string) => `/presale/${id}` as const;

export function usePresaleFor(by: { albumId?: string; artistId?: string }): PresaleCard | null {
  return findPresale(useActivePresales(), by);
}

/** Bosh sahifa "Premyeralar" javoni (bo'sh yoki bayroq o'chiq — ko'rinmaydi). */
export function PremieresShelf({ cardSize }: { cardSize: number }) {
  const { t } = usePresaleT();
  const cards = useActivePresales();
  if (!cards.length) return null;
  return (
    <View testID="premieres-shelf">
      <SectionHeader title={t('premieres')} />
      <HorizontalList
        data={cards}
        keyOf={(c) => c.id}
        renderItem={(c) => (
          <PressableScale
            style={{ width: cardSize }}
            onPress={() => router.push(presaleHref(c.id))}
            accessibilityRole="link"
            accessibilityLabel={`${t('title')}: ${c.title}, ${c.artistName}`}
            testID="premiere-card"
          >
            <View>
              <Cover uri={c.coverUrl} size={cardSize} radius={8} />
              <View style={styles.pill}>
                <Text variant="overline" color={colors.accent} style={styles.pillText}>
                  {c.status === 'live' ? t('live') : t('soon')}
                </Text>
              </View>
            </View>
            <Text variant="label" numberOfLines={1} style={styles.cardTitle}>
              {c.title}
            </Text>
            <Text variant="caption" numberOfLines={1}>
              {c.artistName}
            </Text>
          </PressableScale>
        )}
      />
    </View>
  );
}

/** Artist / reliz sahifasidagi banner: faol presale bo'lsa — "Erta tinglash" sahifasiga havola. */
export function PresaleEntryBanner({ albumId, artistId }: { albumId?: string; artistId?: string }) {
  const { t, locale } = usePresaleT();
  const card = usePresaleFor({ albumId, artistId });
  if (!card) return null;
  // Umumiy formatlagich (Toshkent vaqti): ICU'da `uz` oy nomlari bo'lmagan muhitda "M12 28" chiqardi.
  const date = formatDate(card.premiereAt, locale, { year: false });
  return (
    <PressableScale
      style={styles.banner}
      scaleTo={0.985}
      onPress={() => router.push(presaleHref(card.id))}
      accessibilityRole="link"
      accessibilityLabel={`${t('title')}: ${card.title}. ${t('entryCta')}`}
      testID="presale-entry"
    >
      <Cover uri={card.coverUrl} size={56} radius={radius.sm} />
      <View style={styles.bannerText}>
        <Text variant="overline" color={colors.accent}>
          {t('title')}
        </Text>
        <Text variant="bodyStrong" numberOfLines={1}>
          {card.title}
        </Text>
        <Text variant="caption" numberOfLines={1}>
          {t('entryCta')}
        </Text>
        <Text variant="caption" numberOfLines={1}>
          {t('premiereAt', { date })}
        </Text>
      </View>
      <Icon name="chevron-forward" size={20} color={colors.textSecondary} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  pill: {
    position: 'absolute',
    left: 6,
    top: 6,
    backgroundColor: 'rgba(0,0,0,0.7)',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  pillText: { fontSize: 10 },
  cardTitle: { marginTop: 8 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 16,
    marginVertical: 8,
    padding: 12,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.accent,
  },
  bannerText: { flex: 1, gap: 2 },
});
