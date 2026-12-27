import { Injectable } from '@nestjs/common';
import { IntegrationConfigService } from '../../../api/src/integrations/integration-config.service';
import { WorkerConfig } from '../config/worker-config.service';

export interface ExpoMessage {
  to: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  sound?: 'default' | null;
  priority?: 'default' | 'normal' | 'high';
  channelId?: string;
}

export type ExpoTicket =
  { status: 'ok'; id: string } | { status: 'error'; message: string; details?: { error?: string } };
export type ExpoReceipt =
  { status: 'ok' } | { status: 'error'; message: string; details?: { error?: string } };

/** Expo push API bir so'rovda ko'pi bilan 100 ta xabar qabul qiladi. */
export const EXPO_BATCH = 100;
export const isExpoToken = (t: string) => /^(ExponentPushToken|ExpoPushToken)\[[^\]]+\]$/.test(t);

export type FetchFn = typeof fetch;

/**
 * Expo Push (iOS — APNs, Android — FCM, Expo orqali). Xabarlar ≤100 tadan; 429/5xx — vaqtinchalik xato
 * (vazifa qayta uriniladi), `DeviceNotRegistered` — token bekor qilinadi.
 */
@Injectable()
export class ExpoPushClient {
  fetchFn: FetchFn = (...a) => fetch(...a);

  constructor(
    private readonly config: WorkerConfig,
    private readonly integrations: IntegrationConfigService,
  ) {}

  /** Expo access token — seyf `push.expo` (admin panel) > env `EXPO_ACCESS_TOKEN`. */
  private async headers(): Promise<Record<string, string>> {
    const h: Record<string, string> = {
      'content-type': 'application/json',
      accept: 'application/json',
      'accept-encoding': 'gzip, deflate',
    };
    const token = (await this.integrations.get('push.expo')).accessToken;
    if (token) h.authorization = `Bearer ${token}`;
    return h;
  }

  async send(messages: ExpoMessage[]): Promise<ExpoTicket[]> {
    const tickets: ExpoTicket[] = [];
    for (let i = 0; i < messages.length; i += EXPO_BATCH) {
      const batch = messages.slice(i, i + EXPO_BATCH);
      const res = await this.fetchFn(this.config.get('EXPO_PUSH_URL'), {
        method: 'POST',
        headers: await this.headers(),
        body: JSON.stringify(batch),
        signal: AbortSignal.timeout(15_000),
      });
      if (res.status === 429 || res.status >= 500) throw new Error(`expo push: HTTP ${res.status}`);
      const json = (await res.json().catch(() => ({}))) as {
        data?: ExpoTicket[];
        errors?: { message: string }[];
      };
      if (!res.ok || !Array.isArray(json.data)) {
        // So'rov butunlay rad etildi (masalan noto'g'ri token formati) — har xabar xato.
        const msg = json.errors?.[0]?.message ?? `HTTP ${res.status}`;
        tickets.push(...batch.map(() => ({ status: 'error' as const, message: msg })));
        continue;
      }
      tickets.push(...json.data);
    }
    return tickets;
  }

  async receipts(ids: string[]): Promise<Record<string, ExpoReceipt>> {
    const out: Record<string, ExpoReceipt> = {};
    for (let i = 0; i < ids.length; i += 1000) {
      const res = await this.fetchFn(this.config.get('EXPO_RECEIPTS_URL'), {
        method: 'POST',
        headers: await this.headers(),
        body: JSON.stringify({ ids: ids.slice(i, i + 1000) }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) throw new Error(`expo receipts: HTTP ${res.status}`);
      const json = (await res.json()) as { data?: Record<string, ExpoReceipt> };
      Object.assign(out, json.data ?? {});
    }
    return out;
  }
}
