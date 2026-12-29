import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { PresaleCard, TrackSummary } from '@zornavo/shared';
import { DEFAULT_PUBLIC_SETTINGS } from '@zornavo/shared';
import type { ReactNode } from 'react';
import { Text as RNText, View } from 'react-native';
import { captureMockPersona, mockPersona } from '@/api/mock/persona';
import { bestAllowedQuality, effectiveQuality, qualityAllowed } from '@/features/quality';
import { i18n } from '@/i18n';
import { mockSessionStorage } from '@/lib/secure/secureStorage.web';
import { useRetained } from '@/lib/useRetained';
import { PremieresShelf, PresaleEntryBanner, findPresale } from '@/presale/entry';
import { PremiumUpsellSheet } from '@/components/premium/PremiumUpsellSheet';
import { QualitySheet } from '@/components/sheets/SettingsSheets';
import { SheetHost } from '@/components/sheets/SheetHost';
import { TrackActions } from '@/components/sheets/TrackActions';
import { TRACKS } from '@/api/mock/data';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useFreeTier } from '@/stores/freeTier';
import { migrateSettings, useSettings } from '@/stores/settings';
import { useSheet } from '@/stores/sheet';

/**
 * Demo yozuvidagi mobil kamchiliklar (regressiya testlari): audio sifati oynasi, to'liq pleyer "⋯", skip limiti oynasi
 * yopilishda almashmasligi, "Erta tinglash" kirish nuqtalari, mock sessiya/persona saqlanishi.
 */

jest.mock('react-native-reanimated', () => {
  const RN = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: {
      View: RN.View,
      ScrollView: RN.ScrollView,
      createAnimatedComponent: (c: unknown) => c,
    },
    useAnimatedStyle: (fn: () => object) => fn(),
    useReducedMotion: () => true,
    useSharedValue: (init: unknown) => ({ value: init }),
    withSpring: (v: unknown) => v,
    withTiming: (v: unknown) => v,
    runOnJS: (fn: unknown) => fn,
  };
});

// BottomSheet: `visible` holatini belgi sifatida ko'rsatadi, bolalarni doim render qiladi (yopilish animatsiyasi davri).
jest.mock('@/components/ui/BottomSheet', () => {
  const { View: V, Text: T } = jest.requireActual('react-native');
  return {
    BottomSheet: ({ visible, children }: { visible: boolean; children: ReactNode }) => (
      <V>
        <T testID="sheet-visible">{String(visible)}</T>
        {children}
      </V>
    ),
  };
});
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
const mockUpdate = jest.fn(async (_p: unknown) => ({}));
jest.mock('@/api', () => ({
  api: { me: { update: (p: unknown) => mockUpdate(p) }, player: { entitlements: jest.fn() } },
  client: {},
  onSessionEnd: jest.fn(),
}));
let mockQuality: {
  quality: 'low' | 'normal' | 'high';
  max: 'low' | 'normal' | 'high' | 'lossless' | undefined;
} = { quality: 'normal', max: 'normal' };
jest.mock('@/features/useQuality', () => ({
  useEffectiveQuality: () => mockQuality,
  useMaxQuality: () => mockQuality.max,
}));
jest.mock('@/stores/auth', () => {
  const { create } = jest.requireActual('zustand');
  return { useAuth: create(() => ({ status: 'authed', user: null })) };
});
let mockSettings = { ...DEFAULT_PUBLIC_SETTINGS };
jest.mock('@/features/listener/clientConfig', () => ({
  usePublicSettings: () => mockSettings,
  useFlag: () => true,
}));
let mockCards: PresaleCard[] = [];
const mockPremieres = jest.fn(async () => mockCards);
jest.mock('@/presale/api', () => ({
  presaleApi: () => ({ premieres: () => mockPremieres() }),
  presaleKeys: { premieres: ['presale', 'premieres'] },
}));

beforeAll(async () => {
  await i18n.changeLanguage('en');
});

