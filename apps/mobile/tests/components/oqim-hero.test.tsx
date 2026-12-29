/** Bosh sahifa "Mening toʻlqinim": Sozlash tugmasi, ijroda muqova va internetsiz yuklab olinganlar. */
import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { OQIM_DEFAULT_SETTINGS } from '@zornavo/shared';
import { StyleSheet } from 'react-native';
import { ApiError } from '@/api/errors';
import { TRACKS } from '@/api/mock/data';
import { i18n } from '@/i18n';
import { oqimContextId, useOqim } from '@/oqim/core';
import { DOWNLOADS_CONTEXT, nextRound, pickOfflineMix } from '@/oqim/offline';
import { OqimHero } from '@/oqim/OqimHero';
import { oqim } from '@/oqim/runtime';
import { playerStore } from '@/player';
import { useAuth } from '@/stores/auth';
import { useDownloads } from '@/lib/offline/downloads';
import { useLibrary } from '@/stores/library';
import { useToast } from '@/stores/toast';
import { setWindow } from '../helpers/window';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (...a: unknown[]) => mockPush(...a) } }));
jest.mock('react-native-reanimated', () => jest.requireActual('../helpers/reanimatedMock'));
jest.mock('@/oqim/OqimSheet', () => ({ OqimSheet: () => null }));
const mockAccess = { authed: true, loading: false, canPlay: true, canTune: true };
jest.mock('@/oqim/access', () => ({ useOqimAccess: () => mockAccess }));
jest.mock('@tanstack/react-query', () => ({
  ...jest.requireActual<object>('@tanstack/react-query'),
  useQuery: () => ({ data: undefined }),
  useQueryClient: () => ({ setQueryData: () => undefined }),
}));
const mockPlay = jest.fn(async () => undefined);
jest.mock('@/features/playback', () => ({
  playTracks: (...a: unknown[]) => mockPlay(...(a as [])),
  resolveUrls: async () => [],
}));
const mockState: Record<string, string> = {};
jest.mock('@/lib/offline', () => ({
  getOfflineStore: () => ({
    list: () => Object.keys(mockState),
    licenseState: (id: string) => mockState[id],
    purgeTemp: () => undefined,
  }),
}));

const [A, B, C] = TRACKS as [(typeof TRACKS)[0], (typeof TRACKS)[0], (typeof TRACKS)[0]];
const queue = (t: (typeof TRACKS)[0]) => [{ ...t, key: 'k', url: 'x' }] as never;
const toasts = () => JSON.stringify(useToast.getState());

beforeAll(() => i18n.changeLanguage('uz-Latn'));
beforeEach(() => {
  setWindow(320, 640);
  jest.clearAllMocks();
  Object.assign(mockAccess, { authed: true, loading: false, canPlay: true, canTune: true });
  for (const k of Object.keys(mockState)) delete mockState[k];
  onlineManager.setOnline(true);
  useAuth.setState({ status: 'authed' });
  useOqim.setState({ sessionId: null, settings: OQIM_DEFAULT_SETTINGS, starting: false });
  useDownloads.setState({ ids: [] });
  useLibrary.setState({ trackCache: { [A.id]: A, [B.id]: B, [C.id]: C }, likedTracks: {} });
  playerStore.setState({ queue: [], index: -1, status: 'idle', playSource: null, contextId: null });
});
afterEach(() => jest.restoreAllMocks());

const offlineWith = (s: Record<string, string>) => {
  Object.assign(mockState, s);
  useDownloads.setState({ ids: Object.keys(s) });
  onlineManager.setOnline(false);
};

it('tinch holat: Sozlash tugmasi bor, tanlangan filtr tugmaning o`zida ko`rinadi', async () => {
  await render(<OqimHero />);
  expect(screen.getByText('Sozlash')).toBeTruthy();
  expect(screen.queryByTestId('oqim-cover')).toBeNull();
  const s = StyleSheet.flatten(screen.getByTestId('oqim-tune').props.style) as {
    minHeight: number;
  };
  expect(s.minHeight).toBeGreaterThanOrEqual(44);
  await act(async () =>
    useOqim.setState({
      settings: { ...OQIM_DEFAULT_SETTINGS, activity: 'workout', moods: ['energetic'] },
    }),
  );
  expect(screen.getByText('Sport · Energik')).toBeTruthy();
});

