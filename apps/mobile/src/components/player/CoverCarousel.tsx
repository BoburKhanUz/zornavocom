import { useEffect, useLayoutEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { Cover } from '@/components/ui/Cover';
import { skipNext } from '@/features/playback';
import { haptics } from '@/lib/haptics';
import { playerStore, usePlayer } from '@/player';
import type { QueueItem } from '@/player/types';
import { radius } from '@/theme';
import { coverSlots, swipeTarget } from './coverSwipe';

const SETTLE = { damping: 24, stiffness: 220, mass: 0.8 };

function Slot({
  item,
  at,
  page,
  size,
  offset,
  current,
}: {
  item: QueueItem;
  at: number;
  page: number;
  size: number;
  offset: SharedValue<number>;
  current: boolean;
}) {
  const { t } = useTranslation();
  const style = useAnimatedStyle(() => {
    const x = at * page + offset.value;
    const away = Math.abs(x) / page;
    return {
      opacity: interpolate(away, [0, 1], [1, 0.45], Extrapolation.CLAMP),
      transform: [
        { translateX: x },
        { scale: interpolate(away, [0, 1], [1, 0.88], Extrapolation.CLAMP) },
      ],
    };
  });
  return (
    <Animated.View
      style={[styles.slot, { width: size, height: size }, style]}
      importantForAccessibility={current ? 'yes' : 'no-hide-descendants'}
      accessibilityElementsHidden={!current}
      aria-hidden={!current}
      testID={current ? 'player-cover' : undefined}
    >
      <Cover
        uri={item.coverUrl}
        size={size}
        radius={radius.lg}
        label={current ? t('a11y.cover', { title: item.title }) : undefined}
      />
    </Animated.View>
  );
}

/**
 * To'liq pleyer muqovasi: barmoq bilan chapga surilsa — keyingi, o'ngga — oldingi trek. Qo'shni muqovalar barmoq ortidan
 * keladi; yetarlicha surilmasa yoki o'tishga ruxsat bo'lmasa (skip limiti) muqova joyiga qaytadi. Tugma bilan
 * almashtirilganda ham shu harakat ko'rinadi. Pastga surish (pleyerni yopish) tashqi jestda qoladi.
 */
export function CoverCarousel({ size, width }: { size: number; width: number }) {
  const queue = usePlayer((s) => s.queue);
  const index = usePlayer((s) => s.index);
  const repeat = usePlayer((s) => s.repeat);
  const reduce = useReducedMotion();
  // Qo'shni muqova tinch holatda ekran chetidan sal tashqarida turadi: qisqa surishdayoq ko'rinadi.
  const page = Math.ceil((width + size) / 2) + 8;
  const slots = coverSlots(queue.length, index, repeat === 'all');
  const hasPrev = slots.prev !== null;
  const hasNext = slots.next !== null;
  const item = queue[index];

  const offset = useSharedValue(-index * page);
  const start = useSharedValue(0);
  const busy = useSharedValue(false);

  /** Barmoq bilan boshlangan o'tish yo'nalishi (0 — yo'q). */
  const swiped = useRef<1 | -1 | 0>(0);
  const last = useRef({ index, page, id: item?.id });
  useLayoutEffect(() => {
    const was = last.current;
    last.current = { index, page, id: item?.id };
    const home = -index * page;
    // Surib o'tilgan: muqova allaqachon o'z joyiga ketyapti
    if (swiped.current !== 0 && was.page === page && index - was.index === swiped.current) return;
    // Faqat qo'shni trekka o'tish suriladi; navbat qayta tuzilsa, uzoq sakrash yoki o'lcham o'zgarsa — darhol joyida.
    const slide =
      !reduce &&
      swiped.current === 0 &&
      was.page === page &&
      was.id !== item?.id &&
      Math.abs(was.index - index) === 1;
    offset.value = slide
      ? withTiming(home, { duration: 280, easing: Easing.out(Easing.cubic) })
      : home;
  }, [index, page, item?.id, offset, reduce]);

  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const commit = async (dir: 1 | -1) => {
    haptics.tap();
    const before = playerStore.getState().index;
    swiped.current = dir;
    let moved = false;
    try {
      if (dir === 1) moved = await skipNext();
      else {
        await playerStore.getState().previous({ skipRestart: true });
        moved = true;
      }
    } finally {
      busy.value = false;
      setTimeout(() => (swiped.current = 0), 0); // effekt ulgursin
      // Indeks o'zgargan bo'lsa joyini yuqoridagi effekt qo'ygan; o'zgarmagan bo'lsa (limit, bitta trek) — qaytariladi.
      if (alive.current && playerStore.getState().index === before) {
        const home = -before * last.current.page;
        offset.value = moved || reduce ? home : withSpring(home, SETTLE);
      }
    }
  };
  const settle = (dir: 1 | -1) => void commit(dir).catch(() => undefined);

  const pan = usePanGesture({
    enabled: !item?.ad,
    activeOffsetX: [-12, 12],
    failOffsetY: [-14, 14],
    onActivate: () => {
      'worklet';
      start.value = -index * page;
    },
    onUpdate: (e) => {
      'worklet';
      if (busy.value) return;
      const open = e.translationX < 0 ? hasNext : hasPrev;
      // Boshqa trek yo'q tomonga — taranglik bilan
      offset.set(start.value + (open ? e.translationX : e.translationX * 0.2));
    },
    onDeactivate: (e) => {
      'worklet';
      if (busy.value) return;
      const dir = swipeTarget(e.translationX, e.velocityX, size, hasPrev, hasNext);
      if (dir === 0) {
        offset.set(withSpring(-index * page, SETTLE));
        return;
      }
      busy.value = true;
      offset.set(
        withTiming(-(index + dir) * page, {
          duration: reduce ? 0 : 220,
          easing: Easing.out(Easing.cubic),
        }),
      );
      runOnJS(settle)(dir);
    },
  });

  if (!item) return null;
  const visible: [number, number | null][] = [
    [index - 1, slots.prev],
    [index, index],
    [index + 1, slots.next],
  ];
  return (
    <GestureDetector gesture={pan}>
      <View style={[styles.wrap, { height: size }]} testID="player-cover-swipe">
        {visible.map(([at, q]) => {
          const it = q === null ? undefined : queue[q];
          return it ? (
            <Slot
              key={`${at}:${it.id}`}
              item={it}
              at={at}
              page={page}
              size={size}
              offset={offset}
              current={at === index}
            />
          ) : null;
        })}
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  wrap: { width: '100%', alignItems: 'center', justifyContent: 'center' },
  slot: {
    position: 'absolute',
    borderRadius: radius.lg,
    shadowColor: '#000',
    shadowOpacity: 0.45,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 12,
  },
});
