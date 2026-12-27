/**
 * Oqim ("Mening to'lqinim") admin API: sozlamalar (`oqim_access`, `oqim_config`, `audio_features_config` —
 * PUT /admin/settings/:key orqali, step-up), trek kayfiyat/faoliyat teglari va audio xususiyatlari backfill.
 * Mock rejimda xotiradagi soddalashtirilgan javoblar.
 */
import {
  AUDIO_FEATURES_CONFIG_DEFAULT,
  OQIM_CONFIG_DEFAULT,
  OQIM_ENDPOINTS as EP,
  type AudioFeaturesBackfillResult,
  type AudioFeaturesConfig,
  type OqimAccessMode,
  type OqimConfig,
  type TrackOqimTags,
  type TrackOqimTagsView,
} from '@zornavo/shared';
import { adminHttp, getApi, isMockMode } from '../api';
import type { SettingsUpdateResult } from '../settings-map';

export interface OqimAdminSettings {
  access: OqimAccessMode;
  config: OqimConfig;
  audioFeatures: AudioFeaturesConfig;
}
export interface MoodOption {
  id: string;
  name: string;
}

export interface OqimAdminApi {
  settings(): Promise<OqimAdminSettings>;
  save(
    changes: { key: 'oqim_access' | 'oqim_config' | 'audio_features_config'; value: unknown }[],
  ): Promise<SettingsUpdateResult>;
  moods(): Promise<MoodOption[]>;
  trackTags(trackId: string): Promise<TrackOqimTagsView>;
  setTrackTags(trackId: string, tags: TrackOqimTags): Promise<TrackOqimTagsView>;
  backfill(force: boolean): Promise<AudioFeaturesBackfillResult>;
}

const real = (): OqimAdminApi => {
  const c = adminHttp();
  return {
    settings: async () => {
      const raw = await c.get<Record<string, unknown>>('/admin/settings');
      const val = (k: string) => {
        const v = raw[k] as unknown;
        // GET /admin/settings: { key: value } yoki { key: { value } } — ikkalasini qabul qilamiz.
        return v && typeof v === 'object' && 'value' in (v as object)
          ? (v as { value: unknown }).value
          : v;
      };
      return {
        access: (val('oqim_access') as OqimAccessMode) ?? 'premium',
        config: { ...OQIM_CONFIG_DEFAULT, ...((val('oqim_config') as Partial<OqimConfig>) ?? {}) },
        audioFeatures: {
          ...AUDIO_FEATURES_CONFIG_DEFAULT,
          ...((val('audio_features_config') as Partial<AudioFeaturesConfig>) ?? {}),
        },
      };
    },
    save: (changes) => getApi().updateSettings(changes),
    moods: async () => {
      const list = await c.get<{ id: string; name: string }[]>('/moods');
      return list.map((m) => ({ id: m.id, name: m.name }));
    },
    trackTags: (id) => c.get<TrackOqimTagsView>(EP.adminTrackTags(id)),
    setTrackTags: (id, tags) => c.put<TrackOqimTagsView>(EP.adminTrackTags(id), tags),
    backfill: (force) => c.post<AudioFeaturesBackfillResult>(EP.adminBackfill, { force }),
  };
};

const mock = (): OqimAdminApi => {
  let s: OqimAdminSettings = {
    access: 'premium',
    config: structuredClone(OQIM_CONFIG_DEFAULT),
    audioFeatures: { ...AUDIO_FEATURES_CONFIG_DEFAULT },
  };
  const tags = new Map<string, TrackOqimTags>();
  const wait = <T>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), 150));
  const MOODS: MoodOption[] = [
    { id: 'f0000000-0000-4000-8000-000000000001', name: 'Quvnoq' },
    { id: 'f0000000-0000-4000-8000-000000000002', name: 'Romantik' },
    { id: 'f0000000-0000-4000-8000-000000000003', name: 'Xotirjam' },
    { id: 'f0000000-0000-4000-8000-000000000004', name: 'Energiya' },
    { id: 'f0000000-0000-4000-8000-000000000005', name: "G'amgin" },
  ];
  const view = (id: string): TrackOqimTagsView => ({
    ...(tags.get(id) ?? { moodIds: [], activities: [] }),
    features: {
      tempoBpm: 118,
      energy: 0.64,
      loudnessLufs: -9.2,
      dynamicRangeDb: 7.5,
      instrumentalHint: 0.2,
      speechHint: 0.1,
      computedAt: new Date().toISOString(),
    },
  });
  return {
    settings: () => wait(structuredClone(s)),
    save: async (changes) => {
      for (const ch of changes) {
        if (ch.key === 'oqim_access') s = { ...s, access: ch.value as OqimAccessMode };
        if (ch.key === 'oqim_config') s = { ...s, config: ch.value as OqimConfig };
        if (ch.key === 'audio_features_config')
          s = { ...s, audioFeatures: ch.value as AudioFeaturesConfig };
      }
      return wait({ applied: changes.map((c) => c.key), pending: [], pendingKeys: [] });
    },
    moods: () => wait(MOODS),
    trackTags: (id) => wait(view(id)),
    setTrackTags: (id, t) => {
      tags.set(id, t);
      return wait(view(id));
    },
    backfill: () => wait({ enqueued: true as const, jobId: null }),
  };
};

let instance: OqimAdminApi | null = null;
export function oqimAdminApi(): OqimAdminApi {
  instance ??= isMockMode() ? mock() : real();
  return instance;
}
