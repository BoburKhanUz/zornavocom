import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  socialLinksSchema,
  type StudioArtistProfile,
  type StudioArtistProfileUpdate,
} from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import { AuditService } from '../../audit/audit.service';
import { requestMeta } from '../../common/http/request-meta';
import { CatalogInvalidationService } from '../../discovery/common/catalog-invalidation.service';
import type { AuthUser } from '../../common/security/auth-user';
import { PolicyService } from '../../policy/policy.service';
import { PrismaService } from '../../prisma/prisma.service';
import { StudioUploadsService } from '../uploads/studio-uploads.service';

const OPEN_ITEM = ['pending', 'in_review', 'escalated', 'changes_requested'] as const;
interface ProposedProfile {
  stageName?: string;
  avatarUploadId?: string;
  bannerUploadId?: string;
}

/**
 * Artist profili. E'lon qilingan artistda (tasdiqlangan yoki jonli kontenti bor) ism va rasmlar o'zgarishi
 * moderatsiyadan o'tadi (moderation_items, target=artist, snapshot.proposed); bio, ijtimoiy tarmoqlar, shahar — darhol.
 */
@Injectable()
export class StudioProfileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: PolicyService,
    private readonly uploads: StudioUploadsService,
    private readonly audit: AuditService,
    private readonly catalog: CatalogInvalidationService,
  ) {}

  private async isPublished(artistId: string, verifiedAt: Date | null): Promise<boolean> {
    if (verifiedAt) return true;
    const live = await this.prisma.trackArtist.count({
      where: { artistId, track: { status: { in: ['published', 'scheduled'] }, deletedAt: null } },
    });
    return live > 0;
  }

  async get(user: AuthUser, artistId: string): Promise<StudioArtistProfile> {
    const a = await this.prisma.artist.findFirstOrThrow({
      where: { id: artistId, deletedAt: null },
      include: {
        avatar: { select: { bucket: true, storageKey: true, status: true } },
        banner: { select: { bucket: true, storageKey: true, status: true } },
        labelLinks: {
          where: { status: 'active' },
          include: { label: { select: { id: true, name: true } } },
        },
      },
    });
    const pending = await this.prisma.moderationItem.findFirst({
      where: { targetType: 'artist', targetId: artistId, status: { in: [...OPEN_ITEM] } },
      orderBy: { createdAt: 'desc' },
    });
    const proposed = ((pending?.snapshot ?? {}) as { proposed?: ProposedProfile }).proposed;
    const socials = socialLinksSchema.safeParse(a.socialLinks ?? {});
    return {
      id: a.id,
      stageName: a.name,
      bio: a.bio ?? '',
      avatarUrl: await this.uploads.previewUrl(a.avatar),
      bannerUrl: await this.uploads.previewUrl(a.banner),
      socials: socials.success ? socials.data : {},
      verified: Boolean(a.verifiedAt),
      labels: a.labelLinks.map((l) => ({ id: l.label.id, name: l.label.name })),
      countryCode: a.countryCode,
      city: a.city,
      pendingChanges:
        pending && proposed
          ? {
              moderationItemId: pending.id,
              ...proposed,
              submittedAt: pending.updatedAt.toISOString(),
            }
          : null,
      editable: await this.policy.canArtist(user, artistId, 'edit_profile'),
    };
  }

  async update(
    user: AuthUser,
    artistId: string,
    body: StudioArtistProfileUpdate,
    req: FastifyRequest,
  ): Promise<StudioArtistProfile> {
    await this.policy.assertArtist(user, artistId, 'edit_profile');
    const artist = await this.prisma.artist.findFirstOrThrow({
      where: { id: artistId, deletedAt: null },
    });
    const published = await this.isPublished(artistId, artist.verifiedAt);
    await this.prisma.$transaction(async (tx) => {
      const owner = { type: 'artist', id: artistId };
      if (body.avatarUploadId)
        await this.uploads.requireUploaded(tx, user.id, body.avatarUploadId, 'avatar', owner);
      if (body.bannerUploadId)
        await this.uploads.requireUploaded(tx, user.id, body.bannerUploadId, 'banner', owner);

      const direct: Prisma.ArtistUpdateInput = {};
      if (body.bio !== undefined) direct.bio = body.bio;
      if (body.socials !== undefined) direct.socialLinks = body.socials as Prisma.InputJsonValue;
      if (body.city !== undefined) direct.city = body.city;
      if (body.countryCode !== undefined) direct.countryCode = body.countryCode;

      const proposed: ProposedProfile = {};
      const nameChanged = body.stageName !== undefined && body.stageName !== artist.name;
      if (published) {
        if (nameChanged) proposed.stageName = body.stageName;
        if (body.avatarUploadId) proposed.avatarUploadId = body.avatarUploadId;
        if (body.bannerUploadId) proposed.bannerUploadId = body.bannerUploadId;
      } else {
        if (nameChanged) direct.name = body.stageName;
        if (body.avatarUploadId) direct.avatar = { connect: { id: body.avatarUploadId } };
        if (body.bannerUploadId) direct.banner = { connect: { id: body.bannerUploadId } };
      }
      if (Object.keys(direct).length)
        await tx.artist.update({ where: { id: artistId }, data: direct });
      await this.uploads.attach(
        tx,
        [body.avatarUploadId, body.bannerUploadId].filter((x): x is string => Boolean(x)),
        owner,
      );

      if (Object.keys(proposed).length) {
        const open = await tx.moderationItem.findFirst({
          where: { targetType: 'artist', targetId: artistId, status: { in: [...OPEN_ITEM] } },
        });
        const prev = ((open?.snapshot ?? {}) as { proposed?: ProposedProfile }).proposed ?? {};
        const snapshot = {
          proposed: { ...prev, ...proposed },
          current: { stageName: artist.name },
        } as Prisma.InputJsonValue;
        if (open)
          await tx.moderationItem.update({
            where: { id: open.id },
            data: {
              snapshot,
              status: 'pending',
              revision: open.revision + 1,
              submittedById: user.id,
            },
          });
        else
          await tx.moderationItem.create({
            data: {
              targetType: 'artist',
              targetId: artistId,
              artistId,
              snapshot,
              submittedById: user.id,
            },
          });
      }
    });
    // E'lon qilingan artistning to'g'ridan-to'g'ri maydonlari (bio, ijtimoiy tarmoqlar, shahar) darhol ko'rinadi —
    // artist sahifasi keshi va qidiruv indeksi yangilanadi. Nom/rasm moderatsiyadan keyin (moderation.service).
    if (published) await this.catalog.changed({ artists: [artistId] });
    const meta = requestMeta(req);
    await this.audit.log({
      actorUserId: user.id,
      action: 'studio.artist.profile.update',
      entityType: 'artist',
      entityId: artistId,
      meta: { fields: Object.keys(body), moderated: published },
      ip: meta.ip,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return this.get(user, artistId);
  }
}
