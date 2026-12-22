import { create } from 'zustand';

/** Kirish ekranlari orasidagi vaqtinchalik holat (xotirada, diskka yozilmaydi). */
interface AuthFlowState {
  phone: string | null;
  sentAt: number;
  resendAfterSec: number;
  setSent(phone: string, sentAt: number, resendAfterSec: number): void;
  setPhone(phone: string): void;
  clear(): void;
}

export const useAuthFlow = create<AuthFlowState>()((set) => ({
  phone: null,
  sentAt: 0,
  resendAfterSec: 60,
  setSent: (phone, sentAt, resendAfterSec) => set({ phone, sentAt, resendAfterSec }),
  setPhone: (phone) => set({ phone }),
  clear: () => set({ phone: null, sentAt: 0, resendAfterSec: 60 }),
}));
