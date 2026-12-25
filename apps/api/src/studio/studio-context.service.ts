import { Injectable } from '@nestjs/common';
import type { StudioContextResponse } from '@zornavo/shared';
import type { AuthUser } from '../common/security/auth-user';
import { PrismaService } from '../prisma/prisma.service';
import { StudioApplicationsService } from './applications/studio-applications.service';

@Injectable()
export class StudioContextService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly applications: StudioApplicationsService,
  ) {}

  /** Kabinet konteksti: artist (va uning barcha leybl a'zoliklari), leybl va rol, oxirgi ariza, 2FA holati. */
  async context(
    user: AuthUser,
  ): Promise<
    StudioContextResponse & {
      artists: { id: string; name: string; role: string }[];
      labels: { id: string; name: string; role: string }[];
    }
  > {
    const [u, artistMembers, labelMembers, app] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { mfaEnabled: true } }),
      this.prisma.artistMember.findMany({
        where: { userId: user.id, artist: { deletedAt: null } },
        orderBy: [{ role: 'asc' }, { createdAt: 'asc' }],
        include: { artist: { select: { id: true, name: true, verifiedAt: true } } },
      }),
      this.prisma.labelMember.findMany({
        where: { userId: user.id, label: { deletedAt: null } },
        orderBy: { createdAt: 'asc' },
        include: { label: { select: { id: true, name: true, verifiedAt: true } } },
      }),
      this.applications.latest(user.id),
    ]);
    const primary = artistMembers[0]?.artist;
    const links = primary
      ? await this.prisma.labelArtist.findMany({
          where: { artistId: primary.id },
          orderBy: [{ status: 'asc' }, { startedAt: 'desc' }],
          include: { label: { select: { name: true, verifiedAt: true } } },
          take: 50,
        })
      : [];
    // Bir juftlik uchun eng so'nggi bog'lanish (faol bo'lsa — faol).
    const seen = new Set<string>();
    const memberships = links.filter((l) =>
      seen.has(l.labelId) ? false : (seen.add(l.labelId), true),
    );
    const label = labelMembers[0];
    return {
      artist: primary
        ? {
            id: primary.id,
            name: primary.name,
            verified: Boolean(primary.verifiedAt),
            labels: memberships.map((l) => ({
              labelId: l.labelId,
              labelName: l.label.name,
              labelVerified: Boolean(l.label.verifiedAt),
              status: l.status,
              joinedAt: l.startedAt.toISOString(),
              permissions: {
                canUpload: l.canUpload,
                canEditProfile: l.canEditProfile,
                canViewRevenue: l.canViewRevenue,
              },
            })),
          }
        : null,
      label: label
        ? {
            id: label.label.id,
            name: label.label.name,
            role: label.role,
            verified: Boolean(label.label.verifiedAt),
          }
        : null,
      application: app
        ? {
            kind: app.kind,
            status: app.status,
            submittedAt: app.submittedAt?.toISOString() ?? null,
            rejectionReason:
              app.status === 'rejected' || app.status === 'needs_changes'
                ? (app.decisionNote ?? null)
                : null,
          }
        : null,
      totpEnabled: u.mfaEnabled,
      artists: artistMembers.map((m) => ({ id: m.artist.id, name: m.artist.name, role: m.role })),
      labels: labelMembers.map((m) => ({ id: m.label.id, name: m.label.name, role: m.role })),
    };
  }

  async genres() {
    const rows = await this.prisma.genre.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { slug: 'asc' }],
      select: { id: true, slug: true, nameI18n: true },
    });
    return rows.map((g) => {
      const n = (g.nameI18n ?? {}) as Record<string, string>;
      const uz = n['uz-Latn'] ?? g.slug;
      return {
        id: g.id,
        slug: g.slug,
        names: { 'uz-Latn': uz, 'uz-Cyrl': n['uz-Cyrl'] ?? uz, ru: n.ru ?? uz, en: n.en ?? uz },
      };
    });
  }

  /** Trek kayfiyat teglari uchun ro'yxat (oqim: wizard trek qadamida ixtiyoriy tanlov). */
  async moods() {
    const rows = await this.prisma.mood.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { slug: 'asc' }],
      select: { id: true, slug: true, nameI18n: true },
    });
    return rows.map((m) => {
      const n = (m.nameI18n ?? {}) as Record<string, string>;
      const uz = n['uz-Latn'] ?? m.slug;
      return {
        id: m.id,
        slug: m.slug,
        names: { 'uz-Latn': uz, 'uz-Cyrl': n['uz-Cyrl'] ?? uz, ru: n.ru ?? uz, en: n.en ?? uz },
      };
    });
  }
}
