/**
 * Telegram Bot API mijozi (faqat kerakli metodlar). Tokenni o'zi saqlamaydi va xatolarga yozmaydi:
 * token manzil ichida ketadi, shuning uchun tarmoq xatosining matni ham token yashirilgan holda beriladi.
 */
export type TgFetch = typeof fetch;

export class TelegramApiError extends Error {
  constructor(
    readonly code: number,
    description: string,
    readonly retryAfterSec: number | null = null,
  ) {
    super(`telegram ${code}: ${description}`.slice(0, 300));
    this.name = 'TelegramApiError';
  }
  /** Foydalanuvchi botni bloklagan, akkauntini o'chirgan yoki hali Start bosmagan. */
  get unreachable(): boolean {
    return this.code === 403 || (this.code === 400 && /chat not found/i.test(this.message));
  }
}

export async function callTelegram<T>(
  fetchFn: TgFetch,
  token: string,
  method: string,
  params: Record<string, unknown>,
  timeoutMs = 15_000,
  signal?: AbortSignal,
): Promise<T> {
  const timeout = AbortSignal.timeout(timeoutMs);
  let res: Response;
  try {
    res = await fetchFn(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(params),
      signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
    });
  } catch (err) {
    throw new TelegramApiError(0, String((err as Error)?.name ?? 'network'));
  }
  const json = (await res.json().catch(() => null)) as {
    ok?: boolean;
    result?: T;
    description?: string;
    parameters?: { retry_after?: number };
  } | null;
  if (!json?.ok)
    throw new TelegramApiError(
      res.status,
      (json?.description ?? 'error').replaceAll(token, '***'),
      json?.parameters?.retry_after ?? null,
    );
  return json.result as T;
}

/** `parse_mode: HTML` uchun: foydalanuvchi yoki katalog matni belgilash (tag) bo'lib qolmasin. */
export const tgEscape = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
