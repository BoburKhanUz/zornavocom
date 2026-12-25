import { Injectable } from '@nestjs/common';
import { PRESALE_ERROR_CODES, type PresalePreviewGrant } from '@zornavo/shared';
import { createHash } from 'node:crypto';
import { Errors } from '../common/errors/app-exception';
import type { AuthUser } from '../common/security/auth-user';
import { MediaService } from '../media/media.service';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { StreamProtectionService } from './stream-protection.service';

/**
 * Presale preview: worker tayyorlagan **alohida** 30 soniyalik shifrlangan HLS (`media_assets.kind = audio_preview`).
 * To'liq oqim hech qachon klientga berilib, u yerda kesilmaydi. Kalit `media/keys/:id` orqali, faqat shu grant'dagi
 * qisqa muddatli token bilan (anonim tinglovchi ham — qurilma/IP xeshiga bog'langan).
 * Har bir grant `presale_preview_views` ga (konversiya: preview → xarid) yoziladi.
 */
@Injectable()
export class PresalePreviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly media: MediaService,
    private readonly protection: StreamProtectionService,
    private readonly settings: SettingsService,
  ) {}

  static viewerKey(
    user: AuthUser | undefined,
    ctx: { deviceInstallId: string | null; ip: string | null; userAgent: string | null },
  ): string {
    if (user) return user.id;
    const basis = ctx.deviceInstallId ?? `${ctx.ip ?? ''}|${ctx.userAgent ?? ''}`;
    return `anon:${createHash('sha256').update(basis).digest('hex').slice(0, 32)}`;
  }

  async grant(
    user: AuthUser | undefined,
    presaleId: string,
    ctx: { deviceInstallId: string | null; ip: string | null; userAgent: string | null },
  ): Promise<PresalePreviewGrant> {
    const p = await this.prisma.presale.findUnique({
      where: { id: presaleId },
      select: { id: true, status: true, previewAssetId: true, previewTrackId: true },
    });
    if (!p || !['approved', 'live', 'ended'].includes(p.status))
      throw Errors.notFound('Erta tinglash topilmadi', PRESALE_ERROR_CODES.notFound);
    const asset = p.previewAssetId
      ? await this.prisma.mediaAsset.findFirst({
          where: { id: p.previewAssetId, kind: 'audio_preview', status: 'ready', deletedAt: null },
          select: { id: true, storageKey: true, durationMs: true, parentId: true },
        })
      : null;
    if (!asset?.storageKey)
      throw Errors.conflict(PRESALE_ERROR_CODES.previewNotReady, 'Preview hali tayyor emas');
    const track = p.previewTrackId
      ? { id: p.previewTrackId }
      : await this.prisma.track.findFirst({
          where: { audioAssetId: asset.parentId ?? undefined },
          select: { id: true },
        });
    if (!track)
      throw Errors.conflict(PRESALE_ERROR_CODES.previewNotReady, 'Preview hali tayyor emas');
    const viewerKey = PresalePreviewService.viewerKey(user, ctx);
    const subject = user
      ? { sub: user.id, sid: user.sessionId, device: ctx.deviceInstallId }
      : { sub: viewerKey, sid: 'anon', device: ctx.deviceInstallId };
    const [ttl, seconds] = await Promise.all([
      this.settings.get('stream_presale_url_ttl_sec'),
      this.settings.get('presale_preview_seconds'),
    ]);
    await this.prisma.presalePreviewView.upsert({
      where: { presaleId_viewerKey: { presaleId: p.id, viewerKey } },
      create: { presaleId: p.id, viewerKey, userId: user?.id ?? null },
      update: user ? { userId: user.id } : {},
    });
    const keyToken = await this.protection.issue(subject, `p:${asset.id}`);
    return {
      url: this.media.signCdnUrl(asset.storageKey, ttl, { noStore: true }),
      type: 'hls',
      durationSec: Math.max(1, Math.round((asset.durationMs ?? seconds * 1000) / 1000)),
      expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
      trackId: track.id,
      keyToken,
    };
  }
}
