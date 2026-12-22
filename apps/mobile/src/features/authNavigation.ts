import { router } from 'expo-router';
import { i18n } from '@/i18n';
import { useAuth } from '@/stores/auth';
import { useAuthFlow } from '@/stores/authFlow';
import { toast } from '@/stores/toast';
import type { LoginResult } from '@/auth/flows';

/** Kirish muvaffaqiyatli bo'lgach: ism so'rash yoki auth oqimini yopib, kutilayotgan amalni bajarish. */
export function completeLogin(res: Extract<LoginResult, { kind: 'ok' | 'mfa_required' }>) {
  // SEC2-N01: 2FA yoqilgan akkaunt — avval 2FA ekrani (auth stekida, `replace` bilan).
  if (res.kind === 'mfa_required') {
    router.replace('/mfa');
    return;
  }
  useAuth.getState().signedIn(res.user);
  if (res.needsName) {
    router.replace('/name');
    return;
  }
  closeAuth();
  if (res.user.displayName) toast({ message: i18n.t('toast.welcome', { name: res.user.displayName.split(' ')[0] }), tone: 'success' });
}

/**
 * Auth ekranlari bir-birini `replace` qiladi, shuning uchun (auth) stekida doim bitta ekran bo'ladi:
 * yopish = bitta orqaga qadam (foydalanuvchi qayerdan kelgan bo'lsa, o'sha yerga qaytadi).
 */
export function closeAuth() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
  setTimeout(() => {
    useAuthFlow.getState().clear();
    useAuth.getState().runPendingAction();
  }, 350);
}
