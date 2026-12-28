import { randomUUID } from 'node:crypto';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import type Redis from 'ioredis';
import { AppConfig } from '../config/app-config.service';
import { REDIS } from '../redis/redis.module';
import { BOT_TEXTS } from './bot-texts';
import { callTelegram, TelegramApiError } from './telegram-api';
import { TelegramBotService, type TgUpdate } from './telegram-bot.service';

const LOCK = 'tgb:poll:lock';
const LOCK_SEC = 60;
const POLL_SEC = 25;
const IDLE_MS = 30_000;

/**
 * Botga kelgan xabarlarni olish (long polling). Webhook o'rniga: ochiq manzil kerak emas (Cloudflare qoidalari va
 * soxta so'rovlar xavfi yo'q), server qayta ishga tushganda xabarlar Telegram'da kutib turadi. Bir nechta API
 * nusxasidan faqat bittasi (Redis qulfi) tinglaydi.
 */
@Injectable()
export class TelegramPollerService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(TelegramPollerService.name);
  private readonly id = randomUUID();
  private readonly stop = new AbortController();
  private running: Promise<void> | null = null;
  private preparedFor = '';

  constructor(
    private readonly bot: TelegramBotService,
    private readonly config: AppConfig,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.get('TELEGRAM_BOT_POLLING')) this.running = this.loop();
  }

  async onApplicationShutdown(): Promise<void> {
    this.stop.abort();
    await this.running;
    if ((await this.redis.get(LOCK).catch(() => null)) === this.id)
      await this.redis.del(LOCK).catch(() => undefined);
  }

  private pause(ms: number): Promise<void> {
    return new Promise((resolve) => {
      if (this.stop.signal.aborted) return resolve();
      const done = () => {
        clearTimeout(t);
        this.stop.signal.removeEventListener('abort', done);
        resolve();
      };
      const t = setTimeout(done, ms);
      this.stop.signal.addEventListener('abort', done);
    });
  }

  private async loop(): Promise<void> {
    let failures = 0;
    while (!this.stop.signal.aborted) {
      try {
        const polled = await this.once();
        failures = 0;
        if (!polled) await this.pause(IDLE_MS);
      } catch (err) {
        if (this.stop.signal.aborted) return;
        failures++;
        const wait =
          err instanceof TelegramApiError && err.retryAfterSec
            ? err.retryAfterSec * 1000
            : Math.min(60_000, 1000 * 2 ** failures);
        this.logger.warn({ err: (err as Error).message, wait }, 'telegram: xabarlar olinmadi');
        await this.pause(wait);
      }
    }
  }

  private async holdLock(): Promise<boolean> {
    if ((await this.redis.set(LOCK, this.id, 'EX', LOCK_SEC, 'NX')) === 'OK') return true;
    if ((await this.redis.get(LOCK)) !== this.id) return false;
    await this.redis.expire(LOCK, LOCK_SEC);
    return true;
  }

  /** Bitta so'rov. `false` — bot sozlanmagan yoki boshqa nusxa tinglayapti. */
  async once(): Promise<boolean> {
    const bot = await this.bot.bot();
    if (!bot || !(await this.holdLock())) return false;
    if (this.preparedFor !== bot.token) {
      // Eski webhook qolgan bo'lsa getUpdates ishlamaydi. Kutayotgan xabarlar saqlanadi.
      await this.api(bot.token, 'deleteWebhook', {});
      await this.commands(bot.token);
      this.preparedFor = bot.token;
    }
    // Offset bot bo'yicha (token almashsa ham boshqa bot navbati aralashmaydi).
    const offsetKey = `tgb:offset:${bot.token.split(':')[0]}`;
    const offset = Number((await this.redis.get(offsetKey)) ?? 0);
    const updates = await callTelegram<TgUpdate[]>(
      this.bot.fetchFn,
      bot.token,
      'getUpdates',
      {
        timeout: POLL_SEC,
        limit: 100,
        allowed_updates: ['message', 'callback_query', 'my_chat_member'],
        ...(offset ? { offset } : {}),
      },
      (POLL_SEC + 10) * 1000,
      this.stop.signal,
    );
    if (!updates.length) return true;
    await this.dispatch(updates);
    await this.redis.set(offsetKey, String(updates[updates.length - 1].update_id + 1));
    return true;
  }

  /** Har bir odamning xabarlari tartib bilan, turli odamlarniki parallel. Bitta xato qolganlarini to'xtatmaydi. */
  private async dispatch(updates: TgUpdate[]): Promise<void> {
    const byUser = new Map<number, TgUpdate[]>();
    for (const u of updates) {
      const id = (u.message?.from ?? u.callback_query?.from ?? u.my_chat_member?.from)?.id ?? 0;
      byUser.set(id, [...(byUser.get(id) ?? []), u]);
    }
    const lanes = [...byUser.values()];
    await Promise.all(
      Array.from({ length: Math.min(10, lanes.length) }, async () => {
        for (let lane = lanes.shift(); lane; lane = lanes.shift())
          for (const u of lane)
            await this.bot
              .handle(u)
              .catch((err) =>
                this.logger.error({ err: (err as Error).message }, 'telegram: xabar ishlanmadi'),
              );
      }),
    );
  }

  private async commands(token: string): Promise<void> {
    const langs = [
      ['', BOT_TEXTS['uz-Latn']],
      ['ru', BOT_TEXTS.ru],
      ['en', BOT_TEXTS.en],
    ] as const;
    for (const [language_code, t] of langs)
      await this.api(token, 'setMyCommands', {
        commands: [
          { command: 'start', description: t.cmdStart },
          { command: 'settings', description: t.cmdSettings },
          { command: 'stop', description: t.cmdStop },
        ],
        ...(language_code ? { language_code } : {}),
      });
  }

  private api(token: string, method: string, params: Record<string, unknown>): Promise<unknown> {
    return callTelegram(this.bot.fetchFn, token, method, params, 15_000, this.stop.signal);
  }
}
