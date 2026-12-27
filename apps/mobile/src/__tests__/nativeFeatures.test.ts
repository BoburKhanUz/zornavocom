import { EQ_BANDS_HZ, EQ_PRESET_LIST } from '@zornavo/shared';
import { createAudioFx, levelsForDevice } from '@/features/audioFx';
import {
  androidSetFormat,
  createRingtoneSetter,
  RingtoneSetError,
  ringtoneMime,
  waitForActive,
} from '@/features/ringtoneSetter';
import { fadeMultiplier, inFadeWindow, wasAutoAdvance } from '@/player/crossfade';
import { useSettings } from '@/stores/settings';
import type { NativeAudioFxModule } from '../../modules/zornavo-audio-fx';
import type { NativeRingtoneModule } from '../../modules/zornavo-ringtone';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const plugin = require('../../plugins/with-zornavo-native');

describe('ringtone setter', () => {
  function native(over: Partial<NativeRingtoneModule> = {}) {
    let canWrite = false;
    const n = {
      canWriteSettings: jest.fn(() => canWrite),
      openWriteSettings: jest.fn(() => {
        canWrite = true;
      }),
      saveToMediaStore: jest.fn(async () => 'content://media/external_primary/audio/media/42'),
      setDefault: jest.fn(async () => true),
      ...over,
    };
    return { n, grant: (v: boolean) => (canWrite = v) };
  }
  const base = {
    url: 'https://cdn/x.mp3',
    fileName: 'x.mp3',
    title: 'Yalla',
    format: 'mp3' as const,
    kind: 'ringtone' as const,
  };
  const deps = (
    n: NativeRingtoneModule | null,
    over: Partial<Parameters<typeof createRingtoneSetter>[0]> = {},
  ) => ({
    platform: 'android',
    androidApi: 34,
    native: n,
    download: jest.fn(async () => 'file:///cache/x.mp3'),
    requestStoragePermission: jest.fn(async () => true),
    confirmOpenSettings: jest.fn(async () => true),
    waitForForeground: jest.fn(async () => undefined),
    ...over,
  });

  it('Android 10+: saves to MediaStore, asks for WRITE_SETTINGS, applies after returning from settings', async () => {
    const { n } = native();
    const d = deps(n);
    const s = createRingtoneSetter(d);
    expect(s.mode()).toBe('native');
    await expect(s.set(base)).resolves.toBe('applied');
    expect(d.requestStoragePermission).not.toHaveBeenCalled();
    expect(n.saveToMediaStore).toHaveBeenCalledWith(
      'file:///cache/x.mp3',
      'Yalla',
      'audio/mpeg',
      'ringtone',
    );
    expect(d.confirmOpenSettings).toHaveBeenCalled();
    expect(n.openWriteSettings).toHaveBeenCalled();
    expect(d.waitForForeground).toHaveBeenCalled();
    expect(n.setDefault).toHaveBeenCalledWith(
      'content://media/external_primary/audio/media/42',
      'ringtone',
    );
  });

  it('permission already granted — no dialog', async () => {
    const { n, grant } = native();
    grant(true);
    const d = deps(n);
    await expect(createRingtoneSetter(d).set({ ...base, kind: 'alarm' })).resolves.toBe('applied');
    expect(d.confirmOpenSettings).not.toHaveBeenCalled();
    expect(n.setDefault).toHaveBeenCalledWith(expect.any(String), 'alarm');
  });

  it('user declines or does not grant WRITE_SETTINGS — file stays in the system list ("saved")', async () => {
    const { n } = native();
    await expect(
      createRingtoneSetter(deps(n, { confirmOpenSettings: async () => false })).set(base),
    ).resolves.toBe('saved');
    const { n: n2 } = native({ openWriteSettings: jest.fn() });
    await expect(createRingtoneSetter(deps(n2)).set(base)).resolves.toBe('saved');
    expect(n2.setDefault).not.toHaveBeenCalled();
  });

  it('Android 9 and lower: requests storage permission; denial is reported', async () => {
    const { n } = native();
    const d = deps(n, { androidApi: 28, requestStoragePermission: jest.fn(async () => false) });
    await expect(createRingtoneSetter(d).set(base)).rejects.toEqual(
      new RingtoneSetError('STORAGE_DENIED'),
    );
    expect(n.saveToMediaStore).not.toHaveBeenCalled();
    const { n: n3 } = native({
      saveToMediaStore: jest.fn(async () =>
        Promise.reject(Object.assign(new Error('x'), { code: 'ERR_STORAGE_PERMISSION' })),
      ),
    });
    await expect(
      createRingtoneSetter(deps(n3, { androidApi: 28 })).set(base),
    ).rejects.toMatchObject({ code: 'STORAGE_DENIED' });
  });

  it('iOS → instructions; no native module → unavailable; m4r is never written on Android', async () => {
    expect(createRingtoneSetter(deps(null, { platform: 'ios' })).mode()).toBe('ios_instructions');
    await expect(createRingtoneSetter(deps(null, { platform: 'ios' })).set(base)).resolves.toBe(
      'ios_instructions',
    );
    expect(createRingtoneSetter(deps(null)).mode()).toBe('unavailable');
    await expect(createRingtoneSetter(deps(null)).set(base)).resolves.toBe('unavailable');
    const { n } = native();
    await expect(
      createRingtoneSetter(deps(n)).set({ ...base, format: 'm4r' }),
    ).rejects.toMatchObject({ code: 'FORMAT_UNSUPPORTED' });
    expect(ringtoneMime('ogg')).toBe('audio/ogg');
    expect(androidSetFormat('m4r', ['mp3', 'ogg', 'm4r'])).toBe('mp3');
    expect(androidSetFormat('ogg', ['mp3', 'ogg'])).toBe('ogg');
    expect(androidSetFormat('mp3', ['m4r'])).toBeNull();
  });

  it('waitForActive resolves when the app comes back to the foreground', async () => {
    let l: (s: string) => void = () => undefined;
    const removed = jest.fn();
    const p = waitForActive(
      { addEventListener: (_t, cb) => ((l = cb), { remove: removed }) },
      10_000,
    );
    l('active'); // hali chiqib ketmagan — e'tiborsiz
    l('background');
    l('active');
    await p;
    expect(removed).toHaveBeenCalled();
  });
});

