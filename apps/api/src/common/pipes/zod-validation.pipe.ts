import { PipeTransform } from '@nestjs/common';
import type { ZodTypeAny, z } from 'zod';
import { Errors } from '../errors/app-exception';

/**
 * `@zornavo/shared` dagi Zod sxema bo'yicha tekshiradi va tozalangan qiymatni qaytaradi.
 * Noma'lum maydonlar tashlab yuboriladi (z.object default xatti-harakati).
 */
export class ZodValidationPipe<T extends ZodTypeAny> implements PipeTransform<unknown, z.infer<T>> {
  constructor(private readonly schema: T) {}

  transform(value: unknown): z.infer<T> {
    const objectLike = ['ZodObject', 'ZodEffects', 'ZodDiscriminatedUnion'].includes(
      (this.schema._def as { typeName?: string }).typeName ?? '',
    );
    const result = this.schema.safeParse(value === undefined && objectLike ? {} : value);
    if (!result.success) {
      throw Errors.badRequest(
        'VALIDATION_ERROR',
        'Ma\'lumotlar noto\'g\'ri',
        result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message, code: i.code })),
      );
    }
    return result.data;
  }
}
