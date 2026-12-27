/** Matn maydonlari, klaviatura, pastki navigatsiya va QA simulyatsiya kalitlari. */
import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { Field } from '@/account/ui';
import { applyMockState } from '@/api/mock/qaState';
import { TabBar } from '@/components/chrome/TabBar';
import { FormScrollView } from '@/components/FormScrollView';
import { DetailSkeleton } from '@/components/DetailSkeleton';
import { i18n } from '@/i18n';
import { qaFontScaleStyle } from '@/lib/qaFontScale';
import { layout } from '@/theme';

jest.mock('react-native-reanimated', () => jest.requireActual('../helpers/reanimatedMock'));

const mockRouter = {
  navigate: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  canDismiss: () => false,
  canGoBack: jest.fn(() => true),
};
let mockPath = '/';
jest.mock('expo-router', () => ({
  get router() {
    return mockRouter;
  },
  usePathname: () => mockPath,
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
}));

beforeAll(() => i18n.changeLanguage('uz-Latn'));
beforeEach(() => jest.clearAllMocks());

describe('Field', () => {
  it('yozuv, izoh va xato; kiritish ishlaydi', async () => {
    const onChangeText = jest.fn();
    const { rerender } = await render(
      <Field label="Ism" hint="Izoh" onChangeText={onChangeText} testID="f" />,
    );
    await fireEvent.changeText(screen.getByLabelText('Ism'), 'Aziza');
    expect(onChangeText).toHaveBeenCalledWith('Aziza');
    expect(screen.getByText('Izoh')).toBeTruthy();
    expect(
      (StyleSheet.flatten(screen.getByTestId('f').props.style) as { minHeight: number }).minHeight,
    ).toBeGreaterThanOrEqual(44);
    await rerender(<Field label="Ism" hint="Izoh" error="Ism kerak" testID="f" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Ism kerak');
    expect(screen.queryByText('Izoh')).toBeNull();
  });
});

describe('FormScrollView', () => {
  it('bosishlar klaviatura ochiqligida ham o`tadi, aylantirish kuzatiladi', async () => {
    await render(
      <FormScrollView>
        <Field label="Ism" />
      </FormScrollView>,
    );
    const sv = screen.getByTestId('form-scroll');
    expect(sv.props.keyboardShouldPersistTaps).toBe('handled');
    expect(typeof sv.props.onScroll).toBe('function');
  });
});

describe('TabBar', () => {
  it('4 ta tab, joriysi belgilangan, xavfsiz hudud qo`shilgan', async () => {
    mockPath = '/search';
    await render(<TabBar />);
    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(4);
    expect(screen.getByTestId('tab-search').props.accessibilityState).toEqual({ selected: true });
    const bar = StyleSheet.flatten(tabs[0]!.parent!.props.style);
    expect(bar).toMatchObject({ paddingBottom: 34, height: layout.tabBarHeight + 34 });
    await fireEvent.press(screen.getByTestId('tab-library'));
    expect(mockRouter.navigate).toHaveBeenCalledWith('/library');
  });
});

it('DetailSkeleton: yuklanish paytida ham orqaga qaytish mumkin', async () => {
  await render(<DetailSkeleton />);
  await fireEvent.press(screen.getByLabelText(i18n.t('common.back')));
  expect(mockRouter.back).toHaveBeenCalled();
});

describe('QA simulyatsiyasi', () => {
  const ok = { status: 200, body: { title: 'A', colors: ['#1', '#2'], tracks: [{ id: 1 }] } };
  const next = jest.fn(async () => ok);
  const get = (path: string) => ({ method: 'GET', path });
  it('normal holat, sozlama/sessiya va yozish so`rovlariga tegmaydi', async () => {
    expect(await applyMockState(get('/albums/1'), next, 'normal')).toBe(ok);
    expect(await applyMockState(get('/me'), next, 'error')).toBe(ok);
    expect(await applyMockState({ method: 'POST', path: '/albums' }, next, 'error')).toBe(ok);
  });
  it('error va empty', async () => {
    expect((await applyMockState(get('/albums/1'), next, 'error')).status).toBe(500);
    expect((await applyMockState(get('/albums/1'), next, 'empty')).body).toEqual({
      title: 'A',
      colors: ['#1', '#2'],
      tracks: [],
    });
  });
  it('shrift: maxFontSizeMultiplier hisobga olinadi; 1 da — o`zgarishsiz', () => {
    expect(qaFontScaleStyle({ fontSize: 10, lineHeight: 20 }, 1.2, 1.5)).toEqual({
      fontSize: 12,
      lineHeight: 24,
    });
    expect(qaFontScaleStyle({ fontSize: 10 }, 1.6, 1)).toBeNull();
    expect(qaFontScaleStyle({ fontSize: 10 }, 1.6)).toBeNull(); // native / test: doim 1
  });
});
