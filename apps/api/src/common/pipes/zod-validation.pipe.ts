import { PipeTransform } from '@nestjs/common';
import type { z } from 'zod';
import { Errors } from '../errors/app-exception';

/**
 * Tana/query yo'q bo'lsa (`undefined`) `{}` sifatida tekshiriladigan sxemalar: obyekt, discriminated union va
 * transform/preprocess (Zod 4 da `pipe`; Zod 3 dagi `ZodEffects`ning o'rni).
 */
function isObjectLike(schema: z.ZodType): boolean {
  const def = schema._zod.def as { type: string; discriminator?: string };
  return (
    def.type === 'object' ||
    def.type === 'pipe' ||
    (def.type === 'union' && typeof def.discriminator === 'string')
  );
}

/** `VALIDATION_ERROR.details[]` elementi — klientlar `message` (shared validatsiya kodi) va `path` ni o'qiydi. */
export interface ValidationIssueDetail {
  path: string;
  message: string;
  code: string;
}

/**
 * Zod 4 issue kodi → API kontraktidagi (Zod 3 davridagi) kod. `details[].code` klientlar uchun barqaror bo'lib qoladi:
 * Zod 4 `invalid_format` (regex/email/uuid/url/...) — `invalid_string`; `invalid_value` — `invalid_enum_value`
 * (bitta qiymatli — `invalid_literal`); discriminated union'da mos diskriminator topilmasa — `invalid_union_discriminator`.
 * Qolganlari (invalid_type, too_small, too_big, custom, unrecognized_keys, invalid_union, not_multiple_of) bir xil.
 */
export function legacyIssueCode(issue: z.core.$ZodIssue): string {
  switch (issue.code) {
    case 'invalid_format':
      return 'invalid_string';
    case 'invalid_value':
      return issue.values.length === 1 ? 'invalid_literal' : 'invalid_enum_value';
    case 'invalid_union':
      return (issue as { note?: string }).note === 'No matching discriminator'
        ? 'invalid_union_discriminator'
        : 'invalid_union';
    default:
      return issue.code;
  }
}

export const toValidationDetails = (error: z.ZodError): ValidationIssueDetail[] =>
  error.issues.map((i) => ({
    path: i.path.map(String).join('.'),
    message: i.message,
    code: legacyIssueCode(i),
  }));

/**
 * `@zornavo/shared` dagi Zod sxema bo'yicha tekshiradi va tozalangan qiymatni qaytaradi.
 * Noma'lum maydonlar tashlab yuboriladi (z.object default xatti-harakati).
 */
export class ZodValidationPipe<T extends z.ZodType> implements PipeTransform<unknown, z.output<T>> {
  constructor(private readonly schema: T) {}

  transform(value: unknown): z.output<T> {
    const result = this.schema.safeParse(
      value === undefined && isObjectLike(this.schema) ? {} : value,
    );
    if (!result.success) {
      throw Errors.badRequest(
        'VALIDATION_ERROR',
        "Ma'lumotlar noto'g'ri",
        toValidationDetails(result.error),
      );
    }
    return result.data;
  }
}
