import type { TelegramBotStartResult } from '@zornavo/shared';
import { create } from 'zustand';

/** Kirish ekranlari orasidagi vaqtinchalik holat (xotirada, diskka yozilmaydi). */
interface AuthFlowState {
  phone: string | null;
  sentAt: number;
  resendAfterSec: number;
  /** Telegram bot orqali kirish boshlangan (kod SMS emas, botdan keladi). */
  telegram: TelegramBotStartResult | null;
  setTelegram(r: TelegramBotStartResult): void;
  setSent(phone: string, sentAt: number, resendAfterSec: number): void;
  setPhone(phone: string): void;
  clear(): void;
}

export const useAuthFlow = create<AuthFlowState>()((set) => ({
  phone: null,
  sentAt: 0,
  resendAfterSec: 60,
  telegram: null,
  setTelegram: (telegram) => set({ telegram }),
  setSent: (phone, sentAt, resendAfterSec) =>
    set({ phone, sentAt, resendAfterSec, telegram: null }),
  setPhone: (phone) => set({ phone }),
  clear: () => set({ phone: null, sentAt: 0, resendAfterSec: 60, telegram: null }),
}));