it('ijroda: muqova, "Yoqmadi" va "Keyingi" chiqadi', async () => {
  useOqim.setState({ sessionId: 's1' });
  playerStore.setState({
    queue: queue(A),
    index: 0,
    status: 'playing',
    playSource: 'oqim',
    contextId: oqimContextId('s1'),
  });
  await render(<OqimHero />);
  expect(screen.getByTestId('oqim-cover')).toBeTruthy();
  expect(screen.getByTestId('oqim-card-dislike')).toBeTruthy();
  expect(screen.getByTestId('oqim-card-next')).toBeTruthy();
  expect(screen.getByLabelText('Pauza')).toBeTruthy();
});

it('internetsiz: tugma faqat yaroqli yuklamalarni ijro etadi, serverga so`rov yo`q', async () => {
  const start = jest.spyOn(oqim, 'start');
  offlineWith({ [A.id]: 'valid', [B.id]: 'expired', [C.id]: 'valid' });
  // Ilova internetsiz ochilgan: huquqlar hali kelmagan bo'lsa ham tugma ishlaydi.
  Object.assign(mockAccess, { loading: true, canPlay: false, canTune: false });
  await render(<OqimHero />);
  expect(screen.getByText('Yuklab olinganlar · 3')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('oqim-play'));
  expect(start).not.toHaveBeenCalled();
  const [tracks, index, opts] = mockPlay.mock.calls[0] as unknown as [
    { id: string }[],
    number,
    object,
  ];
  expect(tracks.map((t) => t.id).sort()).toEqual([A.id, C.id].sort());
  expect(index).toBe(0);
  expect(opts).toMatchObject({ playSource: 'library', contextId: DOWNLOADS_CONTEXT });
  await fireEvent.press(screen.getByTestId('oqim-offline'));
  expect(mockPush).toHaveBeenCalledWith('/playlist/downloads');
});

it('internetsiz yuklamalar chalayotganda tugma pauza qiladi, navbat qayta boshlanmaydi', async () => {
  const toggle = jest.fn(async () => undefined);
  offlineWith({ [A.id]: 'valid' });
  playerStore.setState({
    queue: queue(A),
    index: 0,
    status: 'playing',
    playSource: 'library',
    contextId: DOWNLOADS_CONTEXT,
    togglePlay: toggle,
  });
  await render(<OqimHero />);
  await fireEvent.press(screen.getByTestId('oqim-play'));
  expect(toggle).toHaveBeenCalledTimes(1);
  expect(mockPlay).not.toHaveBeenCalled();
});

it('internet uzilib to`xtab qolgan oqim treki o`rniga yuklamalar ijro etiladi', async () => {
  offlineWith({ [B.id]: 'valid' });
  useOqim.setState({ sessionId: 's1' });
  playerStore.setState({
    queue: queue(A),
    index: 0,
    status: 'paused',
    playSource: 'oqim',
    contextId: oqimContextId('s1'),
  });
  await render(<OqimHero />);
  await fireEvent.press(screen.getByTestId('oqim-play'));
  expect(mockPlay).toHaveBeenCalledTimes(1);
});

it('aloqa bor ko`rinib so`rov yetib bormasa ham yuklamalarga o`tadi', async () => {
  Object.assign(mockState, { [A.id]: 'valid' });
  jest.spyOn(oqim, 'start').mockRejectedValue(new ApiError(0, 'NETWORK_ERROR', 'x'));
  await render(<OqimHero />);
  await fireEvent.press(screen.getByTestId('oqim-play'));
  expect(mockPlay).toHaveBeenCalledTimes(1);
});

it.each([
  [{}, 'Yuklab olingan qoʻshiqlar ham topilmadi'],
  [{ [A.id]: 'recheck_required' }, 'bir marta internetga ulaning'],
])('internetsiz ijro etadigan narsa yo`q: sababi aytiladi (%#)', async (s, text) => {
  offlineWith(s as Record<string, string>);
  await render(<OqimHero />);
  await fireEvent.press(screen.getByTestId('oqim-play'));
  expect(mockPlay).not.toHaveBeenCalled();
  expect(toasts()).toContain(text);
});

it('pickOfflineMix: nomi noma`lum trek tashlab ketiladi, 18+ yashirilsa chiqmaydi', () => {
  const bad = { ...B, explicit: true };
  const r = pickOfflineMix([A.id, bad.id, 'yoq'], {
    track: (id) => (id === A.id ? A : id === bad.id ? bad : undefined),
    state: () => 'valid',
    hideExplicit: true,
  });
  expect(r).toEqual({ tracks: [A], status: 'ok' });
});

it("nextRound: internetsiz to'lqin qayta aylanganda hozirgi qo'shiq darhol takrorlanmaydi", () => {
  expect(nextRound([A, B], A.id)).toEqual([B, A]);
  expect(nextRound([B, A], A.id)).toEqual([B, A]);
  expect(nextRound([A], A.id)).toEqual([A]);
});
