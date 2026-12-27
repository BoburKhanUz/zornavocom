import { haptics } from '@/lib/haptics';
import { useEffect, useRef } from 'react';
import { StyleSheet } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import { colors, HIT } from '@/theme';
import { Icon } from './Icon';
import { PressableScale } from './PressableScale';

/** Yurakcha: bosilganda "pop" animatsiyasi va haptik javob. */
export function HeartButton({
  liked,
  onToggle,
  size = 24,
  color = colors.text,
}: {
  liked: boolean;
  onToggle: () => void;
  size?: number;
  color?: string;
}) {
  const { t } = useTranslation();
  const reduce = useReducedMotion();
  const scale = useSharedValue(1);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (liked && !reduce)
      scale.value = withSequence(
        withTiming(1.35, { duration: 120 }),
        withSpring(1, { damping: 6, stiffness: 260 }),
      );
  }, [liked, reduce, scale]);

  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  return (
    <PressableScale
      accessibilityLabel={liked ? t('player.unlike') : t('player.like')}
      accessibilityState={{ checked: liked }}
      accessibilityRole="togglebutton"
      onPress={() => {
        if (liked) haptics.light();
        else haptics.medium();
        onToggle();
      }}
      scaleTo={0.85}
      style={styles.btn}
    >
      <Animated.View style={style}>
        <Icon
          name={liked ? 'heart' : 'heart-outline'}
          size={size}
          color={liked ? colors.accent : color}
        />
      </Animated.View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  btn: { width: HIT, height: HIT, alignItems: 'center', justifyContent: 'center' },
});
