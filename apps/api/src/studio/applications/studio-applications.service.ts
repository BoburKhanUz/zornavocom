import { Injectable } from '@nestjs/common';
import type { PartnerApplication, PartnerKind, Prisma } from '@prisma/client';
import type {
  ArtistClaim,
  ClaimableArtist,
  StudioApplication,
  StudioArtistApplication,
  StudioLabelApplication,
} from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../../audit/audit.service';
import { Errors } from '../../common/errors/app-exception';
import { requestMeta } from '../../common/http/request-meta';
import type { AuthUser } from '../../common/security/auth-user';
import { PartnerApplicationCrypto } from '../../partners/partner-application.crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { StudioUploadsService } from '../uploads/studio-uploads.service';

const OPEN_STATUSES = ['submitted', 'in_review', 'needs_changes'] as const;

/**
 * Hamkorlik arizalari (artist / leybl). Shaxsiy maydonlar PartnerApplicationCrypto bilan shifrlanadi (AAD = ariza id),
 * ochiq maydonlar `summary` da. Hujjatlar faqat maxfiy bucket'dagi `application_document` fayllar.
 * Holat oqimi: submitted → in_review → approved | rejected | needs_changes (→ foydalanuvchi qayta yuboradi → submitted).
 * Tasdiqlash (artist/leybl profilini yaratish, rol berish) — admin panelida.
 */
