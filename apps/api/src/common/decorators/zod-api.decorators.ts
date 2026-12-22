import { applyDecorators, Body, Query } from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiQuery } from '@nestjs/swagger';
import type { ZodTypeAny } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { ZodValidationPipe } from '../pipes/zod-validation.pipe';

/* eslint-disable @typescript-eslint/no-explicit-any */
const toOpenApi = (schema: ZodTypeAny): any => (zodToJsonSchema as any)(schema, { target: 'openApi3', $refStrategy: 'none' });
/* eslint-enable @typescript-eslint/no-explicit-any */

/** So'rov tanasini Zod bilan tekshiradi. */
export const ZodBody = (schema: ZodTypeAny) => Body(new ZodValidationPipe(schema));
/** Query parametrlarini Zod bilan tekshiradi. */
export const ZodQuery = (schema: ZodTypeAny) => Query(new ZodValidationPipe(schema));

/** OpenAPI: tana sxemasi. */
export const ApiZodBody = (schema: ZodTypeAny) => ApiBody({ schema: toOpenApi(schema) });

/** OpenAPI: javob sxemasi. */
export const ApiZodResponse = (schema: ZodTypeAny, description = 'OK') =>
  applyDecorators(ApiOkResponse({ description, schema: toOpenApi(schema) }));

/** OpenAPI: query sxemasi (har bir maydon alohida). */
export const ApiZodQuery = (schema: ZodTypeAny) => {
  const json = toOpenApi(schema) as { properties?: Record<string, unknown>; required?: string[] };
  return applyDecorators(
    ...Object.entries(json.properties ?? {}).map(([name, s]) =>
      ApiQuery({ name, required: json.required?.includes(name) ?? false, schema: s as object }),
    ),
  );
};
