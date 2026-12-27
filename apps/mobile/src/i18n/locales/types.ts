import type { Translation } from './uz-Latn';

export type DeepStrings<T> = {
  [K in keyof T]: T[K] extends string ? string : DeepStrings<T[K]> & Record<string, string>;
};
/** Rus tilida ko'plik shakllari ko'proq (_few, _many) — ular ixtiyoriy qo'shimcha kalitlar. */
export type LocaleResource = DeepStrings<Translation> & Record<string, unknown>;