describe('equalizer', () => {
  it('maps presets onto the standard Android 5 bands exactly as Kotlin EqMapping does', () => {
    expect(levelsForDevice('bass', EQ_BANDS_HZ, -1500, 1500)).toEqual([600, 400, 0, -100, 0]);
    expect(levelsForDevice('bass', EQ_BANDS_HZ, -300, 300)).toEqual([300, 300, 0, -100, 0]);
    const odd = levelsForDevice('bass', [30, 120, 20000], -1500, 1500);
    expect(odd[0]).toBe(600);
    expect(odd[2]).toBe(0);
    expect(odd[1]!).toBeGreaterThan(400);
    expect(odd[1]!).toBeLessThan(600);
    for (const p of EQ_PRESET_LIST)
      expect(levelsForDevice(p, EQ_BANDS_HZ, -1500, 1500)).toHaveLength(5);
  });

  function fakeFx(
    session = 77,
  ): NativeAudioFxModule & { setEqualizer: jest.Mock; getPlayerAudioSessionId: jest.Mock } {
    return {
      getPlayerAudioSessionId: jest.fn(() => session),
      getEqualizerInfo: jest.fn(() => ({
        bands: 5,
        centersHz: [...EQ_BANDS_HZ],
        minLevelMb: -1500,
        maxLevelMb: 1500,
      })),
      setEqualizer: jest.fn(() => true),
      release: jest.fn(),
    };
  }

  it('capabilities per platform (iOS: no EQ, crossfade yes; web preview: neither)', () => {
    expect(createAudioFx({ platform: 'ios', native: null, nativeEngine: true }).sync()).toEqual({
      eq: false,
      eqReason: 'platform',
      crossfade: true,
    });
    expect(createAudioFx({ platform: 'web', native: null, nativeEngine: false }).sync()).toEqual({
      eq: false,
      eqReason: 'no_module',
      crossfade: false,
    });
    expect(
      createAudioFx({ platform: 'android', native: null, nativeEngine: true }).sync(),
    ).toMatchObject({ eq: false, eqReason: 'no_module' });
    expect(
      createAudioFx({ platform: 'android', native: fakeFx(0), nativeEngine: true }).sync(),
    ).toMatchObject({ eq: false, eqReason: 'no_session' });
  });

  it('applies the preset to the player session once, re-applies when the session changes, flat disables', () => {
    const n = fakeFx();
    const fx = createAudioFx({ platform: 'android', native: n, nativeEngine: true });
    expect(fx.setPreset('rock')).toMatchObject({ eq: true });
    expect(n.setEqualizer).toHaveBeenLastCalledWith(77, true, [400, 200, -200, 200, 400]);
    fx.sync();
    expect(n.setEqualizer).toHaveBeenCalledTimes(1);
    n.getPlayerAudioSessionId.mockReturnValue(78);
    fx.sync();
    expect(n.setEqualizer).toHaveBeenLastCalledWith(78, true, [400, 200, -200, 200, 400]);
    fx.setPreset('flat');
    expect(n.setEqualizer).toHaveBeenLastCalledWith(78, false, []);
  });

  it('marks EQ unsupported when the device has no Equalizer effect', () => {
    const n = fakeFx();
    n.setEqualizer.mockImplementation(() => {
      throw Object.assign(new Error('no'), { code: 'ERR_EQ_UNSUPPORTED' });
    });
    const fx = createAudioFx({ platform: 'android', native: n, nativeEngine: true });
    expect(fx.setPreset('bass')).toMatchObject({ eq: false, eqReason: 'unsupported' });
  });

  it('settings: crossfade clamped to 0..12, unknown preset falls back to flat', () => {
    useSettings.getState().setCrossfade(30);
    expect(useSettings.getState().crossfadeSec).toBe(12);
    useSettings.getState().setCrossfade(-3);
    expect(useSettings.getState().crossfadeSec).toBe(0);
    useSettings.getState().setEqPreset('vocal');
    expect(useSettings.getState().eqPreset).toBe('vocal');
    useSettings.getState().setEqPreset('loud' as never);
    expect(useSettings.getState().eqPreset).toBe('flat');
  });
});

