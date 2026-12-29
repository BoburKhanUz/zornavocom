import { Inject, Injectable } from '@nestjs/common';
import type { ContractAudience } from '@prisma/client';
import type { ContractDetail, ContractSignatureInfo } from '@zornavo/shared';
import type { FastifyRequest } from 'fastify';
import type Redis from 'ioredis';
import { isIP } from 'node:net';
import { createHash } from 'node:crypto';
import { AuditService } from '../../audit/audit.service';
import { OtpService } from '../../auth/otp.service';
import { AppConfig } from '../../config/app-config.service';
import { Errors } from '../../common/errors/app-exception';
import { requestMeta } from '../../common/http/request-meta';
import type { AuthUser } from '../../common/security/auth-user';
import { maskPhone } from '../../common/security/mask.util';
import { pickVersions } from '../../legal/legal-versions';
import { PrismaService } from '../../prisma/prisma.service';
import { REDIS } from '../../redis/redis.module';
import { StudioQueueService } from '../common/studio-queue.service';
import { StudioStorageService } from '../common/studio-storage.service';

export interface ContractParty {
  audience: Extract<ContractAudience, 'artist' | 'label'>;
  artistId: string | null;
  labelId: string | null;
}

interface SignIntent {
  versionId: string;
  locale: string;
  textSha256: string;
  artistId: string | null;
  labelId: string | null;
}

const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
const LOCALES = ['uz-Latn', 'uz-Cyrl', 'ru', 'en'];

/**
 * Shartnomalar: amaldagi (published) versiyalar, matn (foydalanuvchi tilida), imzolash: "roziman" + SMS OTP
 * (`contract_sign` maqsadi, foydalanuvchiga va aniq versiyaga bog'langan). Imzo yozuvi o'zgarmaydi (DB trigger):
 * matn xeshi, IP, UA, OTP id, telefon. PDF — `documents` navbati orqali worker yaratadi (maxfiy bucket).
 * Admin qarshi imzosi (countersign) — admin panel vazifasi.
 */
