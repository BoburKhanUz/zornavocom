import { describe, expect, it } from 'vitest';
import { compareCatalogs, formatCatalogIssues, translitMessages } from '@zornavo/shared';
import { commonEn, commonRu, commonUz } from './common';

describe('umumiy panel matnlari', () => {
  it("4 til: kalitlar, bo'sh qiymatlar, parametrlar, kirillda lotin qoldiqlari", () => {
    const issues = compareCatalogs(commonUz, {
      'uz-Cyrl': translitMessages(commonUz),
      ru: commonRu,
      en: commonEn,
    });
    expect(issues, formatCatalogIssues(issues)).toEqual([]);
  });
});
