import { Injectable } from '@nestjs/common';
import type { NotificationType } from '@prisma/client';
import { IntegrationConfigService } from '../../../api/src/integrations/integration-config.service';
import {
  callTelegram,
  TelegramApiError,
  tgEscape,
  type TgFetch,
} from '../../../api/src/telegram/telegram-api';

/** Telegram cheklovi: turli odamlarga soniyasiga ~30 ta xabar. Zaxira bilan 25 tadan oshirmaymiz. */
const MIN_GAP_MS = 40;

export type TelegramSendResult =
  { kind: 'sent'; messageId: number } | { kind: 'blocked' } | { kind: 'not_configured' };

const LISTEN: Record<string, string> = {
  'uz-Latn': '▶ Tinglash',
  'uz-Cyrl': '▶ Тинглаш',
  ru: '▶ Слушать',
  en: '▶ Listen',
};
const OPEN: Record<string, string> = {
  'uz-Latn': 'Ochish',
  'uz-Cyrl': 'Очиш',
  ru: 'Открыть',
  en: 'Open',
};
export const telegramButton = (type: NotificationType, locale: string): string => {
  const set = type === 'new_release' ? LISTEN : OPEN;
  return set[locale] ?? set['uz-Latn'];
};

/** Bildirishnomani Telegram botdan yuborish: muqova bo'lsa rasm bilan, ostida bitta havola tugmasi. */
@Injectable()
export class TelegramSender {
  fetchFn: TgFetch = (...a) => fetch(...a);
  private slot = 0;

  constructor(private readonly integrations: IntegrationConfigService) {}

  private async pace(): Promise<void> {
    const at = Math.max(Date.now(), this.slot);
    this.slot = at + MIN_GAP_MS;
    const wait = at - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  }

  async notify(
    chatId: string,
    m: { title: string; body: string; imageUrl: string | null; url: string; button: string },
  ): Promise<TelegramSendResult> {
    const token = (await this.integrations.get('messaging.telegram')).botToken;
    if (!token) return { kind: 'not_configured' };
    const text = `<b>${tgEscape(m.title.slice(0, 200))}</b>\n${tgEscape(m.body.slice(0, 700))}`;
    const common = {
      chat_id: chatId,
      parse_mode: 'HTML',
      // Telegram faqat ommaviy https havolani qabul qiladi (lokal muhitda tugmasiz).
      ...(m.url.startsWith('https://')
        ? { reply_markup: { inline_keyboard: [[{ text: m.button, url: m.url }]] } }
        : {}),
    };
    try {
      if (m.imageUrl?.startsWith('https://')) {
        try {
          return await this.send(token, 'sendPhoto', {
            ...common,
            photo: m.imageUrl,
            caption: text,
          });
        } catch (err) {
          // Telegram rasmni ololmadi (format/hajm) — xabar matn bilan baribir boradi.
          if (!(err instanceof TelegramApiError && err.code === 400 && !err.unreachable)) throw err;
        }
      }
      return await this.send(token, 'sendMessage', { ...common, text });
    } catch (err) {
      if (err instanceof TelegramApiError && err.unreachable) return { kind: 'blocked' };
      throw err;
    }
  }

  private async send(
    token: string,
    method: string,
    params: Record<string, unknown>,
  ): Promise<TelegramSendResult> {
    await this.pace();
    try {
      const r = await callTelegram<{ message_id: number }>(this.fetchFn, token, method, params);
      return { kind: 'sent', messageId: r.message_id };
    } catch (err) {
      // 429: navbatdagi yuborishlar ham shu muddatga suriladi, vazifa keyin qayta uriniladi.
      if (err instanceof TelegramApiError && err.retryAfterSec)
        this.slot = Math.max(this.slot, Date.now() + Math.min(err.retryAfterSec, 60) * 1000);
      throw err;
    }
  }
}
