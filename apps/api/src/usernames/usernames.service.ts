import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  containsBlockedWord,
  isReservedUsername,
  normalizeUsername,
  usernameIssue,
  USERNAME_ERROR_CODES,
  type UsernameAvailability,
  type UsernameProfile,
  type UsernameStatus,
} from '@zornavo/shared';
import { AuditService } from '../audit/audit.service';
import { RateLimiterService } from '../auth/rate-limiter.service';
import { AppException, Errors } from '../common/errors/app-exception';
import type { RequestMeta } from '../common/http/request-meta';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { SocialGraphService } from '../social-graph/social-graph.service';

const DAY_MS = 86_400_000;

type Tx = Prisma.TransactionClient;

/**
 * Ommaviy username (`@nom`): o'rnatish/o'zgartirish, bandlikni tekshirish va `/u/<nom>` profil manzili.
 *
 * - Unikallik registrsiz: saqlash shakli kichik harf; DB `lower(username)` unikal indeksi poyga holatlarida ham himoya.
 * - Eski nom `username_release_days` davomida eski egasiga band (boshqalar ololmaydi) va yangi profilga yo'naltiriladi.
 * - O'zgartirishlar orasida `username_change_cooldown_days` (birinchi o'rnatish cheklanmaydi).
 */
@Injectable()
export class UsernamesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly limiter: RateLimiterService,
    private readonly audit: AuditService,
    private readonly graph: SocialGraphService,
  ) {}

  async status(userId: string): Promise<UsernameStatus> {
    const u = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: { username: true, usernameSetAt: true },
    });
    if (!u) throw Errors.unauthorized('Foydalanuvchi topilmadi', 'USER_NOT_FOUND');
    const [cooldownDays, releaseDays] = await Promise.all([
      this.settings.get('username_change_cooldown_days'),
      this.settings.get('username_release_days'),
    ]);
    return {
      username: u.username,
      changedAt: u.usernameSetAt?.toISOString() ?? null,
      nextChangeAt:
        this.nextChangeAt(u.username, u.usernameSetAt, cooldownDays)?.toISOString() ?? null,
      cooldownDays,
      releaseDays,
    };
  }

  /** Bandlikni tekshirish (foydalanuvchi bo'yicha daqiqalik chegara — nomlarni ommaviy terib chiqishga qarshi). */
  async availability(userId: string, raw: string): Promise<UsernameAvailability> {
    const limit = await this.settings.get('username_availability_per_minute');
    const hit = await this.limiter.hit(`username-check:${userId}`, limit, 60);
    if (!hit.allowed)
      throw Errors.tooManyRequests(
        hit.retryAfterSec,
        USERNAME_ERROR_CODES.rateLimited,
        "Juda ko'p tekshiruv. Birozdan keyin urinib ko'ring",
      );
    const username = normalizeUsername(raw);
    const issue = usernameIssue(username);
    if (issue) return { username, available: false, reason: 'invalid', validationCode: issue };
    if (await this.isReserved(username))
      return { username, available: false, reason: 'reserved', validationCode: null };
    const me = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { username: true },
    });
    if (me?.username === username)
      return { username, available: false, reason: 'current', validationCode: null };
    const taken = await this.takenBy(this.prisma, username, userId);
    return { username, available: !taken, reason: taken ? 'taken' : null, validationCode: null };
  }

  /** O'rnatish / o'zgartirish. `username` — sxemadan o'tgan (normallashtirilgan, struktura to'g'ri). */
  async set(userId: string, username: string, meta: RequestMeta): Promise<UsernameStatus> {
    if (await this.isReserved(username))
      throw Errors.badRequest(USERNAME_ERROR_CODES.reserved, "Bu nomni ishlatib bo'lmaydi");
    const [cooldownDays, releaseDays] = await Promise.all([
      this.settings.get('username_change_cooldown_days'),
      this.settings.get('username_release_days'),
    ]);
    let previous: string | null = null;
    try {
      await this.prisma.$transaction(
        async (tx) => {
          // Foydalanuvchi qatorini qulflaymiz: bir vaqtdagi ikki o'zgartirish cooldown'ni chetlab o'tolmaydi.
          const rows = await tx.$queryRaw<
            { username: string | null; username_set_at: Date | null }[]
          >`
            SELECT username, username_set_at FROM users WHERE id = ${userId}::uuid AND deleted_at IS NULL FOR UPDATE`;
          const u = rows[0];
          if (!u) throw Errors.unauthorized('Foydalanuvchi topilmadi', 'USER_NOT_FOUND');
          previous = u.username;
          if (u.username === username) return; // o'zgarish yo'q — idempotent
          const next = this.nextChangeAt(u.username, u.username_set_at, cooldownDays);
          if (next) {
            throw new AppException(
              HttpStatus.CONFLICT,
              USERNAME_ERROR_CODES.cooldown,
              "Usernameni hozircha o'zgartirib bo'lmaydi",
              { nextChangeAt: next.toISOString() },
            );
          }
          if (await this.takenBy(tx, username, userId))
            throw Errors.conflict(USERNAME_ERROR_CODES.taken, 'Bu nom band');
          const now = new Date();
          // O'zining eski nomiga qaytish — tarixdagi band yozuvi kerak emas.
          await tx.$executeRaw`DELETE FROM username_history WHERE user_id = ${userId}::uuid AND lower(username) = ${username}`;
          if (u.username && releaseDays > 0) {
            await tx.usernameHistory.create({
              data: {
                userId,
                username: u.username,
                releasedAt: new Date(now.getTime() + releaseDays * DAY_MS),
              },
            });
          }
          await tx.user.update({ where: { id: userId }, data: { username, usernameSetAt: now } });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );
    } catch (err) {
      // `users_username_live_uniq` — parallel so'rov xuddi shu nomni olgan.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
        throw Errors.conflict(USERNAME_ERROR_CODES.taken, 'Bu nom band');
      throw err;
    }
    if (previous !== username) {
      await this.audit.log({
        actorUserId: userId,
        action: 'user.username.change',
        entityType: 'user',
        entityId: userId,
        before: { username: previous },
        after: { username },
        ip: meta.ip,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
    }
    return this.status(userId);
  }

  /** `/u/<nom>`: joriy nom yoki yo'naltirish oynasidagi eski nom bo'yicha ommaviy profil. */
  async profile(raw: string, viewerId: string | undefined): Promise<UsernameProfile> {
    const username = normalizeUsername(raw);
    if (usernameIssue(username)) throw Errors.notFound('Foydalanuvchi topilmadi', 'USER_NOT_FOUND');
    const current = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM users WHERE lower(username) = ${username} AND deleted_at IS NULL AND status = 'active' LIMIT 1`;
    if (current[0])
      return { ...(await this.graph.profile(current[0].id, viewerId)), redirected: false };
    const old = await this.prisma.$queryRaw<{ user_id: string }[]>`
      SELECT h.user_id FROM username_history h JOIN users u ON u.id = h.user_id
      WHERE lower(h.username) = ${username} AND h.released_at > now() AND u.deleted_at IS NULL AND u.status = 'active' AND u.username IS NOT NULL
      ORDER BY h.released_at DESC LIMIT 1`;
    if (!old[0]) throw Errors.notFound('Foydalanuvchi topilmadi', 'USER_NOT_FOUND');
    return { ...(await this.graph.profile(old[0].user_id, viewerId)), redirected: true };
  }

  private nextChangeAt(
    current: string | null,
    setAt: Date | null,
    cooldownDays: number,
  ): Date | null {
    if (!current || !setAt || cooldownDays <= 0) return null;
    const next = new Date(setAt.getTime() + cooldownDays * DAY_MS);
    return next > new Date() ? next : null;
  }

  private async isReserved(username: string): Promise<boolean> {
    const [extra, blocked] = await Promise.all([
      this.settings.get('username_reserved_extra'),
      this.settings.get('username_blocked_words'),
    ]);
    return isReservedUsername(username, extra) || containsBlockedWord(username, blocked);
  }

  /** Nom boshqa (o'chirilmagan) foydalanuvchida yoki boshqa birovning eski nomi sifatida hali band. */
  private async takenBy(
    db: Tx | PrismaService,
    username: string,
    selfId: string,
  ): Promise<boolean> {
    const rows = await db.$queryRaw<{ n: bigint }[]>`
      SELECT (
        (SELECT count(*) FROM users WHERE lower(username) = ${username} AND deleted_at IS NULL AND id <> ${selfId}::uuid)
        + (SELECT count(*) FROM username_history h JOIN users u ON u.id = h.user_id
           WHERE lower(h.username) = ${username} AND h.released_at > now() AND h.user_id <> ${selfId}::uuid AND u.deleted_at IS NULL)
      ) AS n`;
    return Number(rows[0]?.n ?? 0) > 0;
  }
}
