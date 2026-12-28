import { randomBytes } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { TelegramChat } from '@prisma/client';
import {
  notificationDefaultEnabled,
  type Locale,
  type NotificationType,
  type TelegramBotStartResult,
  type TelegramLinkResult,
  type TelegramStatus,
} from '@zornavo/shared';
import type Redis from 'ioredis';
import { RateLimiterService } from '../auth/rate-limiter.service';
import { Errors } from '../common/errors/app-exception';
import { deviceLabel } from '../common/http/device-label';
import type { RequestMeta } from '../common/http/request-meta';
import { hmacSha256Hex, randomDigits, safeEqual, sha256Hex } from '../common/security/crypto.util';
import { AppConfig } from '../config/app-config.service';
import { IntegrationConfigService } from '../integrations/integration-config.service';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';
import { SettingsService } from '../settings/settings.service';
import { otpSmsText } from '../sms/sms-text';
import { BOT_TEXTS, botLocale, fill, type BotTexts } from './bot-texts';
import { callTelegram, TelegramApiError, tgEscape, type TgFetch } from './telegram-api';

/** Havola (Start belgisi) amal qilish muddati. */
const LINK_TTL_SEC = 600;
/** Bitta Telegram foydalanuvchisiga bot javob beradigan xabarlar (spamga qarshi). */
const UPDATES_PER_MINUTE = 30;

const LISTENER_TYPES = [
  'new_release',
  'comment_reply',
  'subscription',
  'payment',
  'support',
  'marketing',
] as const satisfies readonly (NotificationType & keyof BotTexts)[];
const ARTIST_TYPES = [
  'moderation_result',
  'payout',
  'royalty_statement',
  'artist_weekly',
] as const satisfies readonly (NotificationType & keyof BotTexts)[];

interface TgUser {
  id: number;
  is_bot?: boolean;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
}
export interface TgUpdate {
  update_id: number;
  message?: {
    message_id: number;
    from?: TgUser;
    chat: { id: number; type: string };
    text?: string;
    contact?: { phone_number: string; user_id?: number };
  };
  callback_query?: {
    id: string;
    from: TgUser;
    data?: string;
    message?: { message_id: number; chat: { id: number; type: string } };
  };
  my_chat_member?: {
    from: TgUser;
    chat: { id: number; type: string };
    new_chat_member: { status: string };
  };
}

/** Start belgisi ortidagi so'rov: kirish (kod beriladi) yoki sozlamalardan ulash (faqat bildirishnoma). */
type Pending =
  | { kind: 'login'; request: string; device: string | null; telegramId?: string }
  | { kind: 'link'; userId: string; telegramId?: string };

interface IssuedCode {
  telegramId: string;
  codeHash: string;
}

const key = {
  start: (token: string) => `tgb:start:${sha256Hex(token)}`,
  wait: (telegramId: string) => `tgb:wait:${telegramId}`,
  code: (request: string) => `tgb:code:${request}`,
  tries: (request: string) => `tgb:tries:${request}`,
};
const newToken = () => randomBytes(24).toString('base64url');

/**
 * Telegram bot: kirish kodi va bildirishnomalarni ulash.
 * Xavfsizlik: kod faqat kirishni boshlagan klientning maxfiy `requestId` si bilan ishlaydi (kodni bilgan begona odam
 * kira olmaydi), Start belgisi bitta Telegram akkauntiga biriktiriladi, faqat odamning O'Z kontakti qabul qilinadi
 * (`contact.user_id === from.id`), kod bir martalik, xato urinishlar cheklangan (`otp_limits`).
 */
@Injectable()
export class TelegramBotService {
  private readonly logger = new Logger(TelegramBotService.name);
  fetchFn: TgFetch = (...a) => fetch(...a);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly limiter: RateLimiterService,
    private readonly integrations: IntegrationConfigService,
    private readonly config: AppConfig,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  /** Sozlangan bot yoki `null`. */
  async bot(): Promise<{ name: string; token: string } | null> {
    const c = await this.integrations.get('messaging.telegram');
    return c.botName && c.botToken
      ? { name: c.botName.replace(/^@/, ''), token: c.botToken }
      : null;
  }

