import { Injectable } from '@nestjs/common';
import type { AudioQuality } from '@prisma/client';
import {
  AUDIO_QUALITIES,
  type StreamKeyToken,
  type StreamUrl,
  type UploadRequest,
  type UploadTicket,
} from '@zornavo/shared';
import { createHmac, randomUUID } from 'node:crypto';
import { AppConfig } from '../config/app-config.service';
import { Errors } from '../common/errors/app-exception';
import {
  declaredMatchesContent,
  isSniffableMime,
  SNIFF_BYTES,
} from '../common/security/file-sniff';
import { FieldEncryptionService } from '../common/security/field-encryption.service';
import type { AuthUser } from '../common/security/auth-user';
import { PrismaService } from '../prisma/prisma.service';
import { PresaleAccessService } from '../presale/presale-access.service';
import { StreamProtectionService } from '../presale/stream-protection.service';
import { PermissionService } from '../rbac/permission.service';
import { SettingsService } from '../settings/settings.service';
import { EntitlementService } from './entitlement.service';
import { StorageService } from './storage.service';
import { sanitizeFilename, UPLOAD_RULES } from './upload-policy';

@Injectable()
export class MediaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly entitlements: EntitlementService,
    private readonly crypto: FieldEncryptionService,
    private readonly config: AppConfig,
    private readonly permissions: PermissionService,
    private readonly presaleAccess: PresaleAccessService,
    private readonly protection: StreamProtectionService,
    private readonly settings: SettingsService,
  ) {}

  async createUpload(user: AuthUser, body: UploadRequest): Promise<UploadTicket> {
    const rule = UPLOAD_RULES[body.usage];
    if (!rule)
      throw Errors.badRequest('UPLOAD_USAGE_NOT_ALLOWED', "Bu turdagi faylni yuklab bo'lmaydi");
    if (rule.roles.length && !rule.roles.some((r) => user.roles.includes(r)))
      throw Errors.forbidden();
    if (rule.permission && !(await this.permissions.has(user, rule.permission)))
      throw Errors.forbidden();
    const contentType = body.contentType.toLowerCase().split(';')[0].trim();
    if (!rule.contentTypes.includes(contentType)) {
      throw Errors.badRequest('UNSUPPORTED_CONTENT_TYPE', "Fayl turi qo'llab-quvvatlanmaydi", {
        allowed: rule.contentTypes,
      });
    }
    if (body.sizeBytes > rule.maxBytes) {
      throw Errors.badRequest('FILE_TOO_LARGE', 'Fayl hajmi juda katta', {
        maxBytes: rule.maxBytes,
      });
    }
    const id = randomUUID();
    const bucket = rule.private
      ? this.config.get('S3_BUCKET_PRIVATE_LOCAL')
      : this.config.get('S3_BUCKET_UPLOADS');
    const key = `u/${user.id}/${id}/${sanitizeFilename(body.filename)}`;
    const ttl = this.config.get('UPLOAD_URL_TTL_SEC');
    const expiresAt = new Date(Date.now() + ttl * 1000);
    await this.prisma.mediaAsset.create({
      data: {
        id,
        kind: rule.kind,
        usage: body.usage,
        status: 'pending_upload',
        bucket,
        storageKey: key,
        mimeType: contentType,
        sizeBytes: BigInt(body.sizeBytes),
        originalFilename: body.filename?.slice(0, 255),
        uploadedById: user.id,
        uploadExpiresAt: expiresAt,
      },
    });
    const uploadUrl = await this.storage.presignPut(bucket, key, contentType, body.sizeBytes, ttl);
    return {
      assetId: id,
      uploadUrl,
      method: 'PUT',
      headers: { 'Content-Type': contentType, 'Content-Length': String(body.sizeBytes) },
      expiresAt: expiresAt.toISOString(),
    };
  }

  /** Klient yuklashni tugatganini bildiradi. Obyekt hajmi tekshiriladi; haqiqiy turi worker'da. */
  async completeUpload(user: AuthUser, assetId: string) {
    const asset = await this.prisma.mediaAsset.findFirst({
      where: { id: assetId, uploadedById: user.id, deletedAt: null },
    });
    if (!asset) throw Errors.notFound('Fayl topilmadi');
    if (asset.status !== 'pending_upload') return { assetId, status: asset.status };
    const head = await this.storage.head(asset.bucket, asset.storageKey);
    if (!head) throw Errors.badRequest('UPLOAD_NOT_FOUND', 'Fayl hali yuklanmagan');
    if (asset.sizeBytes !== null && BigInt(head.size) !== asset.sizeBytes) {
      await this.prisma.mediaAsset.update({
        where: { id: asset.id },
        data: { status: 'failed', errorMessage: 'size mismatch' },
      });
      throw Errors.badRequest('UPLOAD_SIZE_MISMATCH', 'Fayl hajmi mos emas');
    }
    // Maxfiy hujjatlar (murojaat ilovalari, ariza hujjatlari): haqiqiy turi shu yerda — magic bytes e'lon qilingan
    // Content-Type bilan mos bo'lishi shart (PDF/PNG/JPEG/WebP). Media (audio/video/rasm) — worker'da (magic + ffprobe).
    if (asset.kind === 'document' && isSniffableMime(asset.mimeType)) {
      const head = await this.storage.readHead(asset.bucket, asset.storageKey, SNIFF_BYTES);
      if (!head || !declaredMatchesContent(asset.mimeType, head)) {
        await this.prisma.mediaAsset.update({
          where: { id: asset.id },
          data: { status: 'failed', errorMessage: 'content type mismatch' },
        });
        await this.storage.remove(asset.bucket, asset.storageKey);
        throw Errors.badRequest('UPLOAD_TYPE_MISMATCH', "Fayl turi e'lon qilingan turga mos emas");
      }
    }
    await this.prisma.mediaAsset.update({ where: { id: asset.id }, data: { status: 'uploaded' } });
    return { assetId, status: 'uploaded' as const };
  }

  /** Trek uchun qisqa muddatli imzolangan HLS havolasi (sifat huquqqa qarab). */
  async streamUrl(user: AuthUser, trackId: string, requested?: AudioQuality): Promise<StreamUrl> {
    const track = await this.prisma.track.findFirst({
      where: {
        id: trackId,
        status: 'published',
        deletedAt: null,
        OR: [{ releaseAt: null }, { releaseAt: { lte: new Date() } }],
      },
      select: { audioAssetId: true },
    });
    if (!track?.audioAssetId) throw Errors.notFound('Trek topilmadi');
    const max = await this.entitlements.maxQuality(user.id);
    const variants = await this.prisma.mediaAsset.findMany({
      where: {
        parentId: track.audioAssetId,
        kind: 'audio_stream',
        status: 'ready',
        deletedAt: null,
      },
      select: { storageKey: true, audioQuality: true },
    });
    const allowed = variants
      .filter((v) => v.audioQuality && this.entitlements.allows(max, v.audioQuality))
      .sort(
        (a, b) =>
          AUDIO_QUALITIES.indexOf(b.audioQuality!) - AUDIO_QUALITIES.indexOf(a.audioQuality!),
      );
    if (requested && !this.entitlements.allows(max, requested)) {
      throw Errors.forbidden('Bu sifat Premium uchun', 'QUALITY_NOT_ALLOWED');
    }
    const chosen = (requested && allowed.find((v) => v.audioQuality === requested)) || allowed[0];
    if (!chosen) throw Errors.notFound('Audio hali tayyor emas', 'AUDIO_NOT_READY');
    const ttl = this.config.get('MEDIA_URL_TTL_SEC');
    return {
      url: this.signCdnUrl(chosen.storageKey, ttl),
      quality: chosen.audioQuality!,
      expiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
    };
  }

  /**
   * CDN imzosi: HMAC-SHA256(CDN_SIGNING_SECRET, "<prefix>|<exp>"). Prefix — HLS papkasi (playlist + segmentlar),
   * Cloudflare Worker shu imzoni tekshiradi. `noStore` (presale, premyeradan oldin) — `np=1` belgisi imzoga
   * kiradi; CDN kesh qoidasi shu belgili playlist'larni keshlamaydi (infra/README.md, docs/PRESALE.md).
   */
  /** Yuklangan klipning HLS master havolasi (xodim ko'rigi uchun, reklama va huquq tekshiruvisiz); tayyor emas — `null`. */
  async signVideoMaster(assetId: string | null, ttlSec: number): Promise<string | null> {
    if (!assetId) return null;
    const asset = await this.prisma.mediaAsset.findFirst({
      where: { id: assetId, status: 'ready', deletedAt: null },
      select: { metadata: true },
    });
    const master = (asset?.metadata as { hlsMaster?: string } | null)?.hlsMaster;
    return master ? this.signCdnUrl(master, ttlSec) : null;
  }

  signCdnUrl(storageKey: string, ttlSec: number, opts: { noStore?: boolean } = {}): string {
    const exp = Math.floor(Date.now() / 1000) + ttlSec;
    const prefix = `/${storageKey.replace(/^\//, '').split('/').slice(0, -1).join('/')}/`;
    const signed = opts.noStore ? `${prefix}|${exp}|np` : `${prefix}|${exp}`;
    const sig = createHmac('sha256', this.config.get('CDN_SIGNING_SECRET'))
      .update(signed)
      .digest('base64url');
    const base = this.config.get('CDN_PUBLIC_URL').replace(/\/$/, '');
    const qs = new URLSearchParams({
      exp: String(exp),
      p: prefix,
      ...(opts.noStore ? { np: '1' } : {}),
      sig,
    });
    return `${base}/${storageKey.replace(/^\//, '')}?${qs.toString()}`;
  }

  /**
   * HLS AES-128 kaliti (16 bayt). Qoidalar pleyer bilan bir xil (`PresaleAccessService`):
   * - **preview** (`audio_preview`, presale sahifasi): har kim, lekin faqat preview grant'dagi kalit tokeni bilan;
   * - **to'liq oqim**: kirgan foydalanuvchi; reliz chiqqan bo'lsa — hamma; premyeradan oldin — presale xaridori,
   *   Premium erta kirish oynasi yoki artist jamoasi (aks holda 404 — trek "yo'q");
   * - presale treki (premyeradan oldin) yoki `stream_key_token_mode = all`: `x-zn-key-token` (foydalanuvchi + sessiya +
   *   qurilma + trek, qisqa muddatli), daqiqalik rate limit, anomaliya kuzatuvi;
   * - sifat huquqi (bepul — 128 kbps).
   * Moderator (2FA, `moderation.review`) tekshiruvdagi kontentni tinglay oladi.
   */
  async hlsKey(
    user: AuthUser | undefined,
    keyId: string,
    ctx: { keyToken?: string | null; deviceInstallId?: string | null; ip?: string | null } = {},
  ): Promise<Buffer> {
    const asset = await this.prisma.mediaAsset.findFirst({
      where: {
        encryptionKeyId: keyId,
        kind: { in: ['audio_stream', 'audio_preview'] },
        status: 'ready',
        deletedAt: null,
      },
      select: {
        id: true,
        kind: true,
        audioQuality: true,
        parentId: true,
        encryptionKey: { select: { keyEnc: true, id: true } },
      },
    });
    if (!asset?.encryptionKey || !asset.parentId) throw Errors.notFound();
    const decrypt = () =>
      Buffer.from(
        this.crypto.decrypt(asset.encryptionKey!.keyEnc, asset.encryptionKey!.id),
        'base64',
      );
    // Moderatsiya: tekshiruvdagi (hali chop etilmagan) trek yoki revizya audiosini moderator tinglay olishi kerak —
    // admin oldindan tinglash shu shifrlangan HLS'ni ishlatadi. Faqat `moderation.review` xodimi (2FA yoqqan bo'lsa — tasdiqlangan sessiyada).
    if (
      user &&
      (user.mfa || !user.mfaEnabled) &&
      (await this.permissions.has(user, 'moderation.review'))
    )
      return decrypt();

    const device = ctx.deviceInstallId ?? null;
    if (asset.kind === 'audio_preview') {
      const presale = await this.prisma.presale.findFirst({
        where: { previewAssetId: asset.id, status: { in: ['approved', 'live', 'ended'] } },
        select: { id: true },
      });
      if (!presale) throw Errors.notFound();
      const resource = `p:${asset.id}`;
      const sub = user
        ? (this.protection.verify(
            ctx.keyToken,
            { sub: user.id, sid: user.sessionId, device },
            resource,
          ),
          user.id)
        : this.protection.verifyAnonymous(ctx.keyToken, resource, device);
      await this.protection.rateLimit(sub, resource, ctx.ip ?? null);
      return decrypt();
    }

    const track = await this.prisma.track.findFirst({
      where: {
        audioAssetId: asset.parentId,
        deletedAt: null,
        status: { in: ['published', 'scheduled'] },
      },
      select: { id: true },
    });
    if (!user) user = await this.tokenUser(ctx.keyToken, track ? `t:${track.id}` : null, device);
    if (!user) throw Errors.unauthorized();
    if (!track) throw Errors.notFound();
    const gate = await this.presaleAccess.gate(track.id);
    if (!gate) throw Errors.notFound();
    if (!gate.released) {
      const premium = await this.entitlements.isPremium(user.id);
      if (!(await this.presaleAccess.access(user.id, gate, premium))) throw Errors.notFound();
    }
    const tokenRequired =
      this.presaleAccess.isProtected(gate) ||
      (await this.settings.get('stream_key_token_mode')) === 'all';
    if (tokenRequired) {
      const resource = `t:${track.id}`;
      this.protection.verify(ctx.keyToken, { sub: user.id, sid: user.sessionId, device }, resource);
      await this.protection.rateLimit(user.id, resource, ctx.ip ?? null);
      if (this.presaleAccess.isProtected(gate))
        await this.protection.observe(user.id, device, ctx.ip ?? null);
    }
    const max = await this.entitlements.maxQuality(user.id);
    if (asset.audioQuality && !this.entitlements.allows(max, asset.audioQuality))
      throw Errors.forbidden('Bu sifat Premium uchun', 'QUALITY_NOT_ALLOWED');
    return decrypt();
  }

  /**
   * Native pleyer (mobil): kalit so'roviga bearer qo'shib bo'lmaydi, shuning uchun qurilmaga bog'langan kalit tokeni
   * autentifikatsiya vazifasini bajaradi — imzo, muddat, resurs (shu trek), qurilma (X-Device-Id majburiy va mos) va
   * sessiya hali faol ekanligi tekshiriladi. Huquq (xaridor/premium/jamoa) keyin odatdagidek tekshiriladi.
   */
  private async tokenUser(
    token: string | null | undefined,
    resource: string | null,
    device: string | null,
  ): Promise<AuthUser | undefined> {
    const peek = this.protection.peek(token);
    if (!peek || !resource || peek.sid === 'anon' || !peek.device || peek.device !== device)
      return undefined;
    this.protection.verify(token, { sub: peek.sub, sid: peek.sid, device }, resource);
    const session = await this.prisma.session.findFirst({
      where: { id: peek.sid, userId: peek.sub, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true },
    });
    if (!session) return undefined;
    return {
      id: peek.sub,
      sessionId: peek.sid,
      roles: [],
      mfa: false,
      mfaEnabled: false,
      via: 'bearer',
    };
  }

  /** `POST /media/key-token/:trackId`: huquq qayta tekshiriladi, presale'da qurilma heartbeat'i, yangi token. */
  async refreshKeyToken(
    user: AuthUser,
    trackId: string,
    ctx: { deviceInstallId: string | null },
  ): Promise<StreamKeyToken> {
    const gate = await this.presaleAccess.gate(trackId);
    if (!gate) throw Errors.notFound('Trek topilmadi');
    if (
      !gate.released &&
      !(await this.presaleAccess.access(user.id, gate, await this.entitlements.isPremium(user.id)))
    )
      throw Errors.notFound('Trek topilmadi');
    if (this.presaleAccess.isProtected(gate))
      await this.protection.touchDevice(
        user.id,
        `presale:${gate.presale!.id}`,
        ctx.deviceInstallId ?? user.sessionId,
      );
    return this.protection.issue(
      { sub: user.id, sid: user.sessionId, device: ctx.deviceInstallId },
      `t:${trackId}`,
    );
  }
}
