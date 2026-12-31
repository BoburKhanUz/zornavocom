/** YouTube klip: ogohlantirishsiz hech narsa yuklanmaydi; faqat «Davom etish»dan keyin play so'rovi va WebView. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { VideoSummary } from '@zornavo/shared';
import { VideoPlayerView } from '@/components/media/VideoPlayerView';
import { useSettings } from '@/stores/settings';

const mockWebView = jest.fn((_props: Record<string, unknown>) => null);
const mockPlay = jest.fn();
let mockUserId = 'u';
jest.mock('react-native-webview', () => ({
  WebView: (p: Record<string, unknown>) => mockWebView(p),
}));
jest.mock('react-native-reanimated', () => jest.requireActual('../helpers/reanimatedMock'));
jest.mock('expo-video', () => ({ useVideoPlayer: jest.fn(), VideoView: () => null }));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/player', () => ({ playerStore: { getState: () => ({ pause: jest.fn() }) } }));
jest.mock('@/stores/auth', () => ({
  useAuth: (f: (s: unknown) => unknown) => f({ user: { id: mockUserId }, status: 'authed' }),
}));
jest.mock('@/api', () => ({
  api: {
    videos: { play: (id: string) => mockPlay(id), reportView: () => Promise.resolve() },
  },
}));

const video = (source: 'youtube' | 'upload') =>
  ({ id: 'v', title: 'Klip', source, durationSec: 60, thumbnailUrl: null }) as VideoSummary;

beforeEach(() => {
  jest.clearAllMocks();
  mockUserId = 'u';
  useSettings.setState({ youtubeConsentUserId: null });
  mockPlay.mockResolvedValue({
    kind: 'youtube',
    embedUrl: 'https://www.youtube-nocookie.com/embed/abc',
    ad: null,
  });
});

it('tanlovgacha play va WebView yo‘q; bekor qilinsa muqovaga qaytadi; davom etilsa yuklanadi', async () => {
  await render(<VideoPlayerView video={video('youtube')} />);
  expect(mockWebView).not.toHaveBeenCalled();

  await fireEvent.press(screen.getByTestId('video-play'));
  expect(screen.getByTestId('youtube-notice')).toBeTruthy();
  expect(mockPlay).not.toHaveBeenCalled();
  expect(mockWebView).not.toHaveBeenCalled();

  await fireEvent.press(screen.getByText('media.youtubeNoticeCancel'));
  expect(screen.queryByTestId('youtube-notice')).toBeNull();
  expect(mockPlay).not.toHaveBeenCalled();

  await fireEvent.press(screen.getByTestId('video-play'));
  await fireEvent.press(screen.getByTestId('youtube-continue'));
  await waitFor(() => expect(mockWebView).toHaveBeenCalled());
  expect(mockPlay).toHaveBeenCalledTimes(1);
});

it('o‘zimizdagi klipda ogohlantirish yo‘q — darhol ijro so‘raladi', async () => {
  await render(<VideoPlayerView video={video('upload')} />);
  await fireEvent.press(screen.getByTestId('video-play'));
  expect(screen.queryByTestId('youtube-notice')).toBeNull();
  await waitFor(() => expect(mockPlay).toHaveBeenCalledWith('v'));
});

it('ruxsat eslab qolinadi; rad etish eslab qolinmaydi; boshqa akkaunt va bekor qilishda yana so‘raydi', async () => {
  const open = async () => {
    const view = await render(<VideoPlayerView video={video('youtube')} />);
    await fireEvent.press(screen.getByTestId('video-play'));
    return view;
  };
  let view = await open();
  await fireEvent.press(screen.getByText('media.youtubeNoticeCancel'));
  await view.unmount();
  view = await open();
  expect(screen.getByTestId('youtube-notice')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('youtube-continue'));
  await waitFor(() => expect(mockPlay).toHaveBeenCalledTimes(1));
  await view.unmount();

  view = await open();
  expect(screen.queryByTestId('youtube-notice')).toBeNull();
  await waitFor(() => expect(mockPlay).toHaveBeenCalledTimes(2));
  await view.unmount();

  mockUserId = 'boshqa';
  view = await open();
  expect(screen.getByTestId('youtube-notice')).toBeTruthy();
  await view.unmount();

  mockUserId = 'u';
  useSettings.getState().setYoutubeConsent(null);
  await open();
  expect(screen.getByTestId('youtube-notice')).toBeTruthy();
  expect(mockPlay).toHaveBeenCalledTimes(2);
});