@Injectable()
export class StudioApplicationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: PartnerApplicationCrypto,
    private readonly uploads: StudioUploadsService,
    private readonly audit: AuditService,
  ) {}

  private toDto(a: PartnerApplication): StudioApplication {
    return {
      id: a.id,
      kind: a.kind,
      status: a.status,
      submittedAt: a.submittedAt?.toISOString() ?? null,
      rejectionReason:
        a.status === 'rejected' || a.status === 'needs_changes' ? (a.decisionNote ?? null) : null,
      summary: (a.summary ?? {}) as Record<string, unknown>,
      documentCount: a.documentAssetIds.length,
      artistId: a.artistId,
      labelId: a.labelId,
      createdAt: a.createdAt.toISOString(),
    };
  }

  async list(user: AuthUser): Promise<StudioApplication[]> {
    const rows = await this.prisma.partnerApplication.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    return rows.map((r) => this.toDto(r));
  }

  async latest(userId: string): Promise<PartnerApplication | null> {
    return this.prisma.partnerApplication.findFirst({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
  }

  private async assertCanApply(userId: string, kind: PartnerKind, exceptId?: string) {
    const open = await this.prisma.partnerApplication.count({
      where: {
        userId,
        kind,
        status: { in: [...OPEN_STATUSES] },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
    });
    if (open > 0)
      throw Errors.conflict('APPLICATION_EXISTS', "Sizda ko'rib chiqilayotgan ariza bor");
    if (kind === 'artist' && (await this.prisma.artistMember.count({ where: { userId } })) > 0) {
      throw Errors.conflict('ALREADY_PARTNER', 'Siz allaqachon artist profiliga egasiz');
    }
    if (
      kind === 'label' &&
      (await this.prisma.labelMember.count({ where: { userId, role: 'owner' } })) > 0
    ) {
      throw Errors.conflict('ALREADY_PARTNER', 'Siz allaqachon leybl egasisiz');
    }
  }

  private async artistPayload(user: AuthUser, body: StudioArtistApplication) {
    const u = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { phone: true, email: true },
    });
    const phone = body.phone ?? u.phone;
    if (!phone) throw Errors.badRequest('PHONE_REQUIRED', 'Telefon raqam kerak');
    return {
      payload: {
        kind: 'artist' as const,
        fullName: body.realName,
        birthDate: body.birthDate,
        phone,
        email: body.email ?? u.email ?? undefined,
        pinfl: body.pinfl,
        passportSeries: body.passportSeries,
        address: body.address,
        bank: body.bank,
      },
      summary: {
        stageName: body.stageName,
        country: body.country,
        city: body.city ?? null,
        socials: body.socials,
        claimArtistId: body.claimExistingArtistId ?? null,
      },
    };
  }

  private labelPayload(body: StudioLabelApplication) {
    return {
      payload: {
        kind: 'label' as const,
        legalName: body.companyName,
        stir: body.inn,
        directorFullName: body.directorFullName ?? body.contactName,
        phone: body.contactPhone,
        email: body.contactEmail,
        legalAddress: body.legalAddress,
        bankAccount: body.bankAccount,
        bankMfo: body.bankMfo,
      },
      summary: {
        companyName: body.companyName,
        website: body.website || null,
        contactName: body.contactName,
      },
    };
  }

  private async claimable(tx: Prisma.TransactionClient, artistId: string) {
    const artist = await tx.artist.findFirst({
      where: { id: artistId, deletedAt: null, isClaimable: true, members: { none: {} } },
      select: { id: true },
    });
    if (!artist)
      throw Errors.badRequest('ARTIST_NOT_CLAIMABLE', "Bu artist sahifasiga da'vo qilib bo'lmaydi");
  }

  async submitArtist(
    user: AuthUser,
    body: StudioArtistApplication,
    req: FastifyRequest,
  ): Promise<StudioApplication> {
    await this.assertCanApply(user.id, 'artist');
    const { payload, summary } = await this.artistPayload(user, body);
    return this.create(
      user,
      'artist',
      payload,
      summary,
      body.documentUploadIds,
      req,
      body.claimExistingArtistId,
    );
  }

  async submitLabel(
    user: AuthUser,
    body: StudioLabelApplication,
    req: FastifyRequest,
  ): Promise<StudioApplication> {
    await this.assertCanApply(user.id, 'label');
    const { payload, summary } = this.labelPayload(body);
    return this.create(user, 'label', payload, summary, body.documentUploadIds, req);
  }

  private async create(
    user: AuthUser,
    kind: PartnerKind,
    payload: unknown,
    summary: Record<string, unknown>,
    documentIds: string[],
    req: FastifyRequest,
    claimArtistId?: string,
  ): Promise<StudioApplication> {
    const id = randomUUID();
    const payloadEnc = this.crypto.seal(id, payload);
    const docs = [...new Set(documentIds)];
    const app = await this.prisma.$transaction(async (tx) => {
      for (const d of docs) await this.uploads.requireUploaded(tx, user.id, d, 'document');
      if (claimArtistId) await this.claimable(tx, claimArtistId);
      const created = await tx.partnerApplication.create({
        data: {
          id,
          userId: user.id,
          kind,
          status: 'submitted',
          submittedAt: new Date(),
          payloadEnc,
          summary: summary as Prisma.InputJsonValue,
          documentAssetIds: docs,
        },
      });
      await this.uploads.attach(tx, docs, { type: 'partner_application', id });
      await tx.moderationItem.create({
        data: {
          targetType: 'partner_application',
          targetId: id,
          submittedById: user.id,
          snapshot: { kind, summary } as Prisma.InputJsonValue,
        },
      });
      if (claimArtistId) {
        await tx.artistProfileClaim.create({
          data: {
            artistId: claimArtistId,
            userId: user.id,
            documentAssetIds: docs,
            evidence: { applicationId: id },
          },
        });
      }
      return created;
    });
    const meta = requestMeta(req);
    await this.audit.log({
      actorUserId: user.id,
      action: `studio.application.${kind}.submit`,
      entityType: 'partner_application',
      entityId: id,
      meta: { documents: docs.length, claim: Boolean(claimArtistId) },
      ip: meta.ip,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return this.toDto(app);
  }

  /** `needs_changes` holatidagi arizani tuzatib qayta yuborish. */
  async resubmit(
    user: AuthUser,
    id: string,
    raw: unknown,
    parse: {
      artist: (v: unknown) => StudioArtistApplication;
      label: (v: unknown) => StudioLabelApplication;
    },
    req: FastifyRequest,
  ) {
    const existing = await this.prisma.partnerApplication.findFirst({
      where: { id, userId: user.id },
    });
    if (!existing) throw Errors.notFound('Ariza topilmadi');
    if (existing.status !== 'needs_changes')
      throw Errors.conflict(
        'APPLICATION_NOT_EDITABLE',
        'Arizani faqat "tuzatish kerak" holatida o\'zgartirish mumkin',
      );
    await this.assertCanApply(user.id, existing.kind, id);
    const built =
      existing.kind === 'artist'
        ? await this.artistPayload(user, parse.artist(raw))
        : this.labelPayload(parse.label(raw));
    const docIds = [...new Set((raw as { documentUploadIds: string[] }).documentUploadIds)];
    const updated = await this.prisma.$transaction(async (tx) => {
      for (const d of docIds)
        await this.uploads.requireUploaded(tx, user.id, d, 'document', {
          type: 'partner_application',
          id,
        });
      const row = await tx.partnerApplication.update({
        where: { id },
        data: {
          status: 'submitted',
          submittedAt: new Date(),
          payloadEnc: this.crypto.seal(id, built.payload),
          summary: built.summary as Prisma.InputJsonValue,
          documentAssetIds: docIds,
          decisionNote: null,
        },
      });
      await this.uploads.attach(tx, docIds, { type: 'partner_application', id });
      const open = await tx.moderationItem.findFirst({
        where: {
          targetType: 'partner_application',
          targetId: id,
          status: { in: ['pending', 'in_review', 'changes_requested', 'escalated'] },
        },
      });
      if (open)
        await tx.moderationItem.update({
          where: { id: open.id },
          data: {
            status: 'pending',
            revision: open.revision + 1,
            snapshot: { kind: existing.kind, summary: built.summary } as Prisma.InputJsonValue,
          },
        });
      else
        await tx.moderationItem.create({
          data: {
            targetType: 'partner_application',
            targetId: id,
            submittedById: user.id,
            snapshot: { kind: existing.kind, summary: built.summary } as Prisma.InputJsonValue,
          },
        });
      return row;
    });
    const meta = requestMeta(req);
    await this.audit.log({
      actorUserId: user.id,
      action: `studio.application.${existing.kind}.resubmit`,
      entityType: 'partner_application',
      entityId: id,
      ip: meta.ip,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return this.toDto(updated);
  }

  async claimableArtists(q: string | undefined): Promise<ClaimableArtist[]> {
    const rows = await this.prisma.artist.findMany({
      where: {
        deletedAt: null,
        isClaimable: true,
        members: { none: {} },
        ...(q ? { name: { contains: q, mode: 'insensitive' } } : {}),
      },
      select: { id: true, name: true, _count: { select: { trackArtists: true } } },
      orderBy: { name: 'asc' },
      take: 20,
    });
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      avatarUrl: null,
      trackCount: r._count.trackArtists,
    }));
  }

  async createClaim(
    user: AuthUser,
    body: { artistId: string; message?: string; documentUploadIds: string[] },
    req: FastifyRequest,
  ): Promise<ArtistClaim> {
    const pending = await this.prisma.artistProfileClaim.count({
      where: { userId: user.id, artistId: body.artistId, status: 'pending' },
    });
    if (pending) throw Errors.conflict('CLAIM_EXISTS', "Bu sahifaga da'vo allaqachon yuborilgan");
    const docs = [...new Set(body.documentUploadIds)];
    const claim = await this.prisma.$transaction(async (tx) => {
      await this.claimable(tx, body.artistId);
      for (const d of docs) await this.uploads.requireUploaded(tx, user.id, d, 'document');
      const c = await tx.artistProfileClaim.create({
        data: {
          artistId: body.artistId,
          userId: user.id,
          message: body.message,
          documentAssetIds: docs,
        },
        include: { artist: { select: { name: true } } },
      });
      await this.uploads.attach(tx, docs, { type: 'artist_claim', id: c.id });
      await tx.moderationItem.create({
        data: {
          targetType: 'artist_claim',
          targetId: c.id,
          submittedById: user.id,
          artistId: body.artistId,
        },
      });
      return c;
    });
    const meta = requestMeta(req);
    await this.audit.log({
      actorUserId: user.id,
      action: 'studio.claim.create',
      entityType: 'artist_profile_claim',
      entityId: claim.id,
      meta: { artistId: body.artistId },
      ip: meta.ip,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return {
      id: claim.id,
      artistId: claim.artistId,
      artistName: claim.artist.name,
      status: claim.status,
      createdAt: claim.createdAt.toISOString(),
      decisionNote: null,
    };
  }

  async claims(user: AuthUser): Promise<ArtistClaim[]> {
    const rows = await this.prisma.artistProfileClaim.findMany({
      where: { userId: user.id },
      include: { artist: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return rows.map((c) => ({
      id: c.id,
      artistId: c.artistId,
      artistName: c.artist.name,
      status: c.status,
      createdAt: c.createdAt.toISOString(),
      decisionNote: c.decisionNote,
    }));
  }
}
