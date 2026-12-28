/** Telegram bot orqali kirish: kod so'rov ID bilan yuboriladi, xato ko'rinadi, faqat t.me havolasi ochiladi. */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { api } from '@/api';
import OtpScreen from '@/app/(auth)/otp';
import { useClientConfig } from '@/features/listener/clientConfig';
import { openTelegram } from '@/features/telegram';
import { i18n } from '@/i18n';
import { useAuthFlow } from '@/stores/authFlow';
import { setWindow } from '../helpers/window';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  router: { replace: (p: string) => mockReplace(p), canGoBack: () => false },
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('react-native-reanimated', () => jest.requireActual('../helpers/reanimatedMock'));
jest.mock('@/components/AuthScaffold', () => {
  const { Text, View } = jest.requireActual('react-native');
  return {
    AuthScaffold: (p: { title: string; subtitle?: string; children: unknown }) => (
      <View>
        <Text>{p.title}</Text>
        <Text>{p.subtitle}</Text>
        {p.children}
      </View>
    ),
  };
});

const start = {
  requestId: 'request-id-0123456789',
  url: 'https://t.me/zornavo_bot?start=abc',
  expiresInSec: 600,
};
let open: jest.SpyInstance;

beforeAll(() => i18n.changeLanguage('uz-Latn'));
beforeEach(() => {
  jest.restoreAllMocks();
  mockReplace.mockClear();
  setWindow(320, 640);
  open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined as never);
  useAuthFlow.getState().clear();
  useAuthFlow.getState().setTelegram(start);
});

it('kod shu so`rov ID bilan tekshiriladi; noto`g`ri kodda xato chiqadi', async () => {
  const verify = jest.spyOn(api.auth, 'telegramBotVerify');
  await render(<OtpScreen />);
  expect(screen.getByText('Botdagi kodni kiriting')).toBeTruthy();
  expect(mockReplace).not.toHaveBeenCalled();
  await act(async () => {
    await fireEvent.changeText(screen.getByTestId('otp-input'), '999999');
    await new Promise((r) => setTimeout(r, 900));
  });
  expect(verify).toHaveBeenCalledWith({ requestId: start.requestId, code: '999999' });
  expect(screen.getByRole('alert')).toBeTruthy();
});

it('"Telegramni ochish" botni ochadi; begona havola ochilmaydi', async () => {
  await render(<OtpScreen />);
  await fireEvent.press(screen.getByTestId('telegram-open'));
  expect(open).toHaveBeenCalledWith(start.url);
  open.mockClear();
  await openTelegram('https://evil.test/t.me/');
  await openTelegram('zornavo://x');
  expect(open).not.toHaveBeenCalled();
});

it('SMS so`ralsa Telegram holati tozalanadi', () => {
  useAuthFlow.getState().setSent('+998901234567', 1, 60);
  expect(useAuthFlow.getState().telegram).toBeNull();
});

it('oddiy kod ekranida Telegram eslatmasi va SMS tugmasi (kanal aytilmaydi)', async () => {
  useAuthFlow.getState().setSent('+998901234567', Date.now() - 120_000, 60);
  await render(<OtpScreen />);
  expect(screen.queryByText(/botiga ulangan/)).toBeNull();
  await act(async () => {
    useClientConfig.setState((c) => ({
      settings: { ...c.settings, telegram_bot: 'zornavo_bot', otp_telegram_first: true },
    }));
  });
  expect(screen.getByText(/botiga ulangan/)).toBeTruthy();
  expect(screen.getByText('Kodni kiriting')).toBeTruthy();
  expect(screen.getByText('Kodni SMS orqali olish')).toBeTruthy();
});
