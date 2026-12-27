/** "To'lqin" xabarlari (waveRuntime.startWaveWithToast): bepul dvigatelda — taklif + "Premium olish". */
const mockToast = jest.fn();
const mockOqim = { startFromTrack: jest.fn(), startFromSeed: jest.fn() };
const mockRadio = { start: jest.fn() };
jest.mock('@/stores/toast', () => ({ toast: (...a: unknown[]) => mockToast(...a) }));
jest.mock('@/oqim/runtime', () => ({ oqim: mockOqim }));
jest.mock('@/social/radioRuntime', () => ({ radio: mockRadio }));
jest.mock('@/player', () => ({ usePlayer: jest.fn() }));
jest.mock('@/features/listener/clientConfig', () => ({ useFlag: () => true }));
jest.mock('@/oqim/access', () => ({ useOqimAccess: jest.fn() }));
jest.mock('@/oqim/i18n', () => ({
  oqimT: (k: string, v?: { title: string }) => (v ? `${k}:${v.title}` : k),
}));
jest.mock('@/lib/logger', () => ({ logger: { warn: jest.fn() } }));

// Modul mock'lar e'lon qilingandan keyin yuklanadi (`createWave` modul darajasida stub'larni oladi).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { startWaveWithToast } = require('@/oqim/waveRuntime') as typeof import('@/oqim/waveRuntime');

const nav = () => ({ login: jest.fn(), premium: jest.fn() });
const album = { type: 'album' as const, id: 'b1', title: 'Albom' };

describe("to'lqin xabarlari", () => {
  beforeEach(() => jest.clearAllMocks());

  it('bepul dvigatel (oqim huquqi yo\'q) — xabar taklifning o\'zi, tugma "Premium olish" → /premium', async () => {
    mockRadio.start.mockResolvedValue('Albom');
    const n = nav();
    await startWaveWithToast(
      album,
      { authed: true, canPlay: false, canTune: false, enabled: true },
      n,
    );
    expect(mockRadio.start).toHaveBeenCalledWith('album', 'b1');
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'waveUpsell',
        actionLabel: 'getPremium',
        onAction: n.premium,
      }),
    );
  });

  it('listener.oqim o\'chiq — bepul dvigatel taklifsiz; oqim — "To\'lqin boshlandi"', async () => {
    mockRadio.start.mockResolvedValue('Albom');
    await startWaveWithToast(
      album,
      { authed: true, canPlay: false, canTune: false, enabled: false },
      nav(),
    );
    expect(mockToast).toHaveBeenLastCalledWith({
      message: 'fromTrackStarted:Albom',
      tone: 'success',
    });
    mockOqim.startFromSeed.mockResolvedValue({ count: 3 });
    await startWaveWithToast(
      album,
      { authed: true, canPlay: true, canTune: true, enabled: true },
      nav(),
    );
    expect(mockToast).toHaveBeenLastCalledWith({
      message: 'fromTrackStarted:Albom',
      tone: 'success',
    });
  });

  it("mehmon — kirish; bo'sh to'plam — xato xabari", async () => {
    const n = nav();
    await startWaveWithToast(album, { authed: false, canPlay: false, canTune: false }, n);
    expect(n.login).toHaveBeenCalled();
    mockRadio.start.mockResolvedValue(null);
    await startWaveWithToast(album, { authed: true, canPlay: false, canTune: false }, n);
    expect(mockToast).toHaveBeenLastCalledWith({ message: 'startError', tone: 'error' });
  });
});
