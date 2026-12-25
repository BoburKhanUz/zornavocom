import { Injectable, Logger } from '@nestjs/common';
import type { DevicePlatform, SessionRevokeReason } from '@prisma/client';
import { Errors } from '../common/errors/app-exception';
import { safeEqual } from '../common/security/crypto.util';
import type { RequestMeta } from '../common/http/request-meta';
import { PrismaService } from '../prisma/prisma.service';
import { RevocationService } from './revocation.service';
import { TokenService } from './token.service';

export interface DeviceHints {
  platform?: DevicePlatform | null;
  deviceName?: string | null;
}

/**
 * Sessiyalar va refresh token aylantirish (rotation).
 * Qayta ishlatishni aniqlash: eski (allaqachon almashtirilgan) refresh token kelsa — bu o'g'irlangan token belgisi,
 * butun sessiya (token oilasi) bekor qilinadi va access tokenlar ham Redis orqali darhol rad etiladi.
 */
@Injectable()
export class SessionService {
  private readonly logger = new Logger(SessionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokenService,
    private readonly revocation: RevocationService,
  ) {}

  async create(
    userId: string,
    meta: RequestMeta,
    transport: 'bearer' | 'cookie',
    hints: DeviceHints = {},
  ) {
    const { secret, hash } = this.tokens.newRefreshSecret();
    let deviceId: string | undefined;
    if (meta.deviceInstallId) {
      const platform = hints.platform ?? 'other';
      const device = await this.prisma.device.upsert({
        where: { userId_installId: { userId, installId: meta.deviceInstallId } },
        create: {
          userId,
          installId: meta.deviceInstallId,
          platform,
          name: hints.deviceName,
          lastIp: meta.ip,
        },
        update: { lastSeenAt: new Date(), lastIp: meta.ip },
      });
      if (device.blockedAt) throw Errors.forbidden('Bu qurilma bloklangan', 'DEVICE_BLOCKED');
      deviceId = device.id;
    } else if (await this.prisma.device.count({ where: { userId, blockedAt: { not: null } } })) {
      // X-Device-Id yuborilmasa qurilma "noma'lum": bloklangan qurilmasi bor akkaunt sarlavhani tashlab yuborib
      // blokni chetlab o'tolmaydi — qurilma identifikatori majburiy.
      throw Errors.forbidden('Qurilma identifikatori talab qilinadi', 'DEVICE_ID_REQUIRED');
    }
    const session = await this.prisma.session.create({
      data: {
        userId,
        deviceId,
        refreshTokenHash: hash,
        transport,
        ip: meta.ip,
        userAgent: meta.userAgent,
        platform: hints.platform ?? guessPlatform(meta.userAgent),
        deviceName: hints.deviceName ?? null,
        expiresAt: new Date(Date.now() + this.tokens.refreshTtl * 1000),
      },
    });
    return { session, refreshToken: this.tokens.formatRefresh(session.id, secret) };
  }

  /** Refresh tokenni almashtiradi. Qayta ishlatilgan bo'lsa sessiyani bekor qiladi. */
  async rotate(refreshToken: string, meta: RequestMeta) {
    const parsed = this.tokens.parseRefresh(refreshToken);
    if (!parsed) throw Errors.unauthorized("Refresh token noto'g'ri", 'INVALID_REFRESH_TOKEN');
    const session = await this.prisma.session.findUnique({ where: { id: parsed.sessionId } });
    if (!session || session.revokedAt)
      throw Errors.unauthorized('Sessiya tugagan', 'SESSION_REVOKED');
    if (session.expiresAt <= new Date()) {
      await this.revoke(session.id, 'expired');
      throw Errors.unauthorized('Sessiya muddati tugagan', 'SESSION_EXPIRED');
    }

    const presentedHash = this.tokens.hashRefresh(parsed.secret);
    if (!safeEqual(presentedHash, session.refreshTokenHash)) {
      await this.revoke(session.id, 'reuse_detected');
      this.logger.warn(
        { sessionId: session.id, userId: session.userId, ip: meta.ip },
        'Refresh token qayta ishlatildi — sessiya bekor qilindi',
      );
      throw Errors.unauthorized(
        'Xavfsizlik sababli sessiya tugatildi. Qayta kiring',
        'REFRESH_TOKEN_REUSED',
      );
    }

    const { secret, hash } = this.tokens.newRefreshSecret();
    // Shartli yangilash: parallel ikkita refresh'dan faqat bittasi o'tadi, ikkinchisi reuse deb topiladi.
    const res = await this.prisma.session.updateMany({
      where: { id: session.id, refreshTokenHash: session.refreshTokenHash, revokedAt: null },
      data: {
        refreshTokenHash: hash,
        generation: { increment: 1 },
        lastUsedAt: new Date(),
        ip: meta.ip,
        userAgent: meta.userAgent,
      },
    });
    if (res.count === 0) {
      await this.revoke(session.id, 'reuse_detected');
      throw Errors.unauthorized(
        'Xavfsizlik sababli sessiya tugatildi. Qayta kiring',
        'REFRESH_TOKEN_REUSED',
      );
    }
    const fresh = await this.prisma.session.findUniqueOrThrow({ where: { id: session.id } });
    return { session: fresh, refreshToken: this.tokens.formatRefresh(session.id, secret) };
  }

  /** Refresh token shu sessiyaning joriy tokenimi (aylantirmaydi, bekor qilmaydi). */
  async matchesRefresh(refreshToken: string): Promise<boolean> {
    const parsed = this.tokens.parseRefresh(refreshToken);
    if (!parsed) return false;
    const session = await this.prisma.session.findUnique({
      where: { id: parsed.sessionId },
      select: { refreshTokenHash: true },
    });
    return (
      Boolean(session) &&
      safeEqual(this.tokens.hashRefresh(parsed.secret), session!.refreshTokenHash)
    );
  }

  /** Avval Redis belgisi (yozilmasa 503, hech narsa o'zgarmaydi), keyin DB. */
  async revoke(sessionId: string, reason: SessionRevokeReason): Promise<void> {
    await this.revocation.markSessionsRevoked([sessionId]);
    await this.prisma.session.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date(), revokeReason: reason },
    });
  }

  async revokeAllForUser(
    userId: string,
    reason: SessionRevokeReason,
    exceptSessionId?: string,
  ): Promise<number> {
    const sessions = await this.prisma.session.findMany({
      where: {
        userId,
        revokedAt: null,
        ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
      },
      select: { id: true },
    });
    if (!sessions.length) return 0;
    await this.revocation.markSessionsRevoked(sessions.map((s) => s.id));
    await this.prisma.session.updateMany({
      where: { id: { in: sessions.map((s) => s.id) } },
      data: { revokedAt: new Date(), revokeReason: reason },
    });
    return sessions.length;
  }

  isRevoked(sessionId: string): Promise<boolean> {
    return this.revocation.isSessionRevoked(sessionId);
  }

  async touch(
    sessionId: string,
    patch: { mfaVerifiedAt?: Date; reauthenticatedAt?: Date },
  ): Promise<void> {
    await this.prisma.session.update({ where: { id: sessionId }, data: patch });
  }
}

function guessPlatform(ua: string | null): DevicePlatform | null {
  if (!ua) return null;
  if (/android/i.test(ua)) return 'android';
  if (/iphone|ipad|ios|cfnetwork/i.test(ua)) return 'ios';
  if (/mozilla|chrome|safari|firefox/i.test(ua)) return 'web';
  return null;
}
