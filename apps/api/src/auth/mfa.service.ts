import { Injectable } from '@nestjs/common';
import { brand } from '@zornavo/brand';
import { authenticator } from 'otplib';
import { Errors } from '../common/errors/app-exception';
import { FieldEncryptionService } from '../common/security/field-encryption.service';
import { randomBytes } from 'node:crypto';
import { safeEqual, sha256Hex } from '../common/security/crypto.util';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';

authenticator.options = { step: 30, window: 1, digits: 6 };

/**
 * Yangi TOTP omili uchun `otpauth://` URI. Issuer — brendning ko'rinadigan nomi (`brand.name`, "ZoʻrNavo"):
 * autentifikator ilovasida shu nom chiqadi. Label (`issuer:akkaunt`) va `issuer` parametri percent-encode qilinadi
 * (ʻ U+02BB → `%CA%BB`). Issuer sirning bir qismi emas — oldingi yozuvlar (masalan, "Zornavo") ishlashda davom etadi.
 */
export function totpKeyUri(accountLabel: string, secret: string): string {
  return authenticator.keyuri(accountLabel, brand.name, secret);
}

/**
 * TOTP 2FA. Secret AES-256-GCM bilan shifrlangan (AAD = factor id), zaxira kodlar sha256 xesh, bir martalik.
 * Bir xil TOTP qadamini qayta ishlatish taqiqlangan (lastUsedStep).
 */
