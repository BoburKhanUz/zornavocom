import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as shared from '@zornavo/shared';
import {
  API_ERROR_CODES,
  API_ERROR_MESSAGES,
  compareCatalogs,
  formatCatalogIssues,
} from '@zornavo/shared';
import { extractApiErrorCodes } from '../src/api-error-codes';

const ROOT = resolve(__dirname, '../../..');

describe('API xato kodlari', () => {
  const { codes, unresolved } = extractApiErrorCodes(
    resolve(ROOT, 'apps/api/src'),
    ROOT,
    shared as unknown as Record<string, unknown>,
  );

  it('API qaytaradigan har bir kod uchun @zornavo/shared API_ERROR_MESSAGES da matn bor', () => {
    const known = new Set<string>(API_ERROR_CODES);
    const missing = [...codes.keys()].filter((c) => !known.has(c)).sort();
    const where = missing
      .map(
        (c) =>
          `${c} — ${codes
            .get(c)!
            .map((x) => `${x.file}:${x.line}`)
            .join(', ')}`,
      )
      .join('\n');
    expect(missing, `packages/shared/src/i18n/api-errors.ts ga qo'shing:\n${where}`).toEqual([]);
  });

  it("kod ifodasi aniqlanmagan joylar yo'q (Errors/AppException ga satr yoki shared konstanta bering)", () => {
    const real = unresolved.filter((u) => !u.file.endsWith('common/errors/app-exception.ts'));
    expect(real).toEqual([]);
  });

  it("ro'yxatda API'da ishlatilmaydigan eskirgan kodlar yo'q", () => {
    // Klientlar ham qo'llaydigan transport kodlari API manbasida bo'lmasligi mumkin
    const stale = API_ERROR_CODES.filter((c) => !codes.has(c));
    expect(stale).toEqual([]);
  });

  it("4 tilda to'liq va bo'sh emas", () => {
    const issues = compareCatalogs(API_ERROR_MESSAGES['uz-Latn'], {
      'uz-Cyrl': API_ERROR_MESSAGES['uz-Cyrl'],
      ru: API_ERROR_MESSAGES.ru,
      en: API_ERROR_MESSAGES.en,
    });
    expect(issues, formatCatalogIssues(issues)).toEqual([]);
  });
});
