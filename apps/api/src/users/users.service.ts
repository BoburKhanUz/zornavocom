import { Injectable } from '@nestjs/common';
import { Prisma, type BanScope, type User } from '@prisma/client';
import { LOCALES, type Locale, type Role, type UpdateMe, type UserMe } from '@zornavo/shared';
import { AppConfig } from '../config/app-config.service';
import { Errors } from '../common/errors/app-exception';
import { publicMediaUrl } from '../common/http/media-url';
import { PrismaService } from '../prisma/prisma.service';
import { RevocationService } from '../auth/revocation.service';

const ME_INCLUDE = { roles: true, avatar: { select: { storageKey: true } } } satisfies Prisma.UserInclude;
type UserWithRoles = Prisma.UserGetPayload<{ include: typeof ME_INCLUDE }>;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
    private readonly revocation: RevocationService,
  ) {}

  async findActiveById(id: string): Promise<UserWithRoles> {
    const user = await this.prisma.user.findFirst({ where: { id, deletedAt: null }, include: ME_INCLUDE });
    if (!user) throw Errors.unauthorized('Foydalanuvchi topilmadi', 'USER_NOT_FOUND');
    return user;
  }

  async getMe(id: string): Promise<UserMe> {
    return this.toMe(await this.findActiveById(id));
  }

  async updateMe(id: string, patch: UpdateMe): Promise<UserMe> {
    const user = await this.prisma.user.update({ where: { id }, data: patch, include: ME_INCLUDE });
    return this.toMe(user);
  }

  /**
   * Akkauntni anonimlashtirish (o'chirish so'rovi bajarilganda). Kirish identifikatorlari (telefon/email/username)
   * NULL qilinadi — partial unique indekslar ularni bo'shatadi va boshqa odam ro'yxatdan o'ta oladi;
   * auth_identities, 2FA, push tokenlar o'chiriladi, sessiyalar bekor qilinadi, tokenVersion oshiriladi.
   * Moliyaviy/huquqiy yozuvlar (to'lovlar, imzolar, ledger) FK SetNull/Restrict bilan saqlanadi;
   * play_events'dagi user_id anonim statistikaga qoladi (FK yo'q).
   * Access tokenlar ham darhol bekor: avval Redis belgilari (yozilmasa 503, hech narsa o'zgarmaydi), keyin DB,
   * so'ng yangi tokenVersion Redis'ga yoziladi.
   */
  async anonymize(userId: string): Promise<void> {
    const now = new Date();
    const active = await this.prisma.session.findMany({ where: { userId, revokedAt: null }, select: { id: true } });
    await this.revocation.markSessionsRevoked(active.map((s) => s.id));
    await this.prisma.$transaction([
      this.prisma.authIdentity.deleteMany({ where: { userId } }),
      this.prisma.mfaRecoveryCode.deleteMany({ where: { userId } }),
      this.prisma.mfaFactor.deleteMany({ where: { userId } }),
      this.prisma.pushToken.deleteMany({ where: { userId } }),
      this.prisma.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now, revokeReason: 'user_revoked' } }),
      this.prisma.user.update({
        where: { id: userId },
        data: {
          displayName: 'O\'chirilgan foydalanuvchi',
          username: null,
          phone: null,
          phoneVerifiedAt: null,
          email: null,
          emailVerifiedAt: null,
          avatarAssetId: null,
          bio: null,
          birthDate: null,
          gender: null,
          city: null,
          preferences: Prisma.DbNull,
          metadata: Prisma.DbNull,
          mfaEnabled: false,
          status: 'deleted',
          deletedAt: now,
          tokenVersion: { increment: 1 },
        },
      }),
    ]);
    await this.revocation.publishTokenVersion(userId);
  }

  /** Akkauntni bloklash: status `blocked` + barcha sessiyalar va access tokenlar darhol bekor. */
  async block(userId: string): Promise<void> {
    const user = await this.prisma.user.findFirst({ where: { id: userId, deletedAt: null }, select: { id: true } });
    if (!user) throw Errors.notFound('Foydalanuvchi topilmadi');
    await this.prisma.user.update({ where: { id: userId }, data: { status: 'blocked' } });
    await this.revocation.revokeUser(userId, 'account_blocked');
  }

  /** Ban. `full` — kirish taqiqlanadi: sessiyalar va access tokenlar darhol bekor qilinadi. */
  async ban(userId: string, opts: { scope: BanScope; reason: string; until?: Date | null; createdById: string }): Promise<{ id: string }> {
    const user = await this.prisma.user.findFirst({ where: { id: userId, deletedAt: null }, select: { id: true } });
    if (!user) throw Errors.notFound('Foydalanuvchi topilmadi');
    const ban = await this.prisma.userBan.create({
      data: { userId, scope: opts.scope, reason: opts.reason, until: opts.until ?? null, createdById: opts.createdById },
      select: { id: true },
    });
    if (opts.scope === 'full') await this.revocation.revokeUser(userId, 'account_blocked');
    return ban;
  }

  async rolesOf(userId: string): Promise<Role[]> {
    const rows = await this.prisma.userRole.findMany({ where: { userId }, select: { role: true } });
    return rows.map((r) => r.role);
  }

  /** Bloklangan/o'chirilgan foydalanuvchi kira olmaydi. */
  async assertCanLogin(user: Pick<User, 'id' | 'status' | 'deletedAt'>): Promise<void> {
    if (user.deletedAt || user.status === 'deleted') throw Errors.forbidden('Akkaunt o\'chirilgan', 'ACCOUNT_DELETED');
    if (user.status === 'blocked') throw Errors.forbidden('Akkaunt bloklangan', 'ACCOUNT_BLOCKED');
    const ban = await this.prisma.userBan.findFirst({
      where: { userId: user.id, scope: 'full', liftedAt: null, OR: [{ until: null }, { until: { gt: new Date() } }] },
      select: { id: true },
    });
    if (ban) throw Errors.forbidden('Akkaunt bloklangan', 'ACCOUNT_BLOCKED');
  }

  toMe(user: UserWithRoles): UserMe {
    const locale = (LOCALES as readonly string[]).includes(user.locale) ? (user.locale as Locale) : 'uz-Latn';
    return {
      id: user.id,
      displayName: user.displayName,
      avatarUrl: publicMediaUrl(this.config.get('CDN_PUBLIC_URL'), user.avatar?.storageKey),
      phone: user.phone,
      email: user.email,
      locale,
      roles: user.roles.map((r) => r.role),
      hideExplicit: user.hideExplicit,
      createdAt: user.createdAt.toISOString(),
    };
  }
}
