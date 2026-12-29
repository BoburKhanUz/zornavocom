import { Injectable, Logger } from '@nestjs/common';
import type { OtpPurpose } from '@prisma/client';
import { AppConfig } from '../config/app-config.service';
import { Errors } from '../common/errors/app-exception';
import { hmacSha256Hex, randomDigits, safeEqual } from '../common/security/crypto.util';
import { maskPhone } from '../common/security/mask.util';
import type { RequestMeta } from '../common/http/request-meta';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { SmsService } from '../sms/sms.service';
import { TelegramOtpSender } from '../telegram/telegram-otp-sender.service';
import { RateLimiterService } from './rate-limiter.service';
import { TurnstileService } from './turnstile.service';

const LOCK_WINDOW_SEC = 86_400;

/**
 * SMS bir martalik kodlar.
 * - Kod: 6 xonali kriptografik tasodifiy; bazada HMAC-SHA256(OTP_SECRET, telefon:maqsad:kod), 5 daqiqa.
 * - Cheklovlar: telefon (1/daqiqa, 5/soat, 10/kun), IP (20/soat), qurilma (5/soat) — `otp_limits` sozlamasidan.
 * - Turnstile: `otp_captcha_mode` = always yoki auto (IP chegarasidan oshganda).
 * - 5 marta xato kod → kod bekor + telefon eksponensial bloklanadi (2^n daqiqa, max 24 soat).
 * - Javoblar foydalanuvchi mavjudligini oshkor qilmaydi.
 */
@Injectable()
export class OtpService {
  private readonly logger = new Logger(OtpService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sms: SmsService,
    private readonly settings: SettingsService,
    private readonly limiter: RateLimiterService,
    private readonly turnstile: TurnstileService,
    private readonly config: AppConfig,
    private readonly telegram: TelegramOtpSender,
  ) {}

  hashCode(target: string, purpose: OtpPurpose, code: string): string {
    return hmacSha256Hex(this.config.get('OTP_SECRET'), `${target}:${purpose}:${code}`);
  }

