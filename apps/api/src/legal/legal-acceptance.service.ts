import { Injectable, Logger } from '@nestjs/common';
import {
  LEGAL_ACCEPTANCE_CODES,
  legalDocByCode,
  type LegalAcceptanceStatus,
  type Locale,
} from '@zornavo/shared';
import { isIP } from 'node:net';
import { PrismaService } from '../prisma/prisma.service';
import { asLocale, pickLocalizedText } from './legal-text';
import { pickVersions } from './legal-versions';

type AcceptanceCode = (typeof LEGAL_ACCEPTANCE_CODES)[number];
export interface AcceptanceMeta {
  ip?: string | null;
  userAgent?: string | null;
}

/**
 * Oferta va maxfiylik siyosatini qabul qilish (`user_terms_acceptances`): ro'yxatdan o'tishda joriy versiyalar
 * avtomatik yoziladi (shakldagi "davom etish orqali rozilik bildirasiz"), yangi versiya kuchga kirgach —
 * foydalanuvchi bannerdagi "Roziman" orqali. Yozuv o'zgarmaydi (DB trigger).
 */
@Injectable()
export class LegalAcceptanceService {
  private readonly logger = new Logger(LegalAcceptanceService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Kod → kuchdagi versiya (matnlari bilan). */
  async currentVersions(codes: readonly string[] = LEGAL_ACCEPTANCE_CODES, now = new Date()) {
    const templates = await this.prisma.contractTemplate.findMany({
      where: { code: { in: [...codes] }, isActive: true },
      include: {
        versions: {
          where: { status: 'published' },
          include: { texts: { select: { locale: true, body: true, sha256: true } } },
        },
      },
    });
    type Version = (typeof templates)[number]['versions'][number];
    const out = new Map<string, Version>();
    for (const t of templates) {
      const { current } = pickVersions(t.versions, now);
      if (current) out.set(t.code, current);
    }
    return out;
  }

  async status(userId: string): Promise<LegalAcceptanceStatus> {
    const current = await this.currentVersions();
    const rows = await this.prisma.userTermsAcceptance.findMany({
      where: { userId, code: { in: [...LEGAL_ACCEPTANCE_CODES] } },
      orderBy: { version: 'desc' },
      select: { code: true, version: true, versionId: true, acceptedAt: true },
    });
    const items = LEGAL_ACCEPTANCE_CODES.map((code) => {
      const cur = current.get(code);
      const last = rows.find((r) => r.code === code);
      const acceptedCurrent = cur ? rows.some((r) => r.versionId === cur.id) : true;
      return {
        code,
        slug: legalDocByCode(code)!.slug,
        currentVersion: cur?.version ?? 0,
        acceptedVersion: last?.version ?? null,
        acceptedAt: last?.acceptedAt.toISOString() ?? null,
        required: Boolean(cur) && !acceptedCurrent,
      };
    });
    return { items, needsAcceptance: items.some((i) => i.required) };
  }

  /** Joriy versiyalarni qabul qilish (idempotent: bir versiya — bitta yozuv). */
  async accept(
    userId: string,
    codes: readonly AcceptanceCode[] | undefined,
    source: 'registration' | 'banner' | 'settings',
    meta: AcceptanceMeta,
    localeHint?: string,
  ): Promise<number> {
    const list = codes?.length ? codes : LEGAL_ACCEPTANCE_CODES;
    const current = await this.currentVersions(list);
    if (!current.size) return 0;
    const locale: Locale =
      asLocale(localeHint) ??
      asLocale(
        (await this.prisma.user.findUnique({ where: { id: userId }, select: { locale: true } }))
          ?.locale,
      ) ??
      'uz-Latn';
    const ip = meta.ip && isIP(meta.ip) ? meta.ip : null;
    const res = await this.prisma.userTermsAcceptance.createMany({
      data: [...current.entries()].map(([code, v]) => {
        const picked = pickLocalizedText(v.texts, locale);
        return {
          userId,
          versionId: v.id,
          code,
          version: v.version,
          locale: picked?.locale ?? locale,
          // Ko'rsatilgan matnning xeshi; transliteratsiya qilingan bo'lsa — manba (uz-Latn) matn xeshi.
          textSha256: picked?.text.sha256 ?? null,
          source,
          ip,
          userAgent: meta.userAgent?.slice(0, 512) ?? null,
        };
      }),
      skipDuplicates: true,
    });
    return res.count;
  }

  /** Akkauntni admin ochgan (artistga biriktirish): rozilik egasining birinchi kirishida yoziladi. */
  async recordFirstLogin(userId: string, meta: AcceptanceMeta, locale?: string): Promise<void> {
    if (await this.prisma.userTermsAcceptance.count({ where: { userId } })) return;
    await this.recordRegistration(userId, meta, locale);
  }

  /** Ro'yxatdan o'tish: xato ro'yxatdan o'tishni buzmaydi (log). */
  async recordRegistration(userId: string, meta: AcceptanceMeta, locale?: string): Promise<void> {
    try {
      await this.accept(userId, undefined, 'registration', meta, locale);
    } catch (err) {
      this.logger.error({ err, userId }, "ro'yxatdan o'tishda shartlarni qabul qilish yozilmadi");
    }
  }
}
