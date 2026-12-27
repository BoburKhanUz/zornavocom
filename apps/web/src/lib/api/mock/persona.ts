/**
 * Mock rejim (faqat dev/demo): tinglovchi "personasi" — bepul / Premium / sinov. Ekran rasmlari va qo'lda sinov uchun:
 * `?persona=free|premium|trial` (localStorage'ga yoziladi) yoki `NEXT_PUBLIC_MOCK_PERSONA`. Tanlanmagan — `null`
 * (mock foydalanuvchining o'z `premium` belgisi ishlatiladi).
 */
export type MockPersona = 'free' | 'premium' | 'trial';
const KEY = 'zv-mock-persona';
const isPersona = (v: unknown): v is MockPersona =>
  v === 'free' || v === 'premium' || v === 'trial';
/** Sinov personasida qolgan kunlar. */
export const MOCK_TRIAL_DAYS_LEFT = 12;

export function mockPersona(): MockPersona | null {
  if (typeof window !== 'undefined') {
    try {
      const q = new URLSearchParams(window.location.search).get('persona');
      if (isPersona(q)) window.localStorage.setItem(KEY, q);
      const v = window.localStorage.getItem(KEY);
      if (isPersona(v)) return v;
    } catch {
      /* localStorage yo'q */
    }
  }
  const env = process.env.NEXT_PUBLIC_MOCK_PERSONA;
  return isPersona(env) ? env : null;
}

/** Persona bo'yicha huquqlar (persona yo'q — `fallbackPremium`). */
export function mockPersonaEntitlement(fallbackPremium: boolean): {
  premium: boolean;
  trialEndsAt: string | null;
} {
  const p = mockPersona();
  if (p === 'trial')
    return {
      premium: true,
      trialEndsAt: new Date(
        Date.now() + MOCK_TRIAL_DAYS_LEFT * 86_400_000 - 3_600_000,
      ).toISOString(),
    };
  if (p === 'premium') return { premium: true, trialEndsAt: null };
  if (p === 'free') return { premium: false, trialEndsAt: null };
  return { premium: fallbackPremium, trialEndsAt: null };
}
