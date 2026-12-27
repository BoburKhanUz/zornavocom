import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';
import { haptics, setHapticsEnabled } from '@/lib/haptics';
import { migrateSettings, SETTINGS_STORE_VERSION, useSettings } from '@/stores/settings';

const mockKv = new Map<string, string>();
jest.mock('@/lib/kvStorage', () => ({
  kvStorage: {
    getItem: async (k: string) => mockKv.get(k) ?? null,
    setItem: async (k: string, v: string) => void mockKv.set(k, v),
    removeItem: async (k: string) => void mockKv.delete(k),
  },
}));
jest.mock('expo-haptics', () => ({
  selectionAsync: jest.fn(async () => undefined),
  impactAsync: jest.fn(async () => undefined),
  notificationAsync: jest.fn(async () => undefined),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
}));

const h = Haptics as jest.Mocked<typeof Haptics>;
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  jest.clearAllMocks();
  useSettings.setState({ hapticsEnabled: true });
});

describe('lib/haptics', () => {
  it('yoqiq: har bir funksiya mos expo-haptics chaqiruviga tushadi', () => {
    haptics.tap();
    haptics.light();
    haptics.medium();
    haptics.success();
    haptics.warning();
    haptics.error();
    expect(h.selectionAsync).toHaveBeenCalledTimes(1);
    expect(h.impactAsync.mock.calls).toEqual([['light'], ['medium']]);
    expect(h.notificationAsync.mock.calls).toEqual([['success'], ['warning'], ['error']]);
  });

  it("Sozlamalarda o'chirilgan bo'lsa — hech narsa chaqirilmaydi", () => {
    useSettings.getState().setHapticsEnabled(false);
    haptics.tap();
    haptics.light();
    haptics.medium();
    haptics.success();
    haptics.warning();
    haptics.error();
    expect(h.selectionAsync).not.toHaveBeenCalled();
    expect(h.impactAsync).not.toHaveBeenCalled();
    expect(h.notificationAsync).not.toHaveBeenCalled();
  });

  it("web'da jim", () => {
    const prev = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
    try {
      haptics.light();
      expect(h.impactAsync).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(Platform, 'OS', { value: prev, configurable: true });
    }
  });

  it('hech qachon xato otmaydi (rad etilgan promise va sinxron xato)', async () => {
    h.impactAsync.mockImplementationOnce(() => Promise.reject(new Error('no module')));
    h.selectionAsync.mockImplementationOnce(() => {
      throw new Error('sync');
    });
    expect(() => haptics.light()).not.toThrow();
    expect(() => haptics.tap()).not.toThrow();
    await flush();
  });
});

describe('settings: hapticsEnabled', () => {
  it('standart — yoqiq; almashtiriladi va saqlanadi', async () => {
    useSettings.setState(useSettings.getInitialState(), true);
    expect(useSettings.getState().hapticsEnabled).toBe(true);
    useSettings.getState().setHapticsEnabled(false);
    expect(useSettings.getState().hapticsEnabled).toBe(false);
    await flush();
    const saved = JSON.parse(mockKv.get('zornavo.settings.v1') ?? '{}');
    expect(saved.version).toBe(SETTINGS_STORE_VERSION);
    expect(saved.state.hapticsEnabled).toBe(false);
    useSettings.getState().setHapticsEnabled(true);
    await flush();
    expect(JSON.parse(mockKv.get('zornavo.settings.v1')!).state.hapticsEnabled).toBe(true);
  });

  it("v1 saqlangan holat: boshqa sozlamalar saqlanadi, vibratsiya yoqiq bo'ladi", async () => {
    mockKv.set(
      'zornavo.settings.v1',
      JSON.stringify({
        version: 1,
        state: { audioQuality: 'high', normalize: false, crossfadeSec: 4 },
      }),
    );
    await useSettings.persist.rehydrate();
    const s = useSettings.getState();
    expect(s.audioQuality).toBe('high');
    expect(s.normalize).toBe(false);
    expect(s.crossfadeSec).toBe(4);
    expect(s.hapticsEnabled).toBe(true);
  });

  it('migrateSettings: buzilgan qiymatlarga chidamli', () => {
    expect(migrateSettings(null, 1)).toEqual({ hapticsEnabled: true, audioQuality: 'auto' });
    expect(migrateSettings({ hapticsEnabled: 'x' }, 2)).toEqual({
      hapticsEnabled: true,
      audioQuality: 'auto',
    });
    expect(migrateSettings({ hapticsEnabled: false, audioQuality: 'low' }, 2)).toEqual({
      hapticsEnabled: false,
      audioQuality: 'low',
    });
  });

  it("Sozlamalar kaliti: o'chirish — jim, yoqish — bitta light()", () => {
    setHapticsEnabled(false);
    expect(useSettings.getState().hapticsEnabled).toBe(false);
    expect(h.impactAsync).not.toHaveBeenCalled();
    setHapticsEnabled(true);
    expect(useSettings.getState().hapticsEnabled).toBe(true);
    expect(h.impactAsync.mock.calls).toEqual([['light']]);
  });
});
