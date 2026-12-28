/** Umumiy UI komponentlari: tugma, ikonka-tugma, kartalar, plitka, holat ko'rinishlari, sarlavha (kichik ekran bilan). */
import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet, Text as RNText } from 'react-native';
import { ApiError } from '@/api/errors';
import { ActionsEnd } from '@/components/DetailLayout';
import { GenreTile } from '@/components/GenreTile';
import { ScreenHeader } from '@/components/ScreenHeader';
import { AiBadge } from '@/components/ui/AiBadge';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { PlayPauseButton } from '@/components/ui/PlayPauseButton';
import { EmptyState, ErrorState } from '@/components/ui/StateViews';
import { Text } from '@/components/ui/Text';
import { i18n } from '@/i18n';
import { HIT } from '@/theme';
import { setWindow } from '../helpers/window';

jest.mock('react-native-reanimated', () => jest.requireActual('../helpers/reanimatedMock'));

const style = (testID: string) =>
  StyleSheet.flatten(screen.getByTestId(testID).props.style) as Record<string, unknown>;

beforeAll(() => i18n.changeLanguage('uz-Latn'));
beforeEach(() => setWindow(393, 852));

describe('AiBadge', () => {
  it('artist va qo`shiq uchun ekran o`quvchiga alohida o`qiladi', async () => {
    await render(<AiBadge kind="artist" />);
    expect(screen.getByLabelText('AI artist')).toBeTruthy();
    await render(<AiBadge />);
    expect(screen.getByLabelText('AI yaratgan qoʻshiq')).toBeTruthy();
    expect(screen.getByText('AI')).toBeTruthy();
  });
});

describe('Button', () => {
  it('bosiladi, nomi ekran o`quvchiga ko`rinadi', async () => {
    const onPress = jest.fn();
    await render(<Button title="Saqlash" onPress={onPress} testID="b" />);
    await fireEvent.press(screen.getByRole('button', { name: 'Saqlash' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it.each([{ disabled: true }, { loading: true }])('%o: bosilmaydi', async (props) => {
    const onPress = jest.fn();
    await render(<Button title="Saqlash" onPress={onPress} testID="b" {...props} />);
    await fireEvent.press(screen.getByTestId('b'));
    expect(onPress).not.toHaveBeenCalled();
    expect(screen.getByTestId('b').props.accessibilityState.disabled).toBe(true);
  });

  it.each(['sm', 'md', 'lg'] as const)(
    '%s: balandligi kamida 44, uzun yozuvda konteynerdan chiqmaydi',
    async (size) => {
      await render(<Button title="Rasmni almashtirish" size={size} testID="b" />);
      const s = style('b');
      expect(s.minHeight).toBeGreaterThanOrEqual(HIT);
      expect(s.height).toBeUndefined(); // belgilangan balandlik katta shriftda matnni kesardi
      expect(s.maxWidth).toBe('100%');
      expect(screen.getByText('Rasmni almashtirish').props.numberOfLines).toBe(2);
    },
  );
});

describe('IconButton va PlayPauseButton', () => {
  it('bosish maydoni kamida 44x44 va nomi bor', async () => {
    await render(<IconButton icon="close" label="Yopish" size={18} box={24} testID="i" />);
    expect(style('i').width).toBeGreaterThanOrEqual(HIT);
    expect(style('i').height).toBeGreaterThanOrEqual(HIT);
    expect(screen.getByLabelText('Yopish')).toBeTruthy();
  });

  it('holatga qarab nomi almashadi', async () => {
    const onPress = jest.fn();
    const { rerender } = await render(<PlayPauseButton playing={false} onPress={onPress} />);
    const play = i18n.t('player.play');
    await fireEvent.press(screen.getByLabelText(play));
    expect(onPress).toHaveBeenCalled();
    await rerender(<PlayPauseButton playing onPress={onPress} />);
    expect(screen.getByLabelText(i18n.t('player.pause'))).toBeTruthy();
    expect(screen.queryByLabelText(play)).toBeNull();
  });
});

describe('GenreTile', () => {
  it('balandlik — minimum (katta shriftda matn kesilmaydi), shrift chegarasi bor', async () => {
    await render(
      <GenreTile
        name="Kayfiyatlar"
        hint="Mos musiqa"
        colors={['#000', '#fff']}
        width={138}
        onPress={jest.fn()}
      />,
    );
    const tile = StyleSheet.flatten(screen.getByRole('link').props.style) as Record<
      string,
      unknown
    >;
    expect(tile).toMatchObject({ width: 138, minHeight: 92 });
    expect(tile.height).toBeUndefined();
    expect(screen.getByText('Kayfiyatlar').props.maxFontSizeMultiplier).toBeLessThanOrEqual(1.2);
  });
});

describe('ScreenHeader: 320 dp', () => {
  const size = (t: string) =>
    (StyleSheet.flatten(screen.getByText(t).props.style) as { fontSize: number }).fontSize;
  it('amal tugmalari bo`lsa sarlavha kichrayadi, uzun bitta so`z — yanada', async () => {
    setWindow(320, 640);
    const right = <RNText>x</RNText>;
    await render(
      <>
        <ScreenHeader title="Kirish usullari" right={right} />
        <ScreenHeader title="Bildirishnomalar" right={right} />
        <ScreenHeader title="Kutubxona" />
      </>,
    );
    expect(size('Kutubxona')).toBe(26);
    expect(size('Kirish usullari')).toBe(20);
    expect(size('Bildirishnomalar')).toBe(17);
  });
  it('katta telefonda o`zgarmaydi', async () => {
    await render(<ScreenHeader title="Bildirishnomalar" right={<RNText>x</RNText>} />);
    expect(size('Bildirishnomalar')).toBe(26);
  });
});

describe('Holat ko`rinishlari', () => {
  it('EmptyState: amal tugmasi ishlaydi', async () => {
    const onAction = jest.fn();
    await render(
      <EmptyState
        icon="search-outline"
        title="Bo`sh"
        hint="Izoh"
        actionLabel="Top"
        onAction={onAction}
      />,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Top' }));
    expect(onAction).toHaveBeenCalled();
  });
  it('ErrorState: server xatosida qayta urinish bor, 404 da yo`q', async () => {
    const onRetry = jest.fn();
    const { rerender } = await render(
      <ErrorState error={new ApiError(500, 'INTERNAL_ERROR', 'x')} onRetry={onRetry} />,
    );
    await fireEvent.press(screen.getByRole('button', { name: i18n.t('common.retry') }));
    expect(onRetry).toHaveBeenCalled();
    await rerender(<ErrorState error={new ApiError(404, 'NOT_FOUND', 'x')} onRetry={onRetry} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText(i18n.t('errors.notFound'))).toBeTruthy();
  });
});

it('ActionsEnd: o`ngga tekislanadi va yangi qatorga butunligicha o`tadi', async () => {
  await render(
    <ActionsEnd>
      <Text testID="child">x</Text>
    </ActionsEnd>,
  );
  expect(StyleSheet.flatten(screen.getByTestId('child').parent!.props.style)).toMatchObject({
    marginLeft: 'auto',
  });
});

it('katta tugma yozuvida g/q/y pasti kesilmaydi (qator balandligi shriftdan yetarli katta)', async () => {
  await render(<Button title="Yangilash" size="lg" />);
  const s = StyleSheet.flatten(screen.getByText('Yangilash').props.style);
  expect(Number(s.lineHeight)).toBeGreaterThanOrEqual(Number(s.fontSize) * 1.25);
});
