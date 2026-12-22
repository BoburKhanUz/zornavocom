import { Injectable } from '@nestjs/common';
import type { Prisma, User } from '@prisma/client';
import { LOCALES, type Locale, type Role, type UpdateMe, type UserMe } from '@zornavo/shared';
import { AppConfig } from '../config/app-config.service';
import { Errors } from '../common/errors/app-exception';
import { publicMediaUrl } from '../common/http/media-url';
import { PrismaService } from '../prisma/prisma.service';

const ME_INCLUDE = { roles: true, avatar: { select: { storageKey: true } } } satisfies Prisma.UserInclude;
type UserWithRoles = Prisma.UserGetPayload<{ include: typeof ME_INCLUDE }>;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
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
