/** Yangi versiya eslatmasi: tor ekranda tugma pastki to'liq qatorda, yopilsa shu versiya uchun belgilanadi. */
import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { SoftUpdateBanner } from '@/features/listener/AppUpdateGate';
import { useClientConfig } from '@/features/listener/clientConfig';
import { i18n } from '@/i18n';
import { setWindow } from '../helpers/window';

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('react-native-reanimated', () => jest.requireActual('../helpers/reanimatedMock'));

const buttonStyle = () =>
  StyleSheet.flatten(screen.getByRole('button', { name: 'Обновить' }).props.style) as {
    alignSelf?: string;
  };

beforeAll(() => i18n.changeLanguage('ru'));
beforeEach(() =>
  useClientConfig.setState({ gate: { latest: '1.1.0' } as never, dismissedUpdate: null }),
);

it.each([
  [320, 'stretch'],
  [393, 'center'],
])('%i px: tugma joyi — %s', async (width, align) => {
  setWindow(width, 700);
  await render(<SoftUpdateBanner />);
  expect(screen.getByText('Версия 1.1.0 готова')).toBeTruthy();
  expect(buttonStyle().alignSelf).toBe(align);
});

it('yopilsa shu versiya eslab qolinadi', async () => {
  setWindow(393, 852);
  await render(<SoftUpdateBanner />);
  await fireEvent.press(screen.getByRole('button', { name: i18n.t('listener:update.later') }));
  expect(useClientConfig.getState().dismissedUpdate).toBe('1.1.0');
});
