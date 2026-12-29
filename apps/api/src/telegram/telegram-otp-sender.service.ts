import { Inject, Injectable, Logger } from '@nestjs/common';
import type Redis from 'ioredis';
import { deviceLabel } from '../common/http/device-label';
import { sha256Hex } from '../common/security/crypto.util';
import { IntegrationConfigService } from '../integrations/integration-config.service';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';
import { SettingsService } from '../settings/settings.service';
import { otpSmsText } from '../sms/sms-text';
import { BOT_TEXTS, botLocale, fill } from './bot-texts';
import { callTelegram, TelegramApiError, tgEscape, type TgFetch } from './telegram-api';

/** Shu vaqt ichida qayta so'ralgan kod SMS bilan ketadi (odam Telegram'dagi xabarni ko'rmagan bo'lishi mumkin). */
const SMS_NEXT_SEC = 900;
/** Kirish kutib turadi — Telegram sekin bo'lsa tezda SMS'ga o'tiladi. */
const TIMEOUT_MS = 5_000;

const smsNextKey = (phone: string) => `otp:tg:${sha256Hex(phone)}`;

/**
 * Oddiy raqam bilan kirish kodini avval Telegram botga yuborish (SMS xarajatini tejaydi).
 * Faqat raqamini botda o'z kontakti bilan tasdiqlagan VA shu raqamli akkauntga ulangan suhbatga. Natija klientga
 * aytilmaydi (`false` — SMS yuboriladi): aks holda begona odam raqam ro'yxatdan o'tganini bilib olardi.
 */
@Injectable()
export class TelegramOtpSender {
  private readonly logger = new Logger(TelegramOtpSender.name);
  fetchFn: TgFetch = (...a) => fetch(...a);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly integrations: IntegrationConfigService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  async send(
    phone: string,
    code: string,
    opts: {
      ttlSeconds: number;
      userAgent?: string | null;
      /** Kirish emas: admin shu artist sahifasini akkauntga biriktirmoqda (kod xodimga aytiladi). */
      artistName?: string;
      /** SMS yuborilmadi: "keyingisi SMS" navbati va "avval Telegram" sozlamasi hisobga olinmaydi — boshqa kanal yo'q. */
      smsFailed?: boolean;
    },
  ): Promise<boolean> {
    try {
      if (!opts.smsFailed && !(await this.settings.get('otp_telegram_first'))) return false;
      const { botToken } = await this.integrations.get('messaging.telegram');
      if (!botToken) return false;
      if (!opts.smsFailed && (await this.redis.exists(smsNextKey(phone)))) return false;
      const chat = await this.prisma.telegramChat.findFirst({
        where: { phone, blockedAt: null, user: { phone, deletedAt: null } },
        include: { user: { select: { locale: true } } },
      });
      if (!chat) return false;

      const locale = botLocale(chat.user?.locale ?? chat.locale);
      const t = BOT_TEXTS[locale];
      const device = deviceLabel(opts.userAgent);
      await callTelegram(
        this.fetchFn,
        botToken,
        'sendMessage',
        {
          chat_id: chat.telegramId,
          parse_mode: 'HTML',
          text: [
            otpSmsText(code, locale).replace(code, `<code>${code}</code>`),
            '',
            ...(opts.artistName
              ? [fill(t.codeArtist, { artist: tgEscape(opts.artistName) })]
              : [
                  fill(t.back, { minutes: Math.max(1, Math.floor(opts.ttlSeconds / 60)) }),
                  ...(device ? [fill(t.codeDevice, { device: tgEscape(device) })] : []),
                ]),
          ].join('\n'),
          reply_markup: { inline_keyboard: [[{ text: t.copy, copy_text: { text: code } }]] },
        },
        TIMEOUT_MS,
      );
      await this.redis.set(smsNextKey(phone), '1', 'EX', SMS_NEXT_SEC);
      return true;
    } catch (err) {
      const reason = err instanceof TelegramApiError ? err.message : (err as Error).name;
      this.logger.warn({ reason }, 'telegram: kirish kodi yuborilmadi');
      return false;
    }
  }

  /** Muvaffaqiyatli kirishdan keyin navbatdagi kod yana Telegram'dan boshlanadi. */
  async done(phone: string): Promise<void> {
    await this.redis.del(smsNextKey(phone)).catch(() => undefined);
  }
}
