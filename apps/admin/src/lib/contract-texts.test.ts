import { describe, expect, it } from 'vitest';
import { contractTexts } from './content-api';

describe('contractTexts — yangi shartnoma versiyasi barcha tillar bilan', () => {
  it("ru/en/uz-Cyrl matnlari yo'qolmaydi", () => {
    expect(
      contractTexts({
        body: 'Lotin',
        texts: { 'uz-Latn': 'Lotin', ru: 'Русский текст', en: 'English', 'uz-Cyrl': 'Кирилл' },
      }),
    ).toEqual({ 'uz-Latn': 'Lotin', ru: 'Русский текст', en: 'English', 'uz-Cyrl': 'Кирилл' });
  });
  it("bo'sh tillar yuborilmaydi; faqat body bo'lsa uz-Latn", () => {
    expect(contractTexts({ body: 'Faqat lotin', texts: { ru: '  ' } })).toEqual({
      'uz-Latn': 'Faqat lotin',
    });
  });
});
