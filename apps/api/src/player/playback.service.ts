import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { AudioQuality, Prisma } from '@prisma/client';
import {
  AUDIO_QUALITIES,
  type DownloadLicense,
  type PlayerEntitlements,
  type StreamGrant,
  oqimCapabilities,
} from '@zornavo/shared';
import type Redis from 'ioredis';
import { adTracksSinceKey, AD_COUNTER_TTL_SEC } from '../ads/ad-keys';
import { CatalogService, TRACK_INCLUDE } from '../catalog/catalog.service';
import { AppException, Errors } from '../common/errors/app-exception';
import type { AuthUser } from '../common/security/auth-user';
import { AppConfig } from '../config/app-config.service';
import { EntitlementService } from '../media/entitlement.service';
import { MediaService } from '../media/media.service';
import { PrismaService } from '../prisma/prisma.service';
import { publicPreferences } from '../privacy/preferences';
import { REDIS } from '../redis/redis.module';
import { SettingsService } from '../settings/settings.service';
import { PresaleAccessService } from '../presale/presale-access.service';
import { StreamProtectionService } from '../presale/stream-protection.service';
import { isAvailableIn } from './availability';
import { SkipLimiterService } from './skip-limiter.service';
import { WelcomeTrialService } from '../billing/welcome-trial.service';
import { loudnessGainDb } from './loudness';

export interface ClientContext {
  country: string | null;
  deviceInstallId: string | null;
  ip: string | null;
}

interface PlayableTrack {
  id: string;
  explicit: boolean;
  audioAssetId: string;
  /** Premyeradan oldingi presale treki: kalit tokeni, qisqa URL TTL, qurilmalar limiti (docs/PRESALE.md). */
  protected: boolean;
  /** Bir vaqtdagi qurilmalar limiti doirasi (presale ID). */
  presaleId: string | null;
}

const rankOf = (q: AudioQuality) => AUDIO_QUALITIES.indexOf(q);

/**
 * Ijro huquqi: kim, qaysi trekni, qaysi sifatda tinglay oladi.
 * - Premium ("hamma bepul" rejimi ham) → `premium_max_quality` (256), bepul → `free_max_quality` (128);
 * - bepul foydalanuvchi skip limiti (`free_skip_limit_per_hour`, 0 — cheksiz) — Redis sirpanuvchi oyna;
 * - 18+ filtri (`users.hide_explicit`), hudud (`release_availability`), reliz vaqti va Premium erta kirish;
 * - offline litsenziyalar (`downloads`): faqat Premium (`offline_requires_premium`), qurilmaga bog'langan,
 *   qurilmalar soni `offline_max_devices`, muddat `offline_license_days`.
 */
