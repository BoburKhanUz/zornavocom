import { describe, expect, it } from 'vitest';
import { moderationTypeLabel } from './moderation-labels';
import { uz } from '@/messages/uz';
import { ru } from '@/messages/ru';
import { en } from '@/messages/en';
import { uzCyrl as cy } from '@/messages/uz-Cyrl';

const tr =
  (dict: unknown) =>
  (key: string): string =>
    key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], dict) as string;

describe('moderationTypeLabel (I-10)', () => {
  it('singl relizi "Albom" emas, "Singl"; reliz turi bo\'lmasa — umumiy tur', () => {
    expect(moderationTypeLabel({ type: 'album', releaseType: 'single' }, tr(uz))).toBe('Singl');
    expect(moderationTypeLabel({ type: 'album', releaseType: 'ep' }, tr(ru))).toBe('EP');
    expect(moderationTypeLabel({ type: 'album', releaseType: null }, tr(uz))).toBe('Albom');
    expect(moderationTypeLabel({ type: 'track', releaseType: 'single' }, tr(en))).toBe('Track');
  });
  it('4 tilda barcha reliz turlari bor', () => {
    for (const d of [uz, ru, en, cy])
      for (const k of ['single', 'ep', 'album', 'compilation'])
        expect(tr(d)(`moderation.releaseTypes.${k}`)).toBeTruthy();
  });
});
