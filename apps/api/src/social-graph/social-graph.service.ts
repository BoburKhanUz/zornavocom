import { Injectable } from '@nestjs/common';
import type {
  ListQuery,
  PagedPublicUsers,
  PublicUserProfile,
  PublicUserSummary,
  ToggleResult,
} from '@zornavo/shared';
import { Errors } from '../common/errors/app-exception';
import { publicMediaUrl } from '../common/http/media-url';
import { AppConfig } from '../config/app-config.service';
import { decodeCursor, pageOf } from '../library/cursor';
import { PrismaService } from '../prisma/prisma.service';

/** Ommaviy ko'rinadigan foydalanuvchi: faol va o'chirilmagan (bloklangan / o'chirilayotgan — 404, mavjudligi oshkor qilinmaydi). */
const VISIBLE_USER = { status: 'active', deletedAt: null } as const;
const USER_SELECT = {
  id: true,
  displayName: true,
  username: true,
  createdAt: true,
  avatar: { select: { storageKey: true } },
} as const;

/**
 * Ommaviy profil va foydalanuvchiga obuna (`user_follows`). Faqat ommaviy maydonlar qaytariladi:
 * ism, avatar, hisoblagichlar, ommaviy pleylistlar soni. Telefon, email, rollar, aniq ro'yxatdan o'tish sanasi — yo'q.
 */
@Injectable()
export class SocialGraphService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
  ) {}

  private avatar(key: string | null | undefined): string | null {
    return publicMediaUrl(this.config.get('CDN_PUBLIC_URL'), key);
  }

  private summary(u: {
    id: string;
    displayName: string;
    username: string | null;
    avatar: { storageKey: string } | null;
  }): PublicUserSummary {
    return {
      id: u.id,
      displayName: u.displayName,
      avatarUrl: this.avatar(u.avatar?.storageKey),
      username: u.username,
    };
  }

  private async visibleUser(id: string) {
    const u = await this.prisma.user.findFirst({
      where: { id, ...VISIBLE_USER },
      select: USER_SELECT,
    });
    if (!u) throw Errors.notFound('Foydalanuvchi topilmadi', 'USER_NOT_FOUND');
    return u;
  }

  private followerCount(userId: string) {
    return this.prisma.userFollow.count({ where: { followeeId: userId, follower: VISIBLE_USER } });
  }

  async profile(id: string, viewerId: string | undefined): Promise<PublicUserProfile> {
    const u = await this.visibleUser(id);
    const [followerCount, followingCount, publicPlaylistCount, follow] = await Promise.all([
      this.followerCount(id),
      this.prisma.userFollow.count({ where: { followerId: id, followee: VISIBLE_USER } }),
      this.prisma.playlist.count({
        where: { ownerUserId: id, kind: 'user', visibility: 'public', deletedAt: null },
      }),
      viewerId && viewerId !== id
        ? this.prisma.userFollow.findUnique({
            where: { followerId_followeeId: { followerId: viewerId, followeeId: id } },
            select: { createdAt: true },
          })
        : Promise.resolve(null),
    ]);
    return {
      ...this.summary(u),
      followerCount,
      followingCount,
      publicPlaylistCount,
      isFollowing: Boolean(follow),
      isSelf: viewerId === id,
      memberSince: u.createdAt.toISOString().slice(0, 7),
    };
  }

  /** Idempotent: takroriy PUT/DELETE holatni o'zgartirmaydi. `count` — obunachilar soni. */
  async follow(followerId: string, followeeId: string, on: boolean): Promise<ToggleResult> {
    if (followerId === followeeId)
      throw Errors.badRequest('CANNOT_FOLLOW_SELF', "O'zingizga obuna bo'lib bo'lmaydi");
    if (on) {
      await this.visibleUser(followeeId);
      await this.prisma.userFollow.createMany({
        data: [{ followerId, followeeId }],
        skipDuplicates: true,
      });
    } else {
      await this.prisma.userFollow.deleteMany({ where: { followerId, followeeId } });
    }
    return { active: on, count: await this.followerCount(followeeId) };
  }

  /** Joriy foydalanuvchi obuna bo'lgan foydalanuvchilar (yangilari birinchi). */
  async following(userId: string, q: ListQuery): Promise<PagedPublicUsers> {
    const c = decodeCursor(q.cursor);
    const rows = await this.prisma.userFollow.findMany({
      where: {
        followerId: userId,
        followee: VISIBLE_USER,
        ...(c
          ? { OR: [{ createdAt: { lt: c.t } }, { createdAt: c.t, followeeId: { lt: c.id } }] }
          : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { followeeId: 'desc' }],
      take: q.limit + 1,
      select: { createdAt: true, followeeId: true, followee: { select: USER_SELECT } },
    });
    const page = pageOf(rows, q.limit, (r) => ({ t: r.createdAt, id: r.followeeId }));
    return { items: page.rows.map((r) => this.summary(r.followee)), nextCursor: page.nextCursor };
  }
}
