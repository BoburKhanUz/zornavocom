/**
 * 2FA zaxira kodlari (xodimlar — admin, studio jamoasi — va 2FA yoqqan tinglovchilar).
 *
 * - 2FA yoqilganda `mfa_recovery_code_count` (settings, standart 10) ta bir martalik kod beriladi (faqat xesh saqlanadi),
 *   bir marta ko'rsatiladi (nusxa olish / yuklab olish).
 * - Qayta yaratish: `POST /auth/mfa/recovery-codes` (step-up talab qilinadi) — eski kodlar bekor bo'ladi.
 * - Kirishda TOTP o'rniga: `POST /auth/mfa/verify` (`code: "xxxx-xxxx"`). Ishlatilganda audit + email/push xabar.
 * - Qayta tasdiqlashda (step-up) ham: `POST /auth/step-up` `{ method: 'totp', code: "xxxx-xxxx" }` (audit konteksti `step_up`).
 * - Holat: `GET /auth/mfa/recovery-codes` — qolgan kodlar soni (kodlarning o'zi hech qachon qaytarilmaydi).
 */
import { z } from 'zod';

/** Zaxira kod formati (`abcd-1234`); kiritishda registr, bo'shliq va chiziqcha e'tiborsiz. */
export const RECOVERY_CODE_RE = /^[a-z0-9]{4}-[a-z0-9]{4}$/;

export const mfaRecoveryStatusSchema = z.object({
  /** Foydalanuvchida tasdiqlangan 2FA omili bor. */
  mfaEnabled: z.boolean(),
  /** Ishlatilmagan zaxira kodlar soni. */
  remaining: z.number().int().nonnegative(),
  /** Oxirgi yaratilgan to'plamdagi kodlar soni. */
  total: z.number().int().nonnegative(),
  /** To'plam yaratilgan vaqt (yo'q bo'lsa null). */
  generatedAt: z.string().nullable(),
  /** Qolgan kodlar shu sondan kam bo'lsa klient ogohlantiradi (`mfa_recovery_low_threshold`). */
  lowThreshold: z.number().int().nonnegative(),
});
export type MfaRecoveryStatus = z.infer<typeof mfaRecoveryStatusSchema>;

/** `POST /auth/mfa/verify` javobidagi qo'shimcha (zaxira kod bilan kirilganda). */
export const MFA_VERIFY_METHODS = ['totp', 'recovery'] as const;
export type MfaVerifyMethod = (typeof MFA_VERIFY_METHODS)[number];

/** Admin: foydalanuvchi/xodim 2FA holati (`GET /admin/users/:id` → `mfa`). */
export const adminUserMfaSchema = z.object({
  enabled: z.boolean(),
  /** Qolgan zaxira kodlar (2FA yoqilmagan bo'lsa null). */
  recoveryCodesRemaining: z.number().int().nonnegative().nullable(),
  recoveryCodesGeneratedAt: z.string().nullable(),
});
export type AdminUserMfa = z.infer<typeof adminUserMfaSchema>;

export const MFA_RECOVERY_ENDPOINTS = {
  status: '/auth/mfa/recovery-codes',
  regenerate: '/auth/mfa/recovery-codes',
} as const;

/** Yuklab olinadigan matn fayli (klientlar bir xil formatda yaratadi). Sarlavha — chaqiruvchi tarjimasi. */
export function recoveryCodesFileText(
  codes: readonly string[],
  header: string,
  generatedAt: Date = new Date(),
): string {
  return [
    header,
    generatedAt.toISOString(),
    '',
    ...codes.map((c, i) => `${String(i + 1).padStart(2, '0')}. ${c}`),
    '',
  ].join('\n');
}
