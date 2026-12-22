export { apiErrorSchema } from '@zornavo/shared';
/** Zod sxemasining minimal interfeysi (versiyalar orasida mos kelishi uchun). */
export interface ZodTypeAnyLike<T> {
  parse(data: unknown): T;
}
