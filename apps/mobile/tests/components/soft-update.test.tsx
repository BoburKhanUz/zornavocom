/** Yangi versiya oynasi: qachon chiqadi, har versiyada bir marta, "Keyinroq" va do'konga o'tish. */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { AppUpdateGate, SOFT_UPDATE_DELAY_MS } from '@/features/listener/AppUpdateGate';
import { appVersion, useClientConfig } from '@/features/listener/clientConfig';
import { i18n } from '@/i18n';
import { playerStore } from '@/player';
import { setWindow } from '../helpers/window';

let mockPath = '/';
jest.mock('expo-router', () => ({ usePathname: () => mockPath }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('react-native-reanimated', () => jest.requireActual('../helpers/reanimatedMock'));
// Panel animatsiyasi va surish harakati bu yerda sinalmaydi — faqat ochiq/yopiqligi.
jest.mock('@/components/ui/BottomSheet', () => ({
  BottomSheet: (p: { visible: boolean; children: unknown }) => (p.visible ? p.children : null),
}));

const soft = (latest: string | null = '9.1.0') =>
  useClientConfig.setState({
    gate: { latest, updateAvailable: true, updateRequired: false, forceUpdate: false } as never,
    dismissedUpdate: null,
  });
const wait = () =>
  act(async () => {
    jest.advanceTimersByTime(SOFT_UPDATE_DELAY_MS + 50);
  });
const shown = () => screen.queryByText('Yangi versiya chiqdi') !== null;

beforeAll(() => i18n.changeLanguage('uz-Latn'));
beforeEach(() => {
  jest.useFakeTimers();
  setWindow(320, 640);
  mockPath = '/';
  playerStore.setState({ status: 'idle' });
  soft();
});
afterEach(() => jest.useRealTimers());

it('bosh sahifada bir oz kutib chiqadi; "Keyinroq" shu versiyani eslab qoladi', async () => {
  await render(<AppUpdateGate />);
  expect(shown()).toBe(false);
  await wait();
  expect(shown()).toBe(true);
  expect(screen.getByText(/9\.1\.0/)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Keyinroq' }));
  expect(useClientConfig.getState().dismissedUpdate).toBe('9.1.0');
});

it('"Yangilash" do`konni ochadi va qayta eslatmaydi', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  await render(<AppUpdateGate />);
  await wait();
  await fireEvent.press(screen.getByRole('button', { name: 'Yangilash' }));
  expect(open).toHaveBeenCalledTimes(1);
  expect(useClientConfig.getState().dismissedUpdate).toBe('9.1.0');
});

it('musiqa ijro etilayotganda chiqmaydi, to`xtagach chiqadi', async () => {
  playerStore.setState({ status: 'playing' });
  await render(<AppUpdateGate />);
  await wait();
  expect(shown()).toBe(false);
  await act(async () => playerStore.setState({ status: 'paused' }));
  await wait();
  expect(shown()).toBe(true);
});

it.each([
  ['splash tugamagan', () => undefined, false],
  ['boshqa sahifa', () => (mockPath = '/search'), true],
  ['ilova allaqachon shu versiyada', () => soft(appVersion()), true],
  ['shu versiya yopilgan', () => useClientConfig.setState({ dismissedUpdate: '9.1.0' }), true],
])('chiqmaydi: %s', async (_name, arrange, ready) => {
  arrange();
  await render(<AppUpdateGate ready={ready} />);
  await wait();
  expect(shown()).toBe(false);
});
