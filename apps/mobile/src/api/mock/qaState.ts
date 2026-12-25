import type { TransportResponse } from '../client';

/**
 * Mock rejim (faqat EXPO_PUBLIC_USE_MOCKS=true): ekran holatlarini majburan ko'rsatish — yuklanish / bo'sh / xato.
 * Mobil QA (scripts/mobile-qa) web'da `localStorage['zv-mock-state']`, native'da `EXPO_PUBLIC_MOCK_STATE` orqali yoqadi.
 * Sessiya va sozlamalar so'rovlariga tegmaydi — aks holda ilovaning o'zi ochilmaydi.
 */
export type MockState = 'normal' | 'loading' | 'empty' | 'error';
export const MOCK_STATE_KEY = 'zv-mock-state';

const isState = (v: unknown): v is MockState =>
  v === 'loading' || v === 'empty' || v === 'error' || v === 'normal';

export function mockState(): MockState {
  const g = globalThis as { localStorage?: { getItem(k: string): string | null } };
  try {
    const v = g.localStorage?.getItem(MOCK_STATE_KEY);
    if (isState(v)) return v;
  } catch {
    /* native: localStorage yo'q */
  }
  const env = process.env.EXPO_PUBLIC_MOCK_STATE;
  return isState(env) ? env : 'normal';
}

const UNTOUCHED = /^\/?(me$|settings|player\/|legal|app\/|me\/legal|ads)/;

const emptied = (v: unknown): unknown => {
  // Obyektlar ro'yxati bo'shatiladi; ranglar juftligi kabi oddiy qiymatlar ro'yxati qoladi (sxema buzilmasin).
  if (Array.isArray(v)) return v.some((x) => typeof x === 'object') ? [] : v;
  if (v && typeof v === 'object')
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, emptied(x)]));
  return v;
};

/** Kontent (GET) so'rovlari javobini tanlangan holatga almashtiradi. */
export async function applyMockState(
  req: { method: string; path: string },
  next: () => Promise<TransportResponse>,
  state: MockState = mockState(),
): Promise<TransportResponse> {
  if (state === 'normal' || req.method !== 'GET' || UNTOUCHED.test(req.path.replace(/^\//, '')))
    return next();
  if (state === 'loading') return new Promise<TransportResponse>(() => undefined);
  if (state === 'error')
    return {
      status: 500,
      body: { statusCode: 500, code: 'INTERNAL_ERROR', message: 'QA: majburiy xato' },
    };
  const res = await next();
  return { ...res, body: emptied(res.body) };
}
