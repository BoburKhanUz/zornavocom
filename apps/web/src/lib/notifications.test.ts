import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { notificationText } from './notifications';
import en from '../messages/en.json';
import ru from '../messages/ru.json';
import uzCyrl from '../messages/uz-Cyrl.json';
import uzLatn from '../messages/uz-Latn.json';

const ALL = { 'uz-Latn': uzLatn, 'uz-Cyrl': uzCyrl, ru, en } as const;

describe('notificationText — notifications.legal_update (4 til)', () => {
  for (const [locale, messages] of Object.entries(ALL)) {
    it(locale, () => {
      const t = createTranslator({ locale, messages, namespace: 'notifications' }) as never;
      const r = notificationText({ titleKey: 'notifications.legal_update', params: { document: 'Foydalanish shartlari', date: '2027-01-25', version: 2 } }, t);
      expect(r.title).toContain('Foydalanish shartlari');
      expect(r.body).toContain('2027-01-25');
      expect(r.body).not.toContain('{');
    });
  }
  it("noma'lum kalit — umumiy matn", () => {
    const t = createTranslator({ locale: 'en', messages: en, namespace: 'notifications' }) as never;
    expect(notificationText({ titleKey: 'notifications.something_new', params: null }, t)).toEqual({ title: 'New notification', body: null });
  });
});