@Injectable()
export class StudioContractsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly otp: OtpService,
    private readonly queue: StudioQueueService,
    private readonly storage: StudioStorageService,
    private readonly audit: AuditService,
    private readonly config: AppConfig,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  private intentKey(userId: string) {
    return `studio:contract-sign:${userId}`;
  }

  private async userLocale(userId: string): Promise<string> {
    const u = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { locale: true },
    });
    return LOCALES.includes(u.locale) ? u.locale : 'uz-Latn';
  }

  private partyWhere(party: ContractParty) {
    return party.audience === 'artist' ? { artistId: party.artistId } : { labelId: party.labelId };
  }

  /**
   * Ko'rinadigan (amaldagi) imzolar. Artist tomoni: faqat sahifaning hozirgi a'zolari imzolari — sahifa boshqa odamga
   * o'tsa, u oldingi egasining shartnomasi va PDF'ini ko'rmaydi va o'zi imzolaydi. Eski imzo yozuvi o'zgarmaydi.
   */
  private async signatureWhere(party: ContractParty) {
    if (party.audience !== 'artist') return this.partyWhere(party);
    const members = await this.prisma.artistMember.findMany({
      where: { artistId: party.artistId! },
      select: { userId: true },
    });
    return { ...this.partyWhere(party), signerUserId: { in: members.map((m) => m.userId) } };
  }

  private async currentVersions(audience: ContractAudience) {
    const templates = await this.prisma.contractTemplate.findMany({
      where: { audience, isActive: true },
      // Kuchga kirgan versiya (13²-modda: yangi versiya e'lon qilingandan kamida 30 kun keyin kuchga kiradi).
      include: {
        versions: {
          where: {
            status: 'published',
            OR: [{ effectiveAt: null }, { effectiveAt: { lte: new Date() } }],
          },
          orderBy: { version: 'desc' },
          take: 1,
          include: { texts: true },
        },
      },
      orderBy: { code: 'asc' },
    });
    return templates
      .filter((t) => t.versions.length)
      .map((t) => ({ template: t, version: t.versions[0] }));
  }

  private pickText(texts: { locale: string; body: string; sha256: string }[], locale: string) {
    return (
      texts.find((t) => t.locale === locale) ??
      texts.find((t) => t.locale === 'uz-Latn') ??
      texts[0] ??
      null
    );
  }

  async list(
    user: AuthUser,
    party: ContractParty,
    localeOverride?: string,
  ): Promise<ContractDetail[]> {
    const locale = localeOverride ?? (await this.userLocale(user.id));
    const current = await this.currentVersions(party.audience);
    const sigs = await this.prisma.contractSignature.findMany({
      where: {
        ...(await this.signatureWhere(party)),
        revokedAt: null,
        version: { templateId: { in: current.map((c) => c.template.id) } },
      },
      include: { version: { select: { templateId: true, version: true } } },
      orderBy: { signedAt: 'desc' },
    });
    return current.map(({ template, version }) => {
      const text = this.pickText(version.texts, locale);
      const sig = sigs.find((s) => s.versionId === version.id);
      const older = sigs.find(
        (s) => s.version.templateId === template.id && s.version.version < version.version,
      );
      const title =
        (template.titleI18n as Record<string, string>)[locale] ??
        (template.titleI18n as Record<string, string>)['uz-Latn'] ??
        template.code;
      const status: ContractDetail['status'] = sig
        ? 'signed'
        : older && !version.requiresResign
          ? 'signed'
          : 'pending';
      return {
        id: version.id,
        templateCode: template.code,
        title,
        version: version.version,
        status,
        signedAt:
          (sig ?? (status === 'signed' ? older : undefined))?.signedAt.toISOString() ?? null,
        textHash: sig?.textSha256 ?? text?.sha256 ?? null,
        body: text?.body ?? '',
      };
    });
  }

  private async loadVersion(versionId: string, party: ContractParty) {
    const v = await this.prisma.contractVersion.findFirst({
      where: {
        id: versionId,
        status: 'published',
        template: { audience: party.audience, isActive: true },
      },
      include: { texts: true, template: true },
    });
    if (!v) throw Errors.notFound('Shartnoma topilmadi');
    // Faqat hozir kuchda bo'lgan versiyani imzolash mumkin: kelajakda kuchga kiradigan (upcoming) yoki o'rniga
    // yangisi kirgan, lekin hali `retired` bo'lmagan eski versiya — yo'q (imzo noto'g'ri versiyaga bog'lanmasin).
    const siblings = await this.prisma.contractVersion.findMany({
      where: { templateId: v.templateId, status: { in: ['published', 'retired'] } },
      select: { id: true, version: true, status: true, publishedAt: true, effectiveAt: true },
    });
    if (pickVersions(siblings).current?.id !== v.id) {
      throw Errors.conflict(
        'CONTRACT_VERSION_NOT_CURRENT',
        'Bu versiya hozir kuchda emas — amaldagi versiyani imzolang',
      );
    }
    return v;
  }

  async get(user: AuthUser, versionId: string, party: ContractParty): Promise<ContractDetail> {
    await this.loadVersion(versionId, party);
    const all = await this.list(user, party);
    const found = all.find((c) => c.id === versionId);
    if (!found) throw Errors.notFound('Shartnoma topilmadi');
    return found;
  }

  async startSign(
    user: AuthUser,
    versionId: string,
    party: ContractParty,
    locale: string | undefined,
    req: FastifyRequest,
  ) {
    const v = await this.loadVersion(versionId, party);
    const already = await this.prisma.contractSignature.count({
      where: { versionId, ...(await this.signatureWhere(party)), revokedAt: null },
    });
    if (already)
      throw Errors.conflict('CONTRACT_ALREADY_SIGNED', 'Shartnoma allaqachon imzolangan');
    const text = this.pickText(v.texts, locale ?? (await this.userLocale(user.id)));
    if (!text) throw Errors.notFound('Shartnoma matni topilmadi');
    if (sha256(text.body) !== text.sha256)
      throw Errors.serviceUnavailable(
        'CONTRACT_TEXT_INTEGRITY',
        'Shartnoma matni yaxlitligi buzilgan',
      );
    const u = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { phone: true },
    });
    if (!u.phone) throw Errors.badRequest('NO_PHONE', "Akkauntga telefon raqam bog'lanmagan");
    const sent = await this.otp.request(u.phone, 'contract_sign', requestMeta(req), {
      userId: user.id,
    });
    const intent: SignIntent = {
      versionId,
      locale: text.locale,
      textSha256: text.sha256,
      artistId: party.artistId,
      labelId: party.labelId,
    };
    await this.redis.set(this.intentKey(user.id), JSON.stringify(intent), 'EX', sent.expiresInSec);
    return {
      sent: true as const,
      expiresInSec: sent.expiresInSec,
      phoneMasked: maskPhone(u.phone),
    };
  }

  async confirmSign(
    user: AuthUser,
    versionId: string,
    party: ContractParty,
    code: string,
    req: FastifyRequest,
  ): Promise<ContractDetail> {
    const raw = await this.redis.get(this.intentKey(user.id));
    const intent = raw ? (JSON.parse(raw) as SignIntent) : null;
    if (
      !intent ||
      intent.versionId !== versionId ||
      intent.artistId !== party.artistId ||
      intent.labelId !== party.labelId
    ) {
      throw Errors.badRequest('SIGN_NOT_STARTED', "Avval imzolashni boshlang (SMS kod so'rang)");
    }
    const v = await this.loadVersion(versionId, party);
    const text = v.texts.find((t) => t.locale === intent.locale);
    if (!text || text.sha256 !== intent.textSha256)
      throw Errors.conflict(
        'CONTRACT_TEXT_CHANGED',
        "Shartnoma matni o'zgargan — qaytadan boshlang",
      );
    const u = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { phone: true },
    });
    if (!u.phone) throw Errors.badRequest('NO_PHONE', "Akkauntga telefon raqam bog'lanmagan");
    const otpCodeId = await this.otp.verify(u.phone, 'contract_sign', code, { userId: user.id });
    const meta = requestMeta(req);
    const signed = await this.signatureWhere(party);
    const sig = await this.prisma.$transaction(async (tx) => {
      if (
        await tx.contractSignature.count({
          where: { versionId, ...signed, revokedAt: null },
        })
      ) {
        throw Errors.conflict('CONTRACT_ALREADY_SIGNED', 'Shartnoma allaqachon imzolangan');
      }
      const created = await tx.contractSignature.create({
        data: {
          versionId,
          signerUserId: user.id,
          artistId: party.artistId,
          labelId: party.labelId,
          method: 'sms_otp',
          locale: text.locale,
          textSha256: text.sha256,
          ip: meta.ip && isIP(meta.ip) ? meta.ip : '0.0.0.0',
          userAgent: (meta.userAgent ?? 'unknown').slice(0, 512),
          otpCodeId,
          signerPhone: u.phone,
        },
      });
      // Shu shablonning oldingi versiyalari imzolari almashtirildi.
      await tx.contractSignature.updateMany({
        where: {
          ...this.partyWhere(party),
          id: { not: created.id },
          supersededAt: null,
          revokedAt: null,
          version: { templateId: v.templateId },
        },
        data: { supersededAt: new Date() },
      });
      return created;
    });
    await this.redis.del(this.intentKey(user.id));
    await this.queue.documents(
      { type: 'contract-pdf', signatureId: sig.id },
      `contract-pdf-${sig.id}`,
    );
    await this.audit.log({
      actorUserId: user.id,
      action: 'studio.contract.sign',
      entityType: 'contract_signature',
      entityId: sig.id,
      meta: {
        versionId,
        template: v.template.code,
        version: v.version,
        textSha256: text.sha256,
        artistId: party.artistId,
        labelId: party.labelId,
      },
      ip: meta.ip,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return this.get(user, versionId, party);
  }

  async signatures(party: ContractParty): Promise<ContractSignatureInfo[]> {
    const rows = await this.prisma.contractSignature.findMany({
      where: await this.signatureWhere(party),
      include: { version: { include: { template: { select: { code: true } } } } },
      orderBy: { signedAt: 'desc' },
      take: 100,
    });
    return rows.map((s) => ({
      id: s.id,
      versionId: s.versionId,
      templateCode: s.version.template.code,
      version: s.version.version,
      signedAt: s.signedAt.toISOString(),
      textSha256: s.textSha256,
      method: s.method,
      pdfReady: Boolean(s.pdfStorageKey),
    }));
  }

  async pdfUrl(party: ContractParty, signatureId: string) {
    const s = await this.prisma.contractSignature.findFirst({
      where: { id: signatureId, ...(await this.signatureWhere(party)) },
    });
    if (!s) throw Errors.notFound('Imzo topilmadi');
    if (!s.pdfStorageKey) throw Errors.conflict('PDF_NOT_READY', 'PDF hali tayyor emas');
    const ttl = this.config.get('MEDIA_URL_TTL_SEC');
    return {
      url: await this.storage.presignGet(
        this.config.get('S3_BUCKET_PRIVATE_LOCAL'),
        s.pdfStorageKey,
        ttl,
        `zornavo-contract-${s.id}.pdf`,
      ),
      expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
    };
  }
}
