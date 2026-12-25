import { Injectable } from '@nestjs/common';
import type { LabelMemberRole } from '@prisma/client';
import { Errors } from '../../common/errors/app-exception';
import type { AuthUser } from '../../common/security/auth-user';
import { type ArtistAction, PolicyService } from '../../policy/policy.service';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * Kabinet doirasi: so'rov qaysi artist yoki leybl nomidan. `?artistId=` / `?labelId=` berilmasa — foydalanuvchining
 * birinchi a'zoligi (owner birinchi). Har doim PolicyService orqali tekshiriladi (IDOR → 404).
 */
@Injectable()
export class StudioScopeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: PolicyService,
  ) {}

  async artistId(
    user: AuthUser,
    requested: string | undefined,
    action: ArtistAction,
  ): Promise<string> {
    if (requested) {
      await this.policy.assertArtist(user, requested, action);
      return requested;
    }
    const own = await this.prisma.artistMember.findMany({
      where: { userId: user.id, artist: { deletedAt: null } },
      orderBy: [{ role: 'asc' }, { createdAt: 'asc' }],
      select: { artistId: true },
      take: 1,
    });
    if (!own[0]) throw Errors.notFound('Artist profili topilmadi', 'NO_ARTIST_PROFILE');
    await this.policy.assertArtist(user, own[0].artistId, action);
    return own[0].artistId;
  }

  async labelId(
    user: AuthUser,
    requested: string | undefined,
    minRole: LabelMemberRole,
  ): Promise<string> {
    if (requested) {
      await this.policy.assertLabel(user, requested, minRole);
      return requested;
    }
    const own = await this.prisma.labelMember.findMany({
      where: { userId: user.id, label: { deletedAt: null } },
      orderBy: { createdAt: 'asc' },
      select: { labelId: true },
      take: 1,
    });
    if (!own[0]) throw Errors.notFound('Leybl topilmadi', 'NO_LABEL');
    await this.policy.assertLabel(user, own[0].labelId, minRole);
    return own[0].labelId;
  }
}
