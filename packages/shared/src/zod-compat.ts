import { z } from 'zod';

/**
 * PATCH sxemasi — Zod 3 dagi `.partial()` semantikasi bilan.
 *
 * Zod 4 da `optional(default(x))` yuborilmagan (`undefined`) maydonga default qiymatni qo'yadi; upsert sxemasidan
 * `.partial()` bilan olingan PATCH sxemasi shu sababli yuborilmagan maydonni jimgina default bilan qayta yozardi
 * (masalan `active: true`). Bu yordamchi maydon darajasidagi `.default()` larni olib tashlab, keyin `.partial()`
 * qiladi: yuborilmagan maydon `undefined` bo'lib qoladi, yuborilgan qiymat esa avvalgidek tekshiriladi.
 */
export function partialPatch<Shape extends z.ZodRawShape, Config extends z.core.$ZodObjectConfig>(
  schema: z.ZodObject<Shape, Config>,
) {
  const withoutDefaults: Record<string, z.ZodType> = {};
  for (const [key, field] of Object.entries(schema.shape)) {
    if (field instanceof z.ZodDefault) withoutDefaults[key] = field.removeDefault() as z.ZodType;
  }
  // Tur o'zgarmaydi: default faqat `undefined` kirishda ishlaydi, `.partial()` esa baribir `| undefined` qo'shadi.
  return (schema.extend(withoutDefaults) as unknown as typeof schema).partial();
}