  private async requireBot() {
    const b = await this.bot();
    if (!b) throw Errors.serviceUnavailable('TELEGRAM_NOT_CONFIGURED', 'Telegram bot sozlanmagan');
    return b;
  }

  // ------------------------------------------------------------------ klient tomoni

  async startLogin(meta: RequestMeta): Promise<TelegramBotStartResult> {
    const bot = await this.requireBot();
    const limits = await this.settings.get('otp_limits');
    if (meta.ip) {
      const r = await this.limiter.hit(`tgb:ip:${meta.ip}`, limits.perIpPerHour * 3, 3600);
      if (!r.allowed) throw Errors.tooManyRequests(r.retryAfterSec);
    }
    if (
      meta.deviceInstallId &&
      (await this.prisma.device.count({
        where: { installId: meta.deviceInstallId, blockedAt: { not: null } },
      })) > 0
    )
      throw Errors.forbidden('Bu qurilma bloklangan', 'DEVICE_BLOCKED');
    const requestId = newToken();
    const url = await this.startUrl(bot.name, {
      kind: 'login',
      request: sha256Hex(requestId),
      device: deviceLabel(meta.userAgent),
    });
    return { requestId, url, expiresInSec: LINK_TTL_SEC };
  }

  async startLink(userId: string): Promise<TelegramLinkResult> {
    const bot = await this.requireBot();
    const r = await this.limiter.hit(`tgb:link:${userId}`, 20, 3600);
    if (!r.allowed) throw Errors.tooManyRequests(r.retryAfterSec);
    return {
      url: await this.startUrl(bot.name, { kind: 'link', userId }),
      expiresInSec: LINK_TTL_SEC,
    };
  }

  private async startUrl(botName: string, p: Pending): Promise<string> {
    const token = newToken();
    await this.redis.set(key.start(token), JSON.stringify(p), 'EX', LINK_TTL_SEC);
    return `https://t.me/${botName}?start=${token}`;
  }

  /** Kodni tekshiradi (bir martalik) va raqamini tasdiqlagan Telegram egasini qaytaradi. */
  async verifyLogin(
    requestId: string,
    code: string,
  ): Promise<{ telegramId: string; phone: string; name: string; username: string | null }> {
    const request = sha256Hex(requestId);
    const expired = () =>
      Errors.badRequest('OTP_EXPIRED', "Kod muddati tugagan yoki topilmadi. Yangi kod so'rang");
    const raw = await this.redis.get(key.code(request));
    if (!raw) throw expired();
    const issued = JSON.parse(raw) as IssuedCode;
    const { maxAttempts, ttlSeconds } = await this.settings.get('otp_limits');
    // Urinish avval sanaladi (parallel taxminlar ham cheklovdan o'tmaydi).
    const tries = await this.redis.incr(key.tries(request));
    if (tries === 1) await this.redis.expire(key.tries(request), ttlSeconds + 60);
    if (tries > maxAttempts) {
      await this.redis.del(key.code(request));
      throw expired();
    }
    if (!safeEqual(issued.codeHash, this.hash(request, code)))
      throw Errors.badRequest('OTP_INVALID', "Kod noto'g'ri", {
        attemptsLeft: maxAttempts - tries,
      });
    if ((await this.redis.del(key.code(request))) === 0) throw expired();
    const chat = await this.prisma.telegramChat.findUnique({
      where: { telegramId: issued.telegramId },
    });
    if (!chat?.phone) throw expired();
    return {
      telegramId: chat.telegramId,
      phone: chat.phone,
      name: chat.firstName ?? '',
      username: chat.username,
    };
  }

  private hash(request: string, code: string): string {
    return hmacSha256Hex(this.config.get('OTP_SECRET'), `telegram:${request}:${code}`);
  }

