import 'i18next';
import type { ListenerTranslation } from './listener/uz-Latn';
import type { Translation } from './locales/uz-Latn';

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation';
    resources: { translation: Translation; listener: ListenerTranslation };
  }
}