@Injectable()
export class PlaybackService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly entitlements: EntitlementService,
    private readonly media: MediaService,
    private readonly skips: SkipLimiterService,
    private readonly catalog: CatalogService,
    private readonly config: AppConfig,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly welcomeTrial: WelcomeTrialService,
    private readonly presaleAccess: PresaleAccessService,
    private readonly protection: StreamProtectionService,
  ) {}

  private async user(userId: string) {
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { hideExplicit: true, preferences: true, countryCode: true, premiumUntil: true },
    });
    if (!u) throw Errors.unauthorized();
    return u;
  }

  /** Trek ijro etilishi mumkinmi (status, reliz/erta kirish, 18+, hudud). Mumkin bo'lmasa xato. */
  async assertPlayable(
    trackId: string,
    opts: {
      premium: boolean;
      hideExplicit: boolean;
      country: string | null;
      userId?: string | null;
    },
  ): Promise<PlayableTrack> {
    const now = new Date();
    const t = await this.prisma.track.findFirst({
      where: { id: trackId, status: { in: ['published', 'scheduled'] }, deletedAt: null },
      select: {
        id: true,
        status: true,
        explicit: true,
        audioAssetId: true,
        releaseAt: true,
        earlyAccessAt: true,
        availability: { select: { mode: true, territories: true, startsAt: true, endsAt: true } },
        releaseTracks: {
          select: {
            album: {
              select: {
                availability: {
                  select: { mode: true, territories: true, startsAt: true, endsAt: true },
                },
              },
            },
          },
        },
      },
    });
    if (!t) throw Errors.notFound('Trek topilmadi');
    let isProtected = false;
    let presaleId: string | null = null;
    if (t.status !== 'published' || (t.releaseAt && t.releaseAt > now)) {
      // Premyeradan oldin: presale xaridori, Premium erta kirish oynasi yoki artist jamoasi (PresaleAccessService).
      const gate = await this.presaleAccess.gate(t.id, now);
      if (!gate || !(await this.presaleAccess.access(opts.userId ?? null, gate, opts.premium, now)))
        throw Errors.notFound('Trek topilmadi');
      isProtected = this.presaleAccess.isProtected(gate);
      presaleId = gate.presale?.id ?? null;
    }
    if (opts.hideExplicit && t.explicit)
      throw Errors.forbidden('18+ kontent sozlamalarda yashirilgan', 'EXPLICIT_CONTENT_HIDDEN');
    const rules = [...t.availability, ...t.releaseTracks.flatMap((rt) => rt.album.availability)];
    if (!isAvailableIn(rules, opts.country, now))
      throw Errors.forbidden('Bu trek sizning hududingizda mavjud emas', 'NOT_AVAILABLE_IN_REGION');
    if (!t.audioAssetId) throw Errors.notFound('Audio hali tayyor emas', 'AUDIO_NOT_READY');
    return {
      id: t.id,
      explicit: t.explicit,
      audioAssetId: t.audioAssetId,
      protected: isProtected,
      presaleId,
    };
  }

  /** Ruxsat etilgan eng yaxshi (yoki so'ralgan) HLS varianti. */
  private async pickVariant(
    audioAssetId: string,
    max: AudioQuality,
    requested?: AudioQuality | null,
  ) {
    if (requested && rankOf(requested) > rankOf(max))
      throw Errors.forbidden('Bu sifat Premium uchun', 'QUALITY_NOT_ALLOWED');
    const variants = await this.prisma.mediaAsset.findMany({
      where: { parentId: audioAssetId, kind: 'audio_stream', status: 'ready', deletedAt: null },
      select: {
        storageKey: true,
        audioQuality: true,
        encryptionKeyId: true,
        loudnessLufs: true,
        truePeakDb: true,
      },
    });
    const cap = requested ?? max;
    const allowed = variants
      .filter((v) => v.audioQuality && rankOf(v.audioQuality) <= rankOf(cap))
      .sort((a, b) => rankOf(b.audioQuality!) - rankOf(a.audioQuality!));
    const chosen = allowed[0];
    if (!chosen) throw Errors.notFound('Audio hali tayyor emas', 'AUDIO_NOT_READY');
    return chosen as typeof chosen & { audioQuality: AudioQuality };
  }

  private async skipLimit(premium: boolean): Promise<number | null> {
    if (premium) return null;
    const limit = await this.settings.get('free_skip_limit_per_hour');
    return limit > 0 ? limit : null;
  }

  async stream(
    user: AuthUser,
    trackId: string,
    q: { quality?: AudioQuality; skip: boolean },
    ctx: ClientContext,
  ): Promise<StreamGrant> {
    // Foydalanuvchi qatori bir marta o'qiladi (avval 3 marta: user + isPremium + maxQuality).
    const u = await this.user(user.id);
    const premium = await this.entitlements.premiumFrom(u.premiumUntil);
    const country = ctx.country ?? u.countryCode ?? null;
    const track = await this.assertPlayable(trackId, {
      premium,
      hideExplicit: u.hideExplicit,
      country,
      userId: user.id,
    });
    // Presale (premyeradan oldin): bir vaqtdagi qurilmalar limiti — so'rov boshidayoq (skip hisoblanmasdan).
    if (track.protected)
      await this.protection.touchDevice(
        user.id,
        `presale:${track.presaleId}`,
        ctx.deviceInstallId ?? user.sessionId,
      );

    const limit = await this.skipLimit(premium);
    let skipsRemaining: number | null = null;
    if (limit !== null) {
      if (q.skip) {
        const r = await this.skips.consume(user.id, limit);
        if (!r.allowed) {
          throw new AppException(
            HttpStatus.TOO_MANY_REQUESTS,
            'SKIP_LIMIT_REACHED',
            'Soatlik skip limiti tugadi',
            { retryAfterSec: r.retryAfterSec, limit },
            { 'Retry-After': String(r.retryAfterSec) },
          );
        }
        skipsRemaining = Math.max(0, limit - r.used);
      } else {
        skipsRemaining = Math.max(0, limit - (await this.skips.used(user.id)));
      }
    }

    const max = await this.entitlements.maxQualityFor(premium);
    const pref = publicPreferences(u.preferences).audioQuality;
    const preferred = q.quality ?? (pref !== 'auto' && rankOf(pref) <= rankOf(max) ? pref : null);
    const variant = await this.pickVariant(track.audioAssetId, max, preferred);
    const ttl = track.protected
      ? Math.min(
          this.config.get('MEDIA_URL_TTL_SEC'),
          await this.settings.get('stream_presale_url_ttl_sec'),
        )
      : this.config.get('MEDIA_URL_TTL_SEC');
    // Mobil ilova (bearer): native pleyer kalit so'roviga avtorizatsiya qo'sha olmaydi — unga har bir trek uchun qurilmaga
    // bog'langan kalit tokeni kerak (`MediaService.tokenUser`), aks holda kalit 401 va qo'shiq ijro etilmaydi.
    const nativeClient = user.via === 'bearer' && ctx.deviceInstallId !== null;
    const keyToken =
      track.protected ||
      nativeClient ||
      (await this.settings.get('stream_key_token_mode')) === 'all'
        ? await this.protection.issue(
            { sub: user.id, sid: user.sessionId, device: ctx.deviceInstallId },
            `t:${track.id}`,
          )
        : undefined;
    const gainDb = loudnessGainDb(
      variant.loudnessLufs === null ? null : Number(variant.loudnessLufs),
      variant.truePeakDb === null ? null : Number(variant.truePeakDb),
      await this.settings.get('loudness_target_lufs'),
    );

    let adDue = false;
    if (!premium && (await this.settings.get('ads_enabled'))) {
      const key = adTracksSinceKey(user.id);
      const [[, n]] = (await this.redis
        .multi()
        .incr(key)
        .expire(key, AD_COUNTER_TTL_SEC)
        .exec()) as [[unknown, number], unknown];
      adDue = n >= (await this.settings.get('ad_frequency_tracks'));
    }

    return {
      url: this.media.signCdnUrl(variant.storageKey, ttl, { noStore: track.protected }),
      type: 'hls',
      quality: variant.audioQuality,
      expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
      trackId: track.id,
      skipsRemaining,
      adDue,
      gainDb,
      ...(keyToken ? { keyToken } : {}),
    };
  }

  async entitlementsOf(userId: string): Promise<PlayerEntitlements> {
    const trialEndsAt = await this.welcomeTrial.ensure(userId);
    const [
      u,
      premium,
      allFree,
      maxQuality,
      adsEnabled,
      offlineRequiresPremium,
      maxDevices,
      licenseDays,
      freeShuffleOnly,
    ] = await Promise.all([
      this.user(userId),
      this.entitlements.isPremium(userId),
      this.settings.get('all_free_mode'),
      this.entitlements.maxQuality(userId),
      this.settings.get('ads_enabled'),
      this.settings.get('offline_requires_premium'),
      this.settings.get('offline_max_devices'),
      this.settings.get('offline_license_days'),
      this.settings.get('free_shuffle_only'),
    ]);
    const limit = await this.skipLimit(premium);
    // Sinov: `premium_until` sinov oxiridan keyin bo'lsa — obuna sotib olingan (sinov emas).
    const onTrial =
      !allFree && trialEndsAt !== null && (!u.premiumUntil || u.premiumUntil <= trialEndsAt);
    const used = limit !== null ? await this.skips.used(userId) : 0;
    return {
      premium,
      allFreeMode: allFree,
      maxQuality,
      skipLimitPerHour: limit,
      skipsRemaining: limit !== null ? Math.max(0, limit - used) : null,
      adsEnabled: adsEnabled && !premium,
      adFrequencyTracks:
        adsEnabled && !premium ? await this.settings.get('ad_frequency_tracks') : null,
      offline: { allowed: premium || !offlineRequiresPremium, maxDevices, licenseDays },
      hideExplicit: u.hideExplicit,
      ...oqimCapabilities(await this.settings.get('oqim_access'), premium),
      shuffleOnly: !premium && freeShuffleOnly,
      trialEndsAt: onTrial ? trialEndsAt.toISOString() : null,
    };
  }

  // =====================================================================
  // Offline litsenziyalar
  // =====================================================================

  private async device(userId: string, installId: string | null) {
    if (!installId)
      throw Errors.badRequest('DEVICE_ID_REQUIRED', 'X-Device-Id sarlavhasi talab qilinadi');
    const d = await this.prisma.device.upsert({
      where: { userId_installId: { userId, installId } },
      create: { userId, installId, platform: 'other' },
      update: { lastSeenAt: new Date() },
      select: { id: true, blockedAt: true },
    });
    if (d.blockedAt) throw Errors.forbidden('Bu qurilma bloklangan', 'DEVICE_BLOCKED');
    return d;
  }

  private async assertOfflineAllowed(userId: string): Promise<boolean> {
    const premium = await this.entitlements.isPremium(userId);
    if (!premium && (await this.settings.get('offline_requires_premium'))) {
      throw Errors.forbidden('Offline tinglash Premium uchun', 'PREMIUM_REQUIRED');
    }
    return premium;
  }

  private async toLicense(
    d: Prisma.DownloadGetPayload<{ include: { track: { include: typeof TRACK_INCLUDE } } }>,
    extra?: { url: string; urlExpiresAt: string; keyIds: string[] },
  ): Promise<DownloadLicense> {
    return {
      id: d.id,
      trackId: d.trackId,
      deviceId: d.deviceId,
      status: d.status,
      quality: d.quality,
      keyVersion: d.keyVersion,
      licenseExpiresAt: d.licenseExpiresAt.toISOString(),
      lastValidatedAt: d.lastValidatedAt?.toISOString() ?? null,
      url: extra?.url ?? null,
      urlExpiresAt: extra?.urlExpiresAt ?? null,
      keyIds: extra?.keyIds ?? [],
      track: d.track ? this.catalog.toTrack(d.track) : null,
    };
  }

  /** Litsenziya berish yoki yangilash (shu qurilma + trek uchun bitta yozuv). */
  async createDownload(
    user: AuthUser,
    trackId: string,
    quality: AudioQuality | undefined,
    ctx: ClientContext,
  ): Promise<DownloadLicense> {
    const premium = await this.assertOfflineAllowed(user.id);
    const device = await this.device(user.id, ctx.deviceInstallId);
    const u = await this.user(user.id);
    const track = await this.assertPlayable(trackId, {
      premium,
      hideExplicit: u.hideExplicit,
      country: ctx.country ?? u.countryCode ?? null,
    });
    const now = new Date();
    const [maxDevices, maxTracks, days] = await Promise.all([
      this.settings.get('offline_max_devices'),
      this.settings.get('offline_max_tracks_per_device'),
      this.settings.get('offline_license_days'),
    ]);
    const activeDevices = await this.prisma.download.findMany({
      where: {
        userId: user.id,
        status: 'active',
        licenseExpiresAt: { gt: now },
        deviceId: { not: device.id },
      },
      distinct: ['deviceId'],
      select: { deviceId: true },
    });
    if (activeDevices.length >= maxDevices) {
      throw new AppException(
        HttpStatus.CONFLICT,
        'OFFLINE_DEVICE_LIMIT',
        'Offline qurilmalar soni chegarasiga yetildi',
        { maxDevices },
      );
    }
    const existing = await this.prisma.download.findUnique({
      where: { deviceId_trackId: { deviceId: device.id, trackId } },
      select: { id: true, status: true },
    });
    if (!existing || existing.status !== 'active') {
      const onDevice = await this.prisma.download.count({
        where: { deviceId: device.id, status: 'active' },
      });
      if (onDevice >= maxTracks)
        throw new AppException(
          HttpStatus.CONFLICT,
          'OFFLINE_TRACK_LIMIT',
          'Qurilmadagi offline treklar chegarasi',
          { maxTracks },
        );
    }
    const max = await this.entitlements.maxQuality(user.id);
    const variant = await this.pickVariant(track.audioAssetId, max, quality);
    const licenseExpiresAt = new Date(now.getTime() + days * 86_400_000);
    const d = await this.prisma.download.upsert({
      where: { deviceId_trackId: { deviceId: device.id, trackId } },
      create: {
        userId: user.id,
        deviceId: device.id,
        trackId,
        quality: variant.audioQuality,
        status: 'active',
        licenseExpiresAt,
        lastValidatedAt: now,
      },
      update: {
        userId: user.id,
        quality: variant.audioQuality,
        status: 'active',
        licenseExpiresAt,
        lastValidatedAt: now,
        revokedAt: null,
      },
      include: { track: { include: TRACK_INCLUDE } },
    });
    const ttl = this.config.get('MEDIA_URL_TTL_SEC');
    return this.toLicense(d, {
      url: this.media.signCdnUrl(variant.storageKey, ttl, { noStore: track.protected }),
      urlExpiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
      keyIds: variant.encryptionKeyId ? [variant.encryptionKeyId] : [],
    });
  }

  /** Shu qurilmaga tegishli litsenziya (boshqa qurilma/foydalanuvchi — 404). */
  private async ownDownload(userId: string, id: string, installId: string | null) {
    const device = await this.device(userId, installId);
    const d = await this.prisma.download.findFirst({
      where: { id, userId, deviceId: device.id },
      include: { track: { include: TRACK_INCLUDE } },
    });
    if (!d) throw Errors.notFound('Yuklab olish topilmadi');
    return d;
  }

  async renew(user: AuthUser, id: string, ctx: ClientContext): Promise<DownloadLicense> {
    const d = await this.ownDownload(user.id, id, ctx.deviceInstallId);
    if (d.status === 'revoked')
      throw Errors.conflict('DOWNLOAD_REVOKED', 'Litsenziya bekor qilingan — qayta yuklab oling');
    return this.createDownload(user, d.trackId, d.quality, ctx);
  }

  async revoke(user: AuthUser, id: string, ctx: ClientContext): Promise<{ revoked: true }> {
    const d = await this.ownDownload(user.id, id, ctx.deviceInstallId);
    await this.prisma.download.update({
      where: { id: d.id },
      data: { status: 'revoked', revokedAt: new Date() },
    });
    return { revoked: true };
  }

  async list(user: AuthUser, q: { cursor?: string; limit: number }, ctx: ClientContext) {
    const where: Prisma.DownloadWhereInput = {
      userId: user.id,
      status: { in: ['active', 'expired'] },
    };
    if (ctx.deviceInstallId) {
      const d = await this.prisma.device.findUnique({
        where: { userId_installId: { userId: user.id, installId: ctx.deviceInstallId } },
        select: { id: true },
      });
      where.deviceId = d?.id ?? '00000000-0000-0000-0000-000000000000';
    }
    const rows = await this.prisma.download.findMany({
      where: { ...where, ...(q.cursor ? { id: { lt: q.cursor } } : {}) },
      orderBy: { id: 'desc' },
      take: q.limit + 1,
      include: { track: { include: TRACK_INCLUDE } },
    });
    const page = rows.slice(0, q.limit);
    return {
      items: await Promise.all(page.map((d) => this.toLicense(d))),
      nextCursor: rows.length > q.limit ? page[page.length - 1].id : null,
    };
  }

  /**
   * Ilova ishga tushganda (onlayn) offline fayllarni tekshiradi: Premium tugagan, trek olib tashlangan, boshqa
   * qurilmaga tegishli yoki bekor qilingan litsenziyalar `revoked` ro'yxatida qaytadi (ilova fayllarni o'chiradi);
   * yaroqlilar uchun `lastValidatedAt` yangilanadi.
   */
  async validate(user: AuthUser, ids: string[], ctx: ClientContext) {
    const device = await this.device(user.id, ctx.deviceInstallId);
    const now = new Date();
    let premiumOk = true;
    try {
      await this.assertOfflineAllowed(user.id);
    } catch {
      premiumOk = false;
    }
    const u = await this.user(user.id);
    const rows = await this.prisma.download.findMany({
      where: { id: { in: ids }, userId: user.id },
      select: { id: true, deviceId: true, status: true, trackId: true, licenseExpiresAt: true },
    });
    const byId = new Map(rows.map((r) => [r.id, r]));
    const valid: { id: string; licenseExpiresAt: string }[] = [];
    const revoked: { id: string; reason: string }[] = [];
    const toRevoke: string[] = [];
    for (const id of ids) {
      const r = byId.get(id);
      if (!r || r.deviceId !== device.id) {
        revoked.push({ id, reason: 'not_found' });
        continue;
      }
      if (r.status === 'revoked') {
        revoked.push({ id, reason: 'revoked' });
        continue;
      }
      if (!premiumOk) {
        revoked.push({ id, reason: 'premium_required' });
        toRevoke.push(id);
        continue;
      }
      try {
        await this.assertPlayable(r.trackId, {
          premium: true,
          hideExplicit: u.hideExplicit,
          country: ctx.country ?? u.countryCode ?? null,
        });
      } catch (e) {
        revoked.push({
          id,
          reason:
            (e as AppException).code === 'NOT_AVAILABLE_IN_REGION' ? 'region' : 'track_unavailable',
        });
        toRevoke.push(id);
        continue;
      }
      if (r.licenseExpiresAt <= now) {
        revoked.push({ id, reason: 'expired' });
        await this.prisma.download.update({ where: { id }, data: { status: 'expired' } });
        continue;
      }
      valid.push({ id, licenseExpiresAt: r.licenseExpiresAt.toISOString() });
    }
    if (toRevoke.length)
      await this.prisma.download.updateMany({
        where: { id: { in: toRevoke } },
        data: { status: 'revoked', revokedAt: now },
      });
    if (valid.length)
      await this.prisma.download.updateMany({
        where: { id: { in: valid.map((v) => v.id) } },
        data: { lastValidatedAt: now },
      });
    return { valid, revoked };
  }
}