describe('crossfade curve', () => {
  const base = { crossfadeSec: 6, duration: 200, sinceAutoStart: null as number | null };
  it('fades out over the last N seconds and in after an automatic advance', () => {
    expect(fadeMultiplier({ ...base, position: 100 })).toBe(1);
    expect(fadeMultiplier({ ...base, position: 197 })).toBeCloseTo(Math.sin(Math.PI / 4));
    expect(fadeMultiplier({ ...base, position: 200 })).toBe(0);
    expect(fadeMultiplier({ ...base, position: 0, sinceAutoStart: 0 })).toBe(0);
    expect(fadeMultiplier({ ...base, position: 3, sinceAutoStart: 3 })).toBeCloseTo(
      Math.sin(Math.PI / 4),
    );
    expect(fadeMultiplier({ ...base, position: 10, sinceAutoStart: 10 })).toBe(1);
  });
  it('is off for 0 s and for tracks shorter than 2×N', () => {
    expect(fadeMultiplier({ ...base, crossfadeSec: 0, position: 199 })).toBe(1);
    expect(fadeMultiplier({ ...base, duration: 10, position: 9 })).toBe(1);
    expect(inFadeWindow({ ...base, duration: 10, position: 9 })).toBe(false);
  });
  it('fade window and auto-advance detection', () => {
    expect(inFadeWindow({ ...base, position: 195 })).toBe(true);
    expect(inFadeWindow({ ...base, position: 100 })).toBe(false);
    expect(inFadeWindow({ ...base, position: 2, sinceAutoStart: 2 })).toBe(true);
    expect(wasAutoAdvance(199, 200, 6)).toBe(true);
    expect(wasAutoAdvance(50, 200, 6)).toBe(false);
  });
});

describe('config plugin (with-zornavo-native)', () => {
  it('allows cleartext only for loopback in production', () => {
    const prod = plugin.buildNetworkSecurityXml({ allowCleartextAll: false });
    expect(prod).toContain('<base-config cleartextTrafficPermitted="false" />');
    expect(prod).toContain('<domain includeSubdomains="false">127.0.0.1</domain>');
    expect(plugin.buildNetworkSecurityXml({ allowCleartextAll: true })).toContain(
      '<base-config cleartextTrafficPermitted="true" />',
    );
  });
  it('adds networkSecurityConfig, WRITE_SETTINGS and legacy storage permission to the manifest', () => {
    const manifest = {
      manifest: { $: {}, application: [{ $: { 'android:name': '.MainApplication' } }] },
    };
    plugin.applyAndroidManifest(manifest);
    const m = manifest.manifest as unknown as {
      application: { $: Record<string, string> }[];
      'uses-permission': { $: Record<string, string> }[];
    };
    expect(m.application[0]!.$['android:networkSecurityConfig']).toBe(
      '@xml/zornavo_network_security_config',
    );
    // Android 14+ x86_64: GWP-ASan Hermes stekida ilovani ochilishda yiqitardi.
    expect(m.application[0]!.$['android:gwpAsanMode']).toBe('never');
    const perms = m['uses-permission'].map((p) => p.$);
    expect(perms).toContainEqual({ 'android:name': 'android.permission.WRITE_SETTINGS' });
    expect(perms).toContainEqual({
      'android:name': 'android.permission.WRITE_EXTERNAL_STORAGE',
      'android:maxSdkVersion': '28',
    });
  });
  it('enables ATS local networking without allowing arbitrary loads', () => {
    expect(
      plugin.applyInfoPlist({ NSAppTransportSecurity: { NSAllowsArbitraryLoads: false } }),
    ).toEqual({
      NSAppTransportSecurity: { NSAllowsArbitraryLoads: false, NSAllowsLocalNetworking: true },
    });
    expect(plugin.applyInfoPlist({}).NSAppTransportSecurity).toEqual({
      NSAllowsLocalNetworking: true,
      NSAllowsArbitraryLoads: false,
    });
  });
});
