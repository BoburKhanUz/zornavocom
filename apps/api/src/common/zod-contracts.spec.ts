import { isDeepStrictEqual } from 'node:util';
import * as shared from '@zornavo/shared';
import { z } from 'zod';
import { SETTINGS } from '../settings/settings.registry';

/**
 * Zod 4 semantikasi bo'yicha qo'riqchi (Zod 3 → 4 migratsiyasi):
 * 1) `optional(default(x))` — Zod 4 da yuborilmagan maydonga default qo'yiladi (Zod 3 da `undefined` qolardi).
 *    PATCH sxemalari uchun bu jim ma'lumot yozish demak — `partialPatch()` ishlating.
 * 2) `.default(v)` — Zod 4 da `v` sxemadan o'tmaydi; ichki sxema `v` ni o'zgartirsa (ichki defaultlar, transform),
 *    Zod 3 dagi natija uchun `.prefault(v)` kerak.
 */
function audit(roots: Record<string, unknown>): string[] {
  const problems = new Set<string>();
  const seen = new Set<unknown>();
  const walk = (s: unknown, where: string, underOptional: boolean): void => {
    if (!(s instanceof z.ZodType)) return;
    const def = s._zod.def as unknown as Record<string, unknown> & { type: string };
    if (def.type === 'default' || def.type === 'prefault') {
      if (underOptional) problems.add(`optional(default) ${where}`);
      if (def.type === 'default') {
        const inner = def.innerType as z.ZodType;
        const value = (s as unknown as z.ZodDefault<z.ZodType>).def.defaultValue;
        const r = inner.safeParse(value);
        if (!r.success || !isDeepStrictEqual(r.data, value))
          problems.add(`default != parse(default) ${where}`);
      }
    }
    if (seen.has(s) && !underOptional) return;
    seen.add(s);
    switch (def.type) {
      case 'object':
        for (const [k, v] of Object.entries(def.shape as Record<string, unknown>))
          walk(v, `${where}.${k}`, false);
        break;
      case 'optional':
      case 'nullable':
      case 'default':
      case 'prefault':
      case 'catch':
      case 'readonly':
      case 'nonoptional':
        walk(
          def.innerType,
          where,
          def.type === 'optional' || (def.type === 'nullable' && underOptional),
        );
        break;
      case 'array':
        walk(def.element, `${where}[]`, false);
        break;
      case 'record':
        walk(def.valueType, `${where}{}`, false);
        break;
      case 'union':
        (def.options as unknown[]).forEach((o, i) => walk(o, `${where}|${i}`, false));
        break;
      case 'intersection':
        walk(def.left, where, false);
        walk(def.right, where, false);
        break;
      case 'tuple':
        (def.items as unknown[]).forEach((o, i) => walk(o, `${where}[${i}]`, false));
        break;
      case 'pipe':
        walk(def.in, where, underOptional);
        walk(def.out, where, false);
        break;
    }
  };
  for (const [name, v] of Object.entries(roots)) walk(v, name, false);
  return [...problems];
}

describe('Zod 4 semantikasi: shared kontraktlar va sozlamalar', () => {
  it("@zornavo/shared: optional(default) yo'q va har bir default o'z sxemasidan o'zgarmay o'tadi", () => {
    const schemas = Object.fromEntries(
      Object.entries(shared).filter(([, v]) => v instanceof z.ZodType),
    );
    expect(Object.keys(schemas).length).toBeGreaterThan(300);
    expect(audit(schemas)).toEqual([]);
  });

  it('settings registry sxemalari ham shu qoidaga mos', () => {
    expect(
      audit(Object.fromEntries(Object.entries(SETTINGS).map(([k, v]) => [k, v.schema]))),
    ).toEqual([]);
  });

  it("auditor o'zi ishlaydi (optional(default) va prefault talab qiladigan default aniqlanadi)", () => {
    const inner = z.object({ a: z.number().default(1) });
    expect(
      audit({
        x: z.object({ f: z.boolean().default(true) }).partial(),
        y: z.object({ s: inner.default({} as never) }),
      }),
    ).toEqual(['optional(default) x.f', 'default != parse(default) y.s']);
    expect(
      audit({
        ok: shared.partialPatch(z.object({ f: z.boolean().default(true) })),
        p: z.object({ s: inner.prefault({}) }),
      }),
    ).toEqual([]);
  });
});
