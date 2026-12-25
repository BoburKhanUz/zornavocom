/** Kirish usullari: UI qoidalari (API qoidalari bilan bir xil) — sof funksiyalar, testlanadi. */
import type { AuthProvider, IdentityInfo } from '@zornavo/shared';

/** Ro'yxat tartibi (bog'lash bloki ham shu tartibda). */
export const PROVIDER_ORDER: AuthProvider[] = ['phone', 'email', 'google', 'apple', 'telegram'];
export type SocialProvider = 'google' | 'apple' | 'telegram';

/** Uzish mumkinmi: qolganlar orasida kamida bitta TASDIQLANGAN usul bo'lishi shart (API qoidasi bilan bir xil). */
export function canUnlink(list: IdentityInfo[], id: string): boolean {
  return list.some((i) => i.id !== id && i.verified !== false);
}

/** Hali bog'lanmagan (va shu muhitda mavjud) provayderlar. */
export function missingProviders(
  list: IdentityInfo[],
  available: Record<SocialProvider, boolean>,
): AuthProvider[] {
  const have = new Set(list.map((i) => i.provider));
  return PROVIDER_ORDER.filter(
    (p) => !have.has(p) && (p === 'phone' || p === 'email' || available[p as SocialProvider]),
  );
}

export type StepUpMethod = 'sms' | 'password' | 'totp' | SocialProvider;

/** Joriy foydalanuvchi uchun mavjud step-up usullari (tasdiqlangan identifikatorlardan). */
export function stepUpMethods(
  list: IdentityInfo[],
  available: Record<SocialProvider, boolean>,
  forceTotp: boolean,
): StepUpMethod[] {
  if (forceTotp) return ['totp'];
  const verified = (p: AuthProvider) => list.some((i) => i.provider === p && i.verified !== false);
  const out: StepUpMethod[] = [];
  if (verified('phone')) out.push('sms');
  if (verified('email')) out.push('password');
  for (const p of ['google', 'apple', 'telegram'] as const)
    if (verified(p) && available[p]) out.push(p);
  return out;
}
