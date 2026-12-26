/**
 * Mock rejim (faqat EXPO_PUBLIC_USE_MOCKS=true): tinglovchi "personasi" — bepul / Premium / sinov. Ekran rasmlari
 * va qo'lda sinov uchun: `EXPO_PUBLIC_MOCK_PERSONA=free|premium|trial|family|past_due`; expo web'da `?persona=...` (localStorage'ga
 * yoziladi). `family` — faol "Oila" obunasi egasi, `past_due` — to'lovi kechikkan obuna. Tanlanmagan — `free` (avvalgi mock xatti-harakati: bepul tarif).
 */
export type MockPersona = 'free' | 'premium' | 'trial' | 'family' | 'past_due';
const KEY = 'zv-mock-persona';
const PERSONAS: readonly unknown[] = ['free', 'premium', 'trial', 'family', 'past_due'];
const isPersona = (v: unknown): v is MockPersona => PERSONAS.includes(v);
/** Sinov personasida qolgan kunlar. */
export const MOCK_TRIAL_DAYS_LEFT = 12;

/**
 * Ilova ochilishida (mock rejim, `api/index.ts`): URL'dagi `?persona=` localStorage'ga yoziladi. Avval persona faqat
 * entitlement so'rovida o'qilardi — kirishdan keyin URL'da parametr qolmagani uchun `/login?persona=` e'tiborsiz qolardi.
 */
export function captureMockPersona(): MockPersona {
  return mockPersona();
}

export function mockPersona(): MockPersona {
  const g = globalThis as {
    location?: { search?: string };
    localStorage?: { getItem(k: string): string | null; setItem(k: string, v: string): void };
  };
  try {
    const q = g.location?.search ? new URLSearchParams(g.location.search).get('persona') : null;
    if (isPersona(q)) g.localStorage?.setItem(KEY, q);
    const v = g.localStorage?.getItem(KEY);
    if (isPersona(v)) return v;
  } catch {
    /* native: localStorage yo'q */
  }
  const env = process.env.EXPO_PUBLIC_MOCK_PERSONA;
  return isPersona(env) ? env : 'free';
}

/** Persona bo'yicha `GET /player/entitlements` maydonlari. */
export function mockPersonaEntitlement(now = Date.now()): {
  premium: boolean;
  shuffleOnly: boolean;
  trialEndsAt: string | null;
} {
  const p = mockPersona();
  if (p === 'free') return { premium: false, shuffleOnly: true, trialEndsAt: null };
  return {
    premium: true,
    shuffleOnly: false,
    trialEndsAt:
      p === 'trial'
        ? new Date(now + MOCK_TRIAL_DAYS_LEFT * 86_400_000 - 3_600_000).toISOString()
        : null,
  };
}
