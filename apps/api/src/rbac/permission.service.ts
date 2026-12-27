import { Inject, Injectable } from '@nestjs/common';
import type { AdminPermission } from '@zornavo/shared';
import type Redis from 'ioredis';
import { isStaff, type AuthUser } from '../common/security/auth-user';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';

/** Foydalanuvchining admin vakolatlari: AdminRole.grantsAll yoki ruxsat kodlari to'plami. */
export interface PermissionSet {
  all: boolean;
  codes: ReadonlySet<string>;
}

const EMPTY: PermissionSet = { all: false, codes: new Set() };
const CACHE_TTL_SEC = 30;
const key = (userId: string) => `rbac:perms:${userId}`;

/**
 * Admin RBAC: `staff` roli faqat admin panelga kirish belgisi, vakolatlar AdminRole → Permission orqali.
 * Natija Redis'da qisqa muddat (30 s) keshlanadi; rol tayinlash/olishda `invalidate()` chaqiriladi.
 * Vakolatlar JWT'ga yozilmaydi — olib tashlangan ruxsat token muddatini kutmasdan kuchini yo'qotadi.
 */
@Injectable()
export class PermissionService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  async load(userId: string): Promise<PermissionSet> {
    const cached = await this.redis.get(key(userId)).catch(() => null);
    if (cached) {
      const parsed = JSON.parse(cached) as { all: boolean; codes: string[] };
      return { all: parsed.all, codes: new Set(parsed.codes) };
    }
    const assignments = await this.prisma.adminRoleAssignment.findMany({
      where: { userId },
      select: {
        adminRole: {
          select: {
            grantsAll: true,
            permissions: { select: { permission: { select: { code: true } } } },
          },
        },
      },
    });
    const all = assignments.some((a) => a.adminRole.grantsAll);
    const codes = new Set(
      assignments.flatMap((a) => a.adminRole.permissions.map((p) => p.permission.code)),
    );
    await this.redis
      .set(key(userId), JSON.stringify({ all, codes: [...codes] }), 'EX', CACHE_TTL_SEC)
      .catch(() => undefined);
    return { all, codes };
  }

  /** Xodim bo'lmagan foydalanuvchi uchun bo'sh to'plam (DB'ga so'rov yo'q). */
  async forUser(user: AuthUser): Promise<PermissionSet> {
    return isStaff(user.roles) ? this.load(user.id) : EMPTY;
  }

  /** Barcha kodlar bormi (yoki grantsAll). */
  async has(user: AuthUser, ...codes: AdminPermission[]): Promise<boolean> {
    if (!isStaff(user.roles)) return false;
    const set = await this.load(user.id);
    return set.all || codes.every((c) => set.codes.has(c));
  }

  /** Kamida bittasi bormi (yoki grantsAll). */
  async hasAny(user: AuthUser, ...codes: AdminPermission[]): Promise<boolean> {
    if (!isStaff(user.roles)) return false;
    const set = await this.load(user.id);
    return set.all || codes.some((c) => set.codes.has(c));
  }

  async invalidate(userId: string): Promise<void> {
    await this.redis.del(key(userId)).catch(() => undefined);
  }
}