describe('1. audio sifati: tanlov ∧ tarif chegarasi', () => {
  it('auto → eng yuqori ruxsat etilgan; tanlov chegaradan oshsa — chegara', () => {
    expect(bestAllowedQuality('high')).toBe('high');
    expect(bestAllowedQuality('lossless')).toBe('high'); // mobil: lossless tanlanmaydi
    expect(bestAllowedQuality('normal')).toBe('normal');
    expect(bestAllowedQuality(undefined)).toBe('normal');
    expect(effectiveQuality('auto', 'high')).toBe('high'); // Premium: "Oddiy" emas
    expect(effectiveQuality('auto', 'normal')).toBe('normal');
    expect(effectiveQuality('low', 'high')).toBe('low');
    expect(effectiveQuality('high', 'normal')).toBe('normal'); // obuna tugadi
    expect(qualityAllowed('high', 'normal')).toBe(false);
  });

  it("sozlamalar: standart auto; eski qat'iy `normal` → auto, qo'lda tanlangan low/high saqlanadi", () => {
    expect(useSettings.getInitialState().audioQuality).toBe('auto');
    expect(migrateSettings({ audioQuality: 'normal', hapticsEnabled: true }, 2).audioQuality).toBe(
      'auto',
    );
    expect(migrateSettings({ audioQuality: 'high', hapticsEnabled: true }, 2).audioQuality).toBe(
      'high',
    );
    expect(migrateSettings({ audioQuality: 'normal', hapticsEnabled: true }, 3).audioQuality).toBe(
      'normal',
    );
    expect(migrateSettings({ audioQuality: 'x', hapticsEnabled: true }, 3).audioQuality).toBe(
      'auto',
    );
  });

  it('sifat oynasi: Premium — "Yuqori" belgilangan; bepul — qulf va Premium upsell', async () => {
    const onClose = jest.fn();
    mockQuality = { quality: 'high', max: 'high' };
    useSettings.setState({ audioQuality: 'auto' });
    const r = await render(<QualitySheet onClose={onClose} />);
    expect(screen.getByTestId('quality-high')).toBeSelected();
    expect(screen.queryByText('With Premium')).toBeNull();
    await fireEvent.press(screen.getByTestId('quality-low'));
    expect(useSettings.getState().audioQuality).toBe('low');
    expect(mockUpdate).toHaveBeenCalledWith({ audioQuality: 'low' });
    await r.unmount();

    mockQuality = { quality: 'normal', max: 'normal' };
    useSettings.setState({ audioQuality: 'auto' });
    mockUpdate.mockClear();
    await render(<QualitySheet onClose={onClose} />);
    expect(screen.getByTestId('quality-normal')).toBeSelected();
    expect(screen.getByText('With Premium')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('quality-high'));
    expect(useFreeTier.getState().upsell).toEqual({ reason: 'quality' });
    expect(useSettings.getState().audioQuality).toBe('auto');
    expect(mockUpdate).not.toHaveBeenCalled();
    await act(async () => useFreeTier.getState().closeUpsell());
  });
});

describe('panel kontenti yopilishda almashmaydi', () => {
  function Probe({ value }: { value: string | null }) {
    const v = useRetained(value);
    return <RNText testID="probe">{v ?? 'none'}</RNText>;
  }

  it('useRetained: null kelganda oxirgi qiymat qoladi, yangisi almashtiradi', async () => {
    const r = await render(<Probe value={null} />);
    expect(screen.getByTestId('probe')).toHaveTextContent('none');
    await r.rerender(<Probe value="skip" />);
    await r.rerender(<Probe value={null} />);
    expect(screen.getByTestId('probe')).toHaveTextContent('skip');
    await r.rerender(<Probe value="quality" />);
    expect(screen.getByTestId('probe')).toHaveTextContent('quality');
  });

  it('3. skip limiti oynasi yopilayotganda umumiy "ZoʻrNavo Premium" ga aylanmaydi', async () => {
    await render(<PremiumUpsellSheet />);
    await act(async () =>
      useFreeTier.getState().openUpsell({ reason: 'skip', retryAt: Date.now() + 60_000, limit: 6 }),
    );
    expect(screen.getByText('You’re out of skips')).toBeTruthy();
    await act(async () => useFreeTier.getState().closeUpsell());
    expect(screen.getByTestId('sheet-visible')).toHaveTextContent('false');
    expect(screen.getByText('You’re out of skips')).toBeTruthy();
    expect(screen.queryByText('ZoʻrNavo Premium')).toBeNull();
  });

  it('SheetHost: yopilishda oxirgi kontent qoladi; har ochilish yangi `openId`', async () => {
    mockQuality = { quality: 'high', max: 'high' };
    await render(<SheetHost />);
    const id0 = useSheet.getState().openId;
    await act(async () => useSheet.getState().open({ kind: 'quality' }));
    expect(useSheet.getState().openId).toBe(id0 + 1);
    expect(screen.getByTestId('quality-sheet')).toBeTruthy();
    await act(async () => useSheet.getState().close());
    expect(screen.getByTestId('sheet-visible')).toHaveTextContent('false');
    expect(screen.getByTestId('quality-sheet')).toBeTruthy();
  });
});

