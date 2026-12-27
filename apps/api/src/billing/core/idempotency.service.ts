import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { BILLING_ERROR_CODES } from '@zornavo/shared';
import { createHash } from 'node:crypto';
import { AppException, Errors } from '../../common/errors/app-exception';
import { PrismaService } from '../../prisma/prisma.service';
import { toJson } from './payment-meta';

const LOCK_MS = 60_000;
const TTL_MS = 24 * 3_600_000;
export const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9_.:-]{8,128}$/;

/**
 * `idempotency_keys` asosidagi idempotentlik: bir xil kalit + bir xil so'rov → saqlangan javob qaytadi,
 * boshqa so'rov bilan qayta ishlatilsa 422. Bajarilayotgan bo'lsa 409. Xato bo'lsa kalit o'chiriladi (qayta urinish mumkin).
 */
@Injectable()
export class IdempotencyService {
  constructor(private readonly prisma: PrismaService) {}

  async run<T>(
    scope: string,
    key: string | undefined,
    request: unknown,
    fn: () => Promise<T>,
  ): Promise<T> {
    if (!key) return fn();
    if (!IDEMPOTENCY_KEY_RE.test(key))
      throw Errors.badRequest('INVALID_IDEMPOTENCY_KEY', "Idempotency-Key noto'g'ri");
    const requestHash = createHash('sha256')
      .update(JSON.stringify(toJson(request) ?? null))
      .digest('hex');
    const now = Date.now();
    try {
      await this.prisma.idempotencyKey.create({
        data: {
          scope,
          key,
          requestHash,
          lockedUntil: new Date(now + LOCK_MS),
          expiresAt: new Date(now + TTL_MS),
        },
      });
    } catch (err) {
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
      const existing = await this.prisma.idempotencyKey.findUnique({
        where: { scope_key: { scope, key } },
      });
      if (!existing) return this.run(scope, key, request, fn);
      if (existing.expiresAt.getTime() < now) {
        await this.prisma.idempotencyKey
          .delete({ where: { id: existing.id } })
          .catch(() => undefined);
        return this.run(scope, key, request, fn);
      }
      if (existing.requestHash !== requestHash)
        throw new AppException(
          422,
          BILLING_ERROR_CODES.idempotencyConflict,
          "Bu Idempotency-Key boshqa so'rov uchun ishlatilgan",
        );
      if (existing.responseBody !== null) return existing.responseBody as T;
      throw Errors.conflict(
        'IDEMPOTENCY_IN_PROGRESS',
        "So'rov bajarilmoqda, birozdan keyin qayta urinib ko'ring",
      );
    }
    try {
      const result = await fn();
      await this.prisma.idempotencyKey.update({
        where: { scope_key: { scope, key } },
        data: {
          responseCode: 200,
          responseBody: toJson(result) as Prisma.InputJsonValue,
          lockedUntil: null,
        },
      });
      return result;
    } catch (err) {
      await this.prisma.idempotencyKey
        .delete({ where: { scope_key: { scope, key } } })
        .catch(() => undefined);
      throw err;
    }
  }
}
