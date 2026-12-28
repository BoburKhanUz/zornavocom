/** YouTube klip: embed manzili va Referer (busiz YouTube "Error 153" qaytaradi), begona manzil ichkarida ochilmaydi. */
import { render } from '@testing-library/react-native';
import type { VideoSummary } from '@zornavo/shared';
import { VideoPlayerView } from '@/components/media/VideoPlayerView';

const mockWebView = jest.fn((_props: Record<string, unknown>) => null);
jest.mock('react-native-webview', () => ({
  WebView: (p: Record<string, unknown>) => mockWebView(p),
}));
jest.mock('react-native-reanimated', () => jest.requireActual('../helpers/reanimatedMock'));
jest.mock('expo-video', () => ({ useVideoPlayer: jest.fn(), VideoView: () => null }));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));
jest.mock('@/components/media/usePlayback', () => ({
  reportView: jest.fn(),
  useVideoPlayback: () => ({
    authed: true,
    state: {
      kind: 'ready',
      adDone: true,
      playback: {
        kind: 'youtube',
        embedUrl: 'https://www.youtube-nocookie.com/embed/abc',
        ad: null,
      },
    },
  }),
}));

it('embed Referer bilan ochiladi va faqat YouTube embed ichida qoladi', async () => {
  await render(<VideoPlayerView video={{ id: 'v', durationSec: 60 } as VideoSummary} />);
  const p = mockWebView.mock.calls[0]![0] as {
    source: { uri: string; headers: Record<string, string> };
    onShouldStartLoadWithRequest: (r: { url: string }) => boolean;
  };
  expect(p.source.uri).toContain('https://www.youtube-nocookie.com/embed/abc?');
  expect(p.source.headers).toEqual({ Referer: 'https://zornavo.com/' });
  expect(p.onShouldStartLoadWithRequest({ url: 'https://example.com/' })).toBe(false);
});
