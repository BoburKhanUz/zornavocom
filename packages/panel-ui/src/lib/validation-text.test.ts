import { describe, expect, it } from 'vitest';
import { BANK_DETAILS_ERROR_CODES, bankDetailsSchema } from '@zornavo/shared';
import { commonEn, commonRu, commonUz } from '../i18n/common';
import { createTranslator } from '../i18n/core';
import { ApiRequestError } from './api';
import { apiValidationText, validationText } from './validation-text';

describe('bank rekvizitlari validatsiya kodlari (W21)', () => {
  it("sxema matn emas, kod qaytaradi (bitta tilga bog'lanmagan)", () => {
    const r = bankDetailsSchema.safeParse({
      holderName: 'A',
      bankName: 'B',
      account: '123',
      mfo: '12',
      inn: '1',
    });
    expect(r.success).toBe(false);
    const byPath = Object.fromEntries(r.error!.issues.map((i) => [i.path.join('.'), i.message]));
    expect(byPath).toMatchObject({
      holderName: 'HOLDER_NAME_INVALID',
      bankName: 'BANK_NAME_INVALID',
      account: 'ACCOUNT_NUMBER_INVALID',
      mfo: 'MFO_INVALID',
      inn: 'INN_INVALID',
    });
  });

  it('har bir kodning uz/ru/en tarjimasi bor', () => {
    for (const dict of [commonUz, commonRu, commonEn]) {
      for (const code of BANK_DETAILS_ERROR_CODES)
        expect(dict.validationCodes[code], code).toMatch(/\S/);
    }
  });

  it("validationText: kod → tanlangan tildagi matn; boshqa xabar → fallback; xato yo'q → undefined", () => {
    const ru = createTranslator(commonRu);
    const en = createTranslator(commonEn);
    expect(validationText(ru as never, 'ACCOUNT_NUMBER_INVALID')).toBe(
      commonRu.validationCodes.ACCOUNT_NUMBER_INVALID,
    );
    expect(validationText(en as never, 'MFO_INVALID')).toBe('Bank code (MFO) must be 5 digits');
    expect(validationText(en as never, 'String must contain at least 3 character(s)')).toBe(
      commonEn.validation.invalid,
    );
    expect(validationText(en as never, 'whatever', 'custom')).toBe('custom');
    expect(validationText(en as never, undefined)).toBeUndefined();
  });

  it('apiValidationText: API VALIDATION_ERROR.details dagi kod tarjimasi', () => {
    const uz = createTranslator(commonUz);
    const err = new ApiRequestError(400, 'VALIDATION_ERROR', "Ma'lumotlar noto'g'ri", [
      { path: 'bank.holderName', message: 'Required', code: 'invalid_type' },
      { path: 'bank.inn', message: 'INN_INVALID', code: 'invalid_string' },
    ]);
    expect(apiValidationText(uz as never, err)).toBe(commonUz.validationCodes.INN_INVALID);
    expect(
      apiValidationText(
        uz as never,
        new ApiRequestError(400, 'VALIDATION_ERROR', 'x', [{ message: 'Required' }]),
      ),
    ).toBeNull();
    expect(apiValidationText(uz as never, new ApiRequestError(409, 'CONFLICT', 'x'))).toBeNull();
    expect(apiValidationText(uz as never, new Error('x'))).toBeNull();
  });
});

describe('W35: umumiy validatsiya kodlari (OTP/TOTP/2FA/telefon) — matn emas, kod', () => {
  it("isValidationCode: bank va umumiy kodlar; ixtiyoriy matn — yo'q", async () => {
    const { isValidationCode } = await import('./validation-text');
    for (const c of [
      'INN_INVALID',
      'OTP_CODE_INVALID',
      'TOTP_CODE_INVALID',
      'MFA_CODE_INVALID',
      'PHONE_INVALID',
      'USERNAME_TOO_SHORT',
    ])
      expect(isValidationCode(c), c).toBe(true);
    expect(isValidationCode("Kod 6 ta raqam bo'lishi kerak")).toBe(false);
    expect(isValidationCode('toString')).toBe(false);
  });

  it("ilova lug'atiga qo'shilgan VALIDATION_MESSAGES 4 tilda chiqadi (API details va forma xatosi)", async () => {
    const { VALIDATION_MESSAGES } = await import('@zornavo/shared');
    for (const [locale, common] of [
      ['uz-Latn', commonUz],
      ['ru', commonRu],
      ['en', commonEn],
    ] as const) {
      const t = createTranslator({
        ...common,
        validationCodes: { ...VALIDATION_MESSAGES[locale], ...common.validationCodes },
      });
      const err = new ApiRequestError(400, 'VALIDATION_ERROR', 'x', [
        { path: 'code', message: 'TOTP_CODE_INVALID' },
      ]);
      expect(apiValidationText(t as never, err)).toBe(
        VALIDATION_MESSAGES[locale].TOTP_CODE_INVALID,
      );
      expect(validationText(t as never, 'MFA_CODE_INVALID')).toBe(
        VALIDATION_MESSAGES[locale].MFA_CODE_INVALID,
      );
      expect(validationText(t as never, 'INN_INVALID')).toBe(common.validationCodes.INN_INVALID);
    }
    expect(VALIDATION_MESSAGES['uz-Cyrl'].OTP_CODE_INVALID).toMatch(/[А-Яа-яЎўҚқҒғҲҳ]/);
  });
});
