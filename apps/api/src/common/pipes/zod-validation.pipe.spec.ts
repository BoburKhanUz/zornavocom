import {
  apiErrorSchema,
  otpCodeSchema,
  partialPatch,
  usernameSchema,
  uzPhoneSchema,
} from '@zornavo/shared';
import { z } from 'zod';
import { AppException } from '../errors/app-exception';
import { toOpenApi } from '../decorators/zod-api.decorators';
import { ZodValidationPipe } from './zod-validation.pipe';

/** Pipe xatosini API javob tanasi ko'rinishida qaytaradi. */
function errorBody(pipe: ZodValidationPipe<z.ZodType>, value: unknown) {
  try {
    pipe.transform(value);
  } catch (e) {
    expect(e).toBeInstanceOf(AppException);
    const res = (e as AppException).getResponse();
    return { statusCode: (e as AppException).getStatus(), ...(res as object) } as {
      statusCode: number;
      code: string;
      message: string;
      details?: unknown;
    };
  }
  throw new Error('xato kutilgan edi');
}

// Klientlar (web/mobil/studio/admin) `VALIDATION_ERROR.details[]` dan `message` (shared validatsiya kodi) va `path` ni
// o'qiydi; `code` — Zod 3 davridagi nomlar bilan. Zod versiyasi o'zgarsa ham bu kontrakt o'zgarmasligi kerak.
describe('ZodValidationPipe — VALIDATION_ERROR kontrakti', () => {
  it('xato shakli apiErrorSchema ga mos, details: [{ path, message, code }]', () => {
    const body = errorBody(
      new ZodValidationPipe(z.object({ phone: uzPhoneSchema, code: otpCodeSchema })),
      { phone: '+998901234567', code: '12' },
    );
    expect(apiErrorSchema.safeParse(body).success).toBe(true);
    expect(body).toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });
    expect(body.details).toEqual([
      { path: 'code', message: 'OTP_CODE_INVALID', code: 'invalid_string' },
    ]);
  });

  it("transform + pipe ichidagi xato (telefon) ham o'z yo'li va kodi bilan", () => {
    const body = errorBody(new ZodValidationPipe(z.object({ phone: uzPhoneSchema })), {
      phone: '+7 999',
    });
    expect(body.details).toEqual([
      { path: 'phone', message: 'PHONE_INVALID', code: 'invalid_string' },
    ]);
  });

  it("ichki yo'l nuqta bilan birlashtiriladi, shared kodlari message da", () => {
    const schema = z.object({ profile: z.object({ username: usernameSchema }) });
    const body = errorBody(new ZodValidationPipe(schema), { profile: { username: 'a' } });
    expect(body.details).toEqual([
      { path: 'profile.username', message: 'USERNAME_TOO_SHORT', code: 'custom' },
    ]);
  });

  it('issue kodlari Zod 3 nomlarida (invalid_string / invalid_enum_value / invalid_literal / invalid_union_discriminator)', () => {
    const schema = z.object({
      email: z.string().email().optional(),
      id: z.string().uuid().optional(),
      kind: z.enum(['a', 'b']).optional(),
      fixed: z.literal('x').optional(),
      n: z.number().int().max(5).optional(),
    });
    const body = errorBody(new ZodValidationPipe(schema), {
      email: 'nope',
      id: 'nope',
      kind: 'c',
      fixed: 'y',
      n: 9,
    });
    expect(
      (body.details as Array<{ path: string; code: string }>).map(({ path, code }) => ({
        path,
        code,
      })),
    ).toEqual([
      { path: 'email', code: 'invalid_string' },
      { path: 'id', code: 'invalid_string' },
      { path: 'kind', code: 'invalid_enum_value' },
      { path: 'fixed', code: 'invalid_literal' },
      { path: 'n', code: 'too_big' },
    ]);
    const du = z.discriminatedUnion('t', [
      z.object({ t: z.literal('a') }),
      z.object({ t: z.literal('b') }),
    ]);
    expect(errorBody(new ZodValidationPipe(du), { t: 'c' }).details).toEqual([
      expect.objectContaining({ path: 't', code: 'invalid_union_discriminator' }),
    ]);
    const missing = errorBody(new ZodValidationPipe(z.object({ a: z.string() })), {});
    expect(missing.details).toEqual([expect.objectContaining({ path: 'a', code: 'invalid_type' })]);
  });

  it("tana yo'q (undefined) — obyekt, transform va discriminated union sxemalari {} sifatida tekshiriladi", () => {
    expect(
      new ZodValidationPipe(z.object({ a: z.string().optional() })).transform(undefined),
    ).toEqual({});
    expect(
      new ZodValidationPipe(z.object({ limit: z.coerce.number().default(20) })).transform(
        undefined,
      ),
    ).toEqual({ limit: 20 });
    expect(
      new ZodValidationPipe(
        z.object({ a: z.string().optional() }).transform((v) => ({ ...v, ok: true })),
      ).transform(undefined),
    ).toEqual({ ok: true });
    const du = z.discriminatedUnion('t', [z.object({ t: z.literal('a') })]);
    expect(errorBody(new ZodValidationPipe(du), undefined).details).toEqual([
      expect.objectContaining({ path: 't' }),
    ]);
    // Obyekt bo'lmagan sxema undefined ni o'zi tekshiradi.
    expect(new ZodValidationPipe(z.string().optional()).transform(undefined)).toBeUndefined();
  });

  it("noma'lum maydonlar tashlanadi", () => {
    expect(new ZodValidationPipe(z.object({ a: z.string() })).transform({ a: 'x', b: 1 })).toEqual({
      a: 'x',
    });
  });
});

describe("partialPatch — PATCH sxemalari yuborilmagan maydonni default bilan to'ldirmaydi", () => {
  const upsert = z.object({
    name: z.string(),
    active: z.boolean().default(true),
    tags: z.array(z.string()).default([]),
  });
  it("yuborilmagan maydonlar undefined bo'lib qoladi", () => {
    expect(partialPatch(upsert).parse({})).toEqual({});
    expect(partialPatch(upsert).parse({ active: false })).toEqual({ active: false });
    expect(partialPatch(upsert).safeParse({ active: 'yes' }).success).toBe(false);
  });
});

describe('toOpenApi (z.toJSONSchema, OpenAPI 3.0)', () => {
  const schema = z.object({
    q: z.string().min(1),
    limit: z.coerce.number().int().default(20),
    cursor: z.string().nullable().optional(),
  });
  it("so'rov sxemasi: inline, nullable, $schema yo'q", () => {
    const json = toOpenApi(schema, 'input') as Record<string, unknown>;
    expect(json.$schema).toBeUndefined();
    expect(json).toMatchObject({
      type: 'object',
      required: ['q'],
      properties: {
        q: { type: 'string', minLength: 1 },
        cursor: { type: 'string', nullable: true },
      },
    });
  });
  it("transformli sxema xatosiz o'giriladi", () => {
    expect(() => toOpenApi(z.object({ a: z.string().transform(Number) }), 'output')).not.toThrow();
  });
});