describe('2. to\'liq pleyer "⋯" — trek amallari', () => {
  it('"⋯" tugmasi trek amallari oynasini ochadi (ulashish emas)', () => {
    // Manba tekshiruvi: FullPlayer'ni to'liq render qilish (reanimated, gesture, pleyer) bu testga og'ir.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const src: string = require('fs').readFileSync(
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('path').join(__dirname, '../components/player/FullPlayer.tsx'),
      'utf8',
    );
    // Formatlashga bog'liq bo'lmasin: butun JSX elementi (`<IconButton ... />`) olinadi.
    const at = src.indexOf('testID="full-player-more"');
    expect(at).toBeGreaterThan(-1);
    const line = src.slice(src.lastIndexOf('<', at), src.indexOf('/>', at));
    expect(line).toContain("openSheet({ kind: 'track', track, fromPlayer: true })");
    expect(line).not.toContain('shareLink');
  });

  it('pleyerdan ochilgan trek menyusi: sifat va uyqu taymeri ham bor; bosilsa mos oyna ochiladi', async () => {
    mockQuality = { quality: 'high', max: 'high' };
    const track = TRACKS[0]!;
    const onClose = jest.fn();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
    const wrap = (n: ReactNode) => <QueryClientProvider client={qc}>{n}</QueryClientProvider>;
    const r = await render(wrap(<TrackActions track={track} fromPlayer onClose={onClose} />));
    // Matn faqat bor bo'lsa taklif qilinadi
    expect(screen.queryByText('Lyrics')).toBeNull();
    qc.setQueryData(['track', track.id], { ...track, lyrics: { synced: false, lines: [] } });
    expect(await screen.findByText('Lyrics')).toBeTruthy();
    for (const label of [
      'Add to playlist',
      'Go to artist',
      'Share',
      'Lyrics',
      'Wave from this track',
      'Sleep timer',
    ])
      expect(screen.getByText(label)).toBeTruthy();
    expect(screen.getByTestId('track-action-quality')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('track-action-quality'));
    expect(useSheet.getState().content).toEqual({ kind: 'quality' });
    await r.rerender(wrap(<TrackActions track={track} onClose={onClose} />));
    expect(screen.queryByTestId('track-action-quality')).toBeNull(); // ro'yxatdagi menyuda — yo'q
    await r.unmount();
    qc.clear();
    useSheet.getState().close();
  });

  it('sheet store: pleyerdan ochilgan trek menyusi `fromPlayer` belgisini saqlaydi', () => {
    const track = { id: 't1', title: 'T', artists: [] } as unknown as TrackSummary;
    useSheet.getState().open({ kind: 'track', track, fromPlayer: true });
    expect(useSheet.getState().content).toEqual({ kind: 'track', track, fromPlayer: true });
    useSheet.getState().close();
  });
});