  async request(
    phone: string,
    purpose: OtpPurpose,
    meta: Omit<RequestMeta, 'requestId'>,
    opts: {
      captchaToken?: string;
      userId?: string;
      /** `artist_link`: so'rovchi — 2FA'li xodim, captcha so'ralmaydi; telefon cheklovlari o'z kuchida. */
      artistName?: string;
    } = {},
  ): Promise<{ retryAfterSec: number; expiresInSec: number }> {
    const prefixes = await this.settings.get('otp_allowed_phone_prefixes');
    if (!prefixes.some((p) => phone.startsWith(p))) {
      throw Errors.badRequest('PHONE_NOT_ALLOWED', "Bu raqamga SMS yuborib bo'lmaydi");
    }

    const locked = await this.lockRemaining(phone);
    if (locked > 0)
      throw Errors.tooManyRequests(
        locked,
        'OTP_LOCKED',
        "Juda ko'p noto'g'ri urinish. Keyinroq qayta urinib ko'ring",
      );

    const limits = await this.settings.get('otp_limits');

    // Bloklangan qurilma (firibgarlik) — qaysi akkauntda bo'lmasin, shu o'rnatish ID'siga SMS yuborilmaydi.
    if (
      meta.deviceInstallId &&
      (await this.prisma.device.count({
        where: { installId: meta.deviceInstallId, blockedAt: { not: null } },
      })) > 0
    ) {
      throw Errors.forbidden('Bu qurilma bloklangan', 'DEVICE_BLOCKED');
    }

    // Captcha: IP bo'yicha joriy soatdagi so'rovlar soniga qarab.
    const captchaMode = await this.settings.get('otp_captcha_mode');
    if (captchaMode !== 'off' && this.turnstile.enabled && purpose !== 'artist_link') {
      const ipCount = meta.ip ? await this.limiter.peek(`otp:ip:${meta.ip}`, 3600) : 0;
      const threshold = await this.settings.get('otp_captcha_ip_threshold');
      const required = captchaMode === 'always' || ipCount >= threshold;
      if (required && !(await this.turnstile.verify(opts.captchaToken, meta.ip))) {
        throw Errors.badRequest('CAPTCHA_REQUIRED', 'Robot emasligingizni tasdiqlang');
      }
    }

    const checks: [string, number, number][] = [
      [`otp:phone:${phone}`, limits.perPhonePerMinute, 60],
      [`otp:phone:${phone}`, limits.perPhonePerHour, 3600],
      [`otp:phone:${phone}`, limits.perPhonePerDay, 86_400],
    ];
    if (meta.ip) checks.push([`otp:ip:${meta.ip}`, limits.perIpPerHour, 3600]);
    // X-Device-Id yo'q bo'lsa qurilma "noma'lum": qurilma cheklovi o'rniga faqat telefon va IP cheklovlari
    // (yuqorida, har doim) ishlaydi; blok esa sessiya yaratishda tekshiriladi (DEVICE_ID_REQUIRED).
    if (meta.deviceInstallId)
      checks.push([`otp:dev:${meta.deviceInstallId}`, limits.perDevicePerHour, 3600]);

    for (const [key, limit, window] of checks) {
      const r = await this.limiter.hit(key, limit, window);
      if (!r.allowed) {
        this.logger.warn(
          { phone: maskPhone(phone), ip: meta.ip, key: key.split(':')[1], window },
          'OTP cheklovi',
        );
        throw Errors.tooManyRequests(r.retryAfterSec);
      }
    }

    // Oldingi faol kodlarni bekor qilamiz — faqat oxirgisi amal qiladi.
    await this.prisma.otpCode.updateMany({
      where: { target: phone, purpose, consumedAt: null, expiresAt: { gt: new Date() } },
      data: { consumedAt: new Date() },
    });

    const code = randomDigits(6);
    const otp = await this.prisma.otpCode.create({
      data: {
        target: phone,
        purpose,
        userId: opts.userId,
        codeHash: this.hashCode(phone, purpose, code),
        expiresAt: new Date(Date.now() + limits.ttlSeconds * 1000),
        maxAttempts: limits.maxAttempts,
        ip: meta.ip,
        userAgent: meta.userAgent,
        deviceInstallId: meta.deviceInstallId,
      },
    });

    // Kirish va artistni biriktirish kodi avval Telegram botga (raqamini botda tasdiqlaganlarga); bo'lmasa yoki qayta so'ralsa — SMS.
    // Bog'lash va step-up kodlari doim SMS: ular aynan SIM karta egaligini tasdiqlaydi. Javob bir xil (kanal aytilmaydi).
    const sent = { retryAfterSec: 60, expiresInSec: limits.ttlSeconds };
    const viaTelegram = purpose === 'login' || purpose === 'artist_link';
    const tgOpts = {
      ttlSeconds: limits.ttlSeconds,
      userAgent: meta.userAgent,
      artistName: opts.artistName,
    };
    if (viaTelegram && (await this.telegram.send(phone, code, tgOpts))) return sent;

    // Matn SmsService.sendOtp'da (sms-text.ts: 4 til, `sms_text_policy.forceLatinOtp`); logga kod yashirilib yoziladi.
    // Biriktirishda `userId` — xodim, kodni oladigan odam emas: til raqam egasidan olinadi.
    const locale = opts.userId
      ? (
          await this.prisma.user.findFirst({
            where: purpose === 'artist_link' ? { phone, deletedAt: null } : { id: opts.userId },
            select: { locale: true },
          })
        )?.locale
      : null;
    try {
      await this.sms.sendOtp(phone, code, { otpCodeId: otp.id, purpose, locale });
    } catch (err) {
      // SMS ishlamayapti (sozlanmagan, budjet tugagan, provayder yiqilgan): botga ulangan odam baribir kira olsin.
      if (!viaTelegram || !(await this.telegram.send(phone, code, { ...tgOpts, smsFailed: true })))
        throw err;
    }
    return sent;
  }