@Injectable()
export class MfaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: FieldEncryptionService,
    private readonly settings: SettingsService,
  ) {}

  async startTotpSetup(userId: string, accountLabel: string) {
    // Tasdiqlanmagan eski urinishlarni tozalaymiz.
    await this.prisma.mfaFactor.deleteMany({ where: { userId, type: 'totp', verifiedAt: null } });
    const secret = authenticator.generateSecret(20);
    const factor = await this.prisma.mfaFactor.create({
      data: { userId, type: 'totp', label: 'Authenticator' },
    });
    await this.prisma.mfaFactor.update({
      where: { id: factor.id },
      data: { secretEnc: this.crypto.encrypt(secret, factor.id) },
    });
    return { factorId: factor.id, secret, otpauthUrl: totpKeyUri(accountLabel, secret) };
  }

  /**
   * Yangi TOTP omilini tasdiqlaydi. Eski tasdiqlangan omil(lar) faqat `replaceExisting` bo'lsa o'chiriladi —
   * chaqiruvchi (AuthService) buni faqat 2FA tasdiqlangan + step-up qilingan sessiyada beradi.
   * `replaceExisting` berilmagan va tasdiqlangan omil mavjud bo'lsa — rad (birinchi factor faqat bir marta).
   */
  async confirmTotpSetup(
    userId: string,
    code: string,
    opts: { replaceExisting: boolean },
  ): Promise<string[]> {
    const factor = await this.prisma.mfaFactor.findFirst({
      where: { userId, type: 'totp', verifiedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    if (!factor?.secretEnc)
      throw Errors.badRequest('MFA_SETUP_NOT_STARTED', '2FA sozlash boshlanmagan');
    const step = this.matchStep(this.crypto.decrypt(factor.secretEnc, factor.id), code);
    if (step === null) throw Errors.badRequest('MFA_INVALID_CODE', "Kod noto'g'ri");
    const count = await this.settings.get('mfa_recovery_code_count');
    const codes = await this.prisma.$transaction(async (tx) => {
      if (opts.replaceExisting) {
        await tx.mfaFactor.deleteMany({
          where: { userId, verifiedAt: { not: null }, id: { not: factor.id } },
        });
      } else if ((await tx.mfaFactor.count({ where: { userId, verifiedAt: { not: null } } })) > 0) {
        throw Errors.forbidden('2FA allaqachon yoqilgan', 'MFA_ALREADY_ENABLED');
      }
      await tx.mfaFactor.update({
        where: { id: factor.id },
        data: { verifiedAt: new Date(), lastUsedAt: new Date(), lastUsedStep: BigInt(step) },
      });
      await tx.user.update({ where: { id: userId }, data: { mfaEnabled: true } });
      return this.replaceRecoveryCodes(tx, userId, count);
    });
    return codes;
  }

  /** TOTP yoki zaxira kod bilan tasdiqlash. */
  async verify(userId: string, code: string): Promise<'totp' | 'recovery'> {
    const normalized = code.replace(/\s/g, '');
    if (/^\d{6}$/.test(normalized)) {
      const factors = await this.prisma.mfaFactor.findMany({
        where: { userId, type: 'totp', verifiedAt: { not: null } },
      });
      for (const f of factors) {
        if (!f.secretEnc) continue;
        const step = this.matchStep(this.crypto.decrypt(f.secretEnc, f.id), normalized);
        if (step === null) continue;
        // Qadamni atomar band qilamiz (replay'ga qarshi).
        const res = await this.prisma.mfaFactor.updateMany({
          where: { id: f.id, OR: [{ lastUsedStep: null }, { lastUsedStep: { lt: BigInt(step) } }] },
          data: { lastUsedStep: BigInt(step), lastUsedAt: new Date() },
        });
        if (res.count === 1) return 'totp';
      }
      throw Errors.badRequest('MFA_INVALID_CODE', "Kod noto'g'ri");
    }
    const hash = this.hashRecovery(normalized);
    const res = await this.prisma.mfaRecoveryCode.updateMany({
      where: { userId, codeHash: hash, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (res.count === 1) return 'recovery';
    throw Errors.badRequest('MFA_INVALID_CODE', "Kod noto'g'ri");
  }

  async hasVerifiedFactor(userId: string): Promise<boolean> {
    return (
      (await this.prisma.mfaFactor.count({ where: { userId, verifiedAt: { not: null } } })) > 0
    );
  }

  async regenerateRecoveryCodes(userId: string): Promise<string[]> {
    const count = await this.settings.get('mfa_recovery_code_count');
    return this.prisma.$transaction((tx) => this.replaceRecoveryCodes(tx, userId, count));
  }

  /** Zaxira kodlar holati (kodlarning o'zi hech qachon qaytarilmaydi — faqat xesh saqlanadi). */
  async recoveryStatus(
    userId: string,
  ): Promise<{ mfaEnabled: boolean; remaining: number; total: number; generatedAt: Date | null }> {
    const [enabled, total, remaining, first] = await Promise.all([
      this.hasVerifiedFactor(userId),
      this.prisma.mfaRecoveryCode.count({ where: { userId } }),
      this.prisma.mfaRecoveryCode.count({ where: { userId, usedAt: null } }),
      this.prisma.mfaRecoveryCode.findFirst({
        where: { userId },
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true },
      }),
    ]);
    return {
      mfaEnabled: enabled,
      remaining: enabled ? remaining : 0,
      total: enabled ? total : 0,
      generatedAt: enabled ? (first?.createdAt ?? null) : null,
    };
  }

  async disable(userId: string): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.mfaFactor.deleteMany({ where: { userId } }),
      this.prisma.mfaRecoveryCode.deleteMany({ where: { userId } }),
      this.prisma.user.update({ where: { id: userId }, data: { mfaEnabled: false } }),
    ]);
  }

  private matchStep(secret: string, code: string): number | null {
    const step = 30;
    const now = Math.floor(Date.now() / 1000 / step);
    for (const delta of [0, -1, 1]) {
      const counter = now + delta;
      // otplib: belgilangan vaqt uchun token
      const expected = authenticator
        .clone({ epoch: counter * step * 1000, window: 0 })
        .generate(secret);
      if (safeEqual(expected, code)) return counter;
    }
    return null;
  }

  private hashRecovery(code: string): string {
    return sha256Hex(`zv-recovery:${code.toLowerCase().replace(/[^a-z0-9]/g, '')}`);
  }

  private async replaceRecoveryCodes(
    tx: Pick<PrismaService, 'mfaRecoveryCode'>,
    userId: string,
    count: number,
  ): Promise<string[]> {
    await tx.mfaRecoveryCode.deleteMany({ where: { userId } });
    const codes = new Set<string>();
    while (codes.size < count) codes.add(recoveryCode());
    const list = [...codes];
    await tx.mfaRecoveryCode.createMany({
      data: list.map((c) => ({ userId, codeHash: this.hashRecovery(c) })),
    });
    return list;
  }
}

/** `abcd-2345`: 8 belgi, chalkash belgilarsiz (0/o, 1/l/i yo'q) alfavitdan, kriptografik tasodifiy (~41 bit). */
const RECOVERY_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
export function recoveryCode(): string {
  const bytes = randomBytes(16);
  let out = '';
  // Rad etish usuli (modulo og'ishsiz): 31 belgi → 248 dan katta baytlar tashlanadi.
  for (const b of bytes) {
    if (out.length === 8) break;
    if (b < 248) out += RECOVERY_ALPHABET[b % 31];
  }
  if (out.length < 8) return recoveryCode();
  return `${out.slice(0, 4)}-${out.slice(4)}`;
}