describe('6. "Erta tinglash" kirish nuqtalari', () => {
  const card = (over: Partial<PresaleCard>): PresaleCard => ({
    id: '00000000-0000-4000-9000-000000000001',
    albumId: '00000000-0000-4000-9000-0000000000a1',
    albumSlug: 'x',
    title: 'X',
    artistName: 'A',
    artistId: '00000000-0000-4000-9000-0000000000b1',
    coverUrl: null,
    priceUzs: 15000,
    status: 'live',
    startsAt: '2026-12-01T00:00:00.000Z',
    premiereAt: '2027-01-10T00:00:00.000Z',
    supportersCount: 1,
    ...over,
  });

  it("findPresale: albom yoki artist bo'yicha; sotuvdagi birinchi, keyin eng yaqin premyera", () => {
    const a = card({
      id: '00000000-0000-4000-9000-000000000002',
      status: 'approved',
      premiereAt: '2027-01-05T00:00:00.000Z',
    });
    const b = card({
      id: '00000000-0000-4000-9000-000000000003',
      status: 'live',
      premiereAt: '2027-02-01T00:00:00.000Z',
    });
    expect(findPresale([a, b], { artistId: a.artistId })?.id).toBe(b.id);
    expect(findPresale([a], { albumId: a.albumId })?.id).toBe(a.id);
    expect(findPresale([a, b], { albumId: '00000000-0000-4000-9000-0000000000ff' })).toBeNull();
    expect(findPresale([a, b], {})).toBeNull();
  });

  async function renderWithQuery(node: ReactNode) {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const r = await render(<QueryClientProvider client={qc}>{node}</QueryClientProvider>);
    return { ...r, qc };
  }

  it('presale_enabled yoqiq: bosh sahifa javoni va reliz banneri presale sahifasiga olib boradi', async () => {
    mockSettings = { ...DEFAULT_PUBLIC_SETTINGS, presale_enabled: true };
    mockCards = [card({})];
    const { qc, unmount } = await renderWithQuery(
      <View>
        <PremieresShelf cardSize={120} />
        <PresaleEntryBanner albumId={mockCards[0]!.albumId} />
      </View>,
    );
    expect(await screen.findByTestId('premieres-shelf')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('presale-entry'));
    expect(router.push).toHaveBeenCalledWith(`/presale/${mockCards[0]!.id}`);
    await unmount();
    qc.clear();
  });

  it.each([
    ['uz-Latn', 'Premyera: 28-dekabr'],
    ['uz-Cyrl', 'Премьера: 28-декабр'],
    ['ru', 'Премьера: 28 декабря'],
    ['en', 'Premiere: 28 December'],
  ])('banner sanasi %s: oy nomi bilan va Toshkent kuni', async (lng, expected) => {
    await i18n.changeLanguage(lng);
    mockSettings = { ...DEFAULT_PUBLIC_SETTINGS, presale_enabled: true };
    mockCards = [card({ premiereAt: '2026-12-27T20:00:00.000Z' })]; // Toshkentda 28-dekabr 01:00
    const { qc, unmount } = await renderWithQuery(
      <PresaleEntryBanner albumId={mockCards[0]!.albumId} />,
    );
    expect(await screen.findByText(expected)).toBeTruthy();
    await unmount();
    qc.clear();
  });

  it("presale_enabled o'chiq: hech narsa ko'rinmaydi va so'rov yuborilmaydi", async () => {
    mockSettings = { ...DEFAULT_PUBLIC_SETTINGS, presale_enabled: false };
    mockCards = [card({})];
    mockPremieres.mockClear();
    const { toJSON, qc, unmount } = await renderWithQuery(
      <View>
        <PremieresShelf cardSize={120} />
        <PresaleEntryBanner artistId={mockCards[0]!.artistId} />
      </View>,
    );
    expect(screen.queryByTestId('premieres-shelf')).toBeNull();
    expect(screen.queryByTestId('presale-entry')).toBeNull();
    expect(mockPremieres).not.toHaveBeenCalled();
    expect(toJSON()).toBeTruthy();
    await unmount();
    qc.clear();
  });

  it("ommaviy sozlamalar sxemasi: presale_enabled standart — o'chiq", () => {
    expect(DEFAULT_PUBLIC_SETTINGS.presale_enabled).toBe(false);
  });
});

describe('7. mock rejim: sessiya va persona saqlanishi (faqat mock)', () => {
  const g = globalThis as Record<string, unknown>;
  const fakeStorage = () => {
    const data = new Map<string, string>();
    return {
      data,
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    };
  };
  afterEach(() => {
    delete g.window;
    delete g.location;
    delete g.localStorage;
  });

  it('mock: localStorage (yangi tab / yangi kontekstda ham login saqlanadi); haqiqiy rejim — hech qachon', () => {
    const local = fakeStorage();
    const session = fakeStorage();
    g.window = { localStorage: local, sessionStorage: session };
    expect(mockSessionStorage(true)).toBe(local);
    expect(mockSessionStorage(false)).toBeNull();
  });

  it("`?persona=` ilova ochilishida (kirishdan oldin) saqlanadi va keyin URL'siz ham amal qiladi", () => {
    const ls = fakeStorage();
    g.localStorage = ls;
    g.location = { search: '?persona=premium' };
    expect(captureMockPersona()).toBe('premium');
    expect(ls.data.get('zv-mock-persona')).toBe('premium');
    g.location = { search: '' }; // kirishdan keyin: URL'da parametr yo'q
    expect(mockPersona()).toBe('premium');
    g.location = { search: '?persona=bogus' };
    expect(mockPersona()).toBe('premium');
  });
});