  /** Kodni tekshiradi va ishlatilgan deb belgilaydi. Muvaffaqiyatli bo'lsa otp_codes.id qaytaradi. */
  /**
   * `opts.userId` berilsa kod aynan shu foydalanuvchi so'ragan bo'lishi shart (bog'lash, step-up):
   * boshqa akkaunt so'ragan kod bilan raqamni o'ziga bog'lab bo'lmaydi.
   */
  async verify(
    phone: string,
    purpose: OtpPurpose,
    code: string,
    opts: { userId?: string } = {},
  ): Promise<string> {
    const locked = await this.lockRemaining(phone);
    if (locked > 0)
      throw Errors.tooManyRequests(
        locked,
        'OTP_LOCKED',
        "Juda ko'p noto'g'ri urinish. Keyinroq qayta urinib ko'ring",
      );

    const otp = await this.prisma.otpCode.findFirst({
      where: { target: phone, purpose, consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    if (
      !otp ||
      otp.expiresAt <= new Date() ||
      (opts.userId !== undefined && otp.userId !== opts.userId)
    ) {
      throw Errors.badRequest(
        'OTP_EXPIRED',
        "Kod muddati tugagan yoki topilmadi. Yangi kod so'rang",
      );
    }

    // attempts ni atomar oshiramiz (parallel taxminlarga qarshi).
    const updated = await this.prisma.otpCode.updateMany({
      where: { id: otp.id, consumedAt: null, attempts: { lt: otp.maxAttempts } },
      data: { attempts: { increment: 1 } },
    });
    if (updated.count === 0) {
      throw Errors.badRequest(
        'OTP_EXPIRED',
        "Kod muddati tugagan yoki topilmadi. Yangi kod so'rang",
      );
    }

    if (!safeEqual(otp.codeHash, this.hashCode(phone, purpose, code))) {
      const attempts = otp.attempts + 1;
      if (attempts >= otp.maxAttempts) {
        await this.prisma.otpCode.update({
          where: { id: otp.id },
          data: { consumedAt: new Date() },
        });
        const lockSec = await this.applyLock(phone);
        this.logger.warn(
          { phone: maskPhone(phone), lockSec },
          'OTP: urinishlar tugadi, raqam bloklandi',
        );
        throw Errors.tooManyRequests(
          lockSec,
          'OTP_LOCKED',
          "Juda ko'p noto'g'ri urinish. Keyinroq qayta urinib ko'ring",
        );
      }
      throw Errors.badRequest('OTP_INVALID', "Kod noto'g'ri", {
        attemptsLeft: otp.maxAttempts - attempts,
      });
    }

    const consumed = await this.prisma.otpCode.updateMany({
      where: { id: otp.id, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    if (consumed.count === 0) throw Errors.badRequest('OTP_EXPIRED', 'Kod allaqachon ishlatilgan');
    await this.limiter.reset(`otp:fail:${phone}`, LOCK_WINDOW_SEC);
    if (purpose === 'login' || purpose === 'artist_link') await this.telegram.done(phone);
    return otp.id;
  }

  private async lockRemaining(phone: string): Promise<number> {
    return this.limiter.lockTtl(`otp:${phone}`);
  }

  /** Eksponensial bloklash: 1-marta 2 daq, keyin 4, 8 ... (24 soat ichidagi bloklar soni bo'yicha), max 24 soat. */
  private async applyLock(phone: string): Promise<number> {
    const { count } = await this.limiter.hit(
      `otp:fail:${phone}`,
      Number.MAX_SAFE_INTEGER,
      LOCK_WINDOW_SEC,
    );
    const seconds = Math.min(60 * 2 ** count, LOCK_WINDOW_SEC);
    await this.limiter.setLock(`otp:${phone}`, seconds);
    return seconds;
  }
}