  /** Suhbatni akkauntga biriktiradi: bitta akkaunt — bitta suhbat, eskisi uziladi. */
  async attach(telegramId: string, userId: string): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.telegramChat.updateMany({
        where: { userId, telegramId: { not: telegramId } },
        data: { userId: null, linkedAt: null },
      }),
      this.prisma.telegramChat.update({
        where: { telegramId },
        data: { userId, linkedAt: new Date(), blockedAt: null },
      }),
    ]);
  }

  /** Kirishdan keyin: ulanganini botda tasdiqlash. Xato kirishni to'xtatmaydi. */
  async afterLogin(telegramId: string, userId: string): Promise<void> {
    try {
      const before = await this.prisma.telegramChat.findUnique({ where: { telegramId } });
      await this.attach(telegramId, userId);
      if (before?.userId !== userId) await this.sayLinked(telegramId, userId);
    } catch (err) {
      this.logger.warn({ err: (err as Error).message }, 'telegram: suhbat ulanmadi');
    }
  }

  async status(userId: string): Promise<TelegramStatus> {
    const [bot, chat] = await Promise.all([
      this.bot(),
      this.prisma.telegramChat.findUnique({ where: { userId } }),
    ]);
    return {
      available: Boolean(bot),
      linked: Boolean(chat),
      username: chat?.username ?? null,
      blocked: Boolean(chat?.blockedAt),
    };
  }

  async unlink(userId: string): Promise<TelegramStatus> {
    await this.prisma.telegramChat.updateMany({
      where: { userId },
      data: { userId: null, linkedAt: null },
    });
    return this.status(userId);
  }

  // ------------------------------------------------------------------ botga kelgan xabarlar

  async handle(u: TgUpdate): Promise<void> {
    const from = u.message?.from ?? u.callback_query?.from ?? u.my_chat_member?.from;
    const chat = u.message?.chat ?? u.callback_query?.message?.chat ?? u.my_chat_member?.chat;
    // Faqat shaxsiy suhbat: guruhga qo'shilgan bot kod yoki shaxsiy ma'lumot yozmaydi.
    if (!from || from.is_bot || !chat || chat.type !== 'private') return;
    const id = String(from.id);

    if (u.my_chat_member) {
      const gone = ['kicked', 'left'].includes(u.my_chat_member.new_chat_member.status);
      await this.prisma.telegramChat.updateMany({
        where: { telegramId: id },
        data: { blockedAt: gone ? new Date() : null },
      });
      return;
    }
    if (!(await this.limiter.hit(`tgb:msg:${id}`, UPDATES_PER_MINUTE, 60)).allowed) return;

    const row = await this.prisma.telegramChat.upsert({
      where: { telegramId: id },
      create: {
        telegramId: id,
        firstName: this.fullName(from),
        username: from.username ?? null,
        locale: botLocale(null, from.language_code),
      },
      update: { firstName: this.fullName(from), username: from.username ?? null, blockedAt: null },
      include: { user: { select: { locale: true } } },
    });
    const locale = botLocale(row.user?.locale ?? row.locale, from.language_code);

    if (u.callback_query) return this.onToggle(row, locale, u.callback_query);
    const m = u.message!;
    if (m.contact) return this.onContact(row, locale, from, m.contact);
    const text = m.text?.trim() ?? '';
    const start = /^\/start(?:@\w+)?(?:\s+([A-Za-z0-9_-]{8,64}))?$/.exec(text);
    if (start) return this.onStart(row, locale, start[1]);
    if (/^\/settings\b/.test(text)) return this.sendSettings(row, locale);
    if (/^\/stop\b/.test(text)) {
      if (row.userId) await this.unlink(row.userId);
      return this.say(id, BOT_TEXTS[locale].stopped);
    }
    return this.say(id, BOT_TEXTS[locale].hello, this.openButton(locale));
  }

  private fullName(f: TgUser): string {
    return [f.first_name, f.last_name].filter(Boolean).join(' ').slice(0, 128);
  }

  private async onStart(row: TelegramChat, locale: Locale, token?: string): Promise<void> {
    const t = BOT_TEXTS[locale];
    const id = row.telegramId;
    if (!token) return this.say(id, t.hello, this.openButton(locale));
    const pending = await this.claim(token, id);
    if (!pending) return this.say(id, t.expired, this.openButton(locale));
    if (pending.kind === 'link') {
      await this.redis.del(key.start(token));
      await this.attach(id, pending.userId);
      return this.sayLinked(id, pending.userId);
    }
    if (row.phone) return this.issueCode(row, locale, token, pending);
    await this.redis.set(key.wait(id), token, 'EX', LINK_TTL_SEC);
    await this.askPhone(id, locale, `${t.hello}\n\n${t.askPhone}`);
  }

  /** Belgini birinchi ochgan Telegram akkauntiga biriktiradi; boshqa akkaunt uchun u yaroqsiz. */
  private async claim(token: string, telegramId: string): Promise<Pending | null> {
    const raw = await this.redis.get(key.start(token));
    if (!raw) return null;
    const p = JSON.parse(raw) as Pending;
    if (p.telegramId && p.telegramId !== telegramId) return null;
    if (!p.telegramId) {
      p.telegramId = telegramId;
      await this.redis.set(key.start(token), JSON.stringify(p), 'KEEPTTL');
    }
    return p;
  }

  private async onContact(
    row: TelegramChat,
    locale: Locale,
    from: TgUser,
    contact: { phone_number: string; user_id?: number },
  ): Promise<void> {
    const t = BOT_TEXTS[locale];
    const digits = contact.phone_number.replace(/\D/g, '');
    if (contact.user_id !== from.id || digits.length < 7 || digits.length > 15)
      return this.askPhone(row.telegramId, locale, t.notYours);
    const saved = await this.prisma.telegramChat.update({
      where: { telegramId: row.telegramId },
      data: { phone: `+${digits}` },
    });
    const token = await this.redis.getdel(key.wait(row.telegramId));
    const pending = token ? await this.claim(token, row.telegramId) : null;
    if (token && pending?.kind === 'login') return this.issueCode(saved, locale, token, pending);
    await this.say(row.telegramId, t.phoneSaved, { remove_keyboard: true });
  }

  private async issueCode(
    row: TelegramChat,
    locale: Locale,
    token: string,
    p: Extract<Pending, { kind: 'login' }>,
  ): Promise<void> {
    const t = BOT_TEXTS[locale];
    const limits = await this.settings.get('otp_limits');
    const hit = await this.limiter.hit(`tgb:code:${row.telegramId}`, limits.perPhonePerHour, 3600);
    if (!hit.allowed)
      return this.say(
        row.telegramId,
        fill(t.tooMany, { minutes: Math.ceil(hit.retryAfterSec / 60) }),
      );
    const code = randomDigits(6);
    const issued: IssuedCode = {
      telegramId: row.telegramId,
      codeHash: this.hash(p.request, code),
    };
    await this.redis.set(key.code(p.request), JSON.stringify(issued), 'EX', limits.ttlSeconds);
    // Belgi kod bilan birga eskiradi: odam Start'ni qayta bossa yangi kod oladi, urinishlar soni esa saqlanadi.
    await this.redis.expire(key.start(token), limits.ttlSeconds);
    const lines = [
      otpSmsText(code, locale).replace(code, `<code>${code}</code>`),
      '',
      fill(t.back, { minutes: Math.max(1, Math.floor(limits.ttlSeconds / 60)) }),
      ...(p.device ? [fill(t.codeDevice, { device: tgEscape(p.device) })] : []),
    ];
    await this.say(row.telegramId, lines.join('\n'), {
      inline_keyboard: [[{ text: t.copy, copy_text: { text: code } }]],
    });
  }

  private async sayLinked(telegramId: string, userId: string): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { displayName: true, locale: true },
    });
    if (!user) return;
    const locale = botLocale(user.locale);
    await this.say(
      telegramId,
      fill(BOT_TEXTS[locale].linked, { name: tgEscape(user.displayName) }),
      { remove_keyboard: true },
    );
    // Aksiya va yangiliklar faqat rozilik bilan — bir marta, tanlash tugmalari bilan so'raladi.
    await this.say(
      telegramId,
      BOT_TEXTS[locale].settingsTitle,
      await this.settingsKeyboard(userId, locale),
    );
  }

  // ---------- /settings ----------

  private async settingsKeyboard(userId: string, locale: Locale) {
    const [prefs, roles] = await Promise.all([
      this.prisma.notificationPreference.findMany({ where: { userId, channel: 'telegram' } }),
      this.prisma.userRole.findMany({ where: { userId }, select: { role: true } }),
    ]);
    const t = BOT_TEXTS[locale];
    const artist = roles.some((r) => r.role !== 'listener');
    const types = artist ? [...LISTENER_TYPES, ...ARTIST_TYPES] : LISTENER_TYPES;
    return {
      inline_keyboard: types.map((type) => {
        const on =
          prefs.find((p) => p.type === type)?.enabled ??
          notificationDefaultEnabled(type, 'telegram');
        return [
          { text: `${on ? '✅' : '⬜️'} ${t[type]}`, callback_data: `n:${type}:${on ? 0 : 1}` },
        ];
      }),
    };
  }

  private async sendSettings(row: TelegramChat, locale: Locale): Promise<void> {
    const t = BOT_TEXTS[locale];
    if (!row.userId) return this.say(row.telegramId, t.notLinked, this.openButton(locale));
    await this.say(
      row.telegramId,
      t.settingsTitle,
      await this.settingsKeyboard(row.userId, locale),
    );
  }

  private async onToggle(
    row: TelegramChat,
    locale: Locale,
    q: NonNullable<TgUpdate['callback_query']>,
  ): Promise<void> {
    const m = /^n:([a-z_]+):([01])$/.exec(q.data ?? '');
    const type = [...LISTENER_TYPES, ...ARTIST_TYPES].find((x) => x === m?.[1]);
    if (row.userId && type && m) {
      const where = { userId: row.userId, type, channel: 'telegram' as const };
      const enabled = m[2] === '1';
      await this.prisma.notificationPreference.upsert({
        where: { userId_type_channel: where },
        create: { ...where, enabled },
        update: { enabled },
      });
      if (q.message)
        await this.call('editMessageReplyMarkup', {
          chat_id: row.telegramId,
          message_id: q.message.message_id,
          reply_markup: await this.settingsKeyboard(row.userId, locale),
        });
    }
    await this.call('answerCallbackQuery', { callback_query_id: q.id });
  }

  // ---------- yuborish ----------

  private openButton(locale: Locale) {
    const url = this.config.get('WEB_PUBLIC_URL');
    return url.startsWith('https://')
      ? { inline_keyboard: [[{ text: BOT_TEXTS[locale].open, url }]] }
      : undefined;
  }

  private askPhone(chatId: string, locale: Locale, text: string): Promise<void> {
    return this.say(chatId, text, {
      keyboard: [[{ text: BOT_TEXTS[locale].sharePhone, request_contact: true }]],
      resize_keyboard: true,
      one_time_keyboard: true,
    });
  }

  private async say(chatId: string, text: string, markup?: object): Promise<void> {
    await this.call('sendMessage', {
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      ...(markup ? { reply_markup: markup } : {}),
    });
  }

  private async call(method: string, params: Record<string, unknown>): Promise<void> {
    const bot = await this.bot();
    if (!bot) return;
    try {
      await callTelegram(this.fetchFn, bot.token, method, params);
    } catch (err) {
      if (err instanceof TelegramApiError && err.unreachable) return;
      if (err instanceof TelegramApiError && /not modified/i.test(err.message)) return;
      this.logger.warn({ method, err: (err as Error).message }, 'telegram: javob yuborilmadi');
    }
  }
}
