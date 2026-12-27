import { applyDecorators, Body, Query } from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiQuery } from '@nestjs/swagger';
import type { SchemaObject } from '@nestjs/swagger/dist/interfaces/open-api-spec.interface';
import { z } from 'zod';
import { ZodValidationPipe } from '../pipes/zod-validation.pipe';

/**
 * Zod sxemasi → OpenAPI 3.0 sxemasi (Zod 4 ning o'z `z.toJSONSchema`i). Hamma narsa joyida (inline) yoziladi;
 * JSON Schema'da ifodalanmaydigan qismlar (transform natijasi, Date) — `{}`.
 * `io`: so'rov (body/query) uchun kirish turi, javob uchun chiqish turi.
 */
export const toOpenApi = (schema: z.ZodType, io: 'input' | 'output'): SchemaObject => {
  const { $schema: _ignored, ...json } = z.toJSONSchema(schema, {
    target: 'openapi-3.0',
    unrepresentable: 'any',
    reused: 'inline',
    io,
  }) as Record<string, unknown>;
  return json as SchemaObject;
};

/** So'rov tanasini Zod bilan tekshiradi. */
export const ZodBody = (schema: z.ZodType) => Body(new ZodValidationPipe(schema));
/** Query parametrlarini Zod bilan tekshiradi. */
export const ZodQuery = (schema: z.ZodType) => Query(new ZodValidationPipe(schema));

/** OpenAPI: tana sxemasi. */
export const ApiZodBody = (schema: z.ZodType) => ApiBody({ schema: toOpenApi(schema, 'input') });

/** OpenAPI: javob sxemasi. */
export const ApiZodResponse = (schema: z.ZodType, description = 'OK') =>
  applyDecorators(ApiOkResponse({ description, schema: toOpenApi(schema, 'output') }));

/** OpenAPI: query sxemasi (har bir maydon alohida). */
export const ApiZodQuery = (schema: z.ZodType) => {
  const json = toOpenApi(schema, 'input') as {
    properties?: Record<string, SchemaObject>;
    required?: string[];
  };
  return applyDecorators(
    ...Object.entries(json.properties ?? {}).map(([name, s]) =>
      ApiQuery({ name, required: json.required?.includes(name) ?? false, schema: s }),
    ),
  );
};
export { apiErrorSchema } from '@zornavo/shared';
