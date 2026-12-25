'use client';

import { useTranslations } from 'next-intl';
import { Modal } from '@/components/ui/modal';
import { useAuth } from '@/stores/auth';
import { toast } from '@/stores/toast';
import { useUi } from '@/stores/ui';
import { MfaChallenge } from './mfa-challenge';

/**
 * Global 2FA oynasi (SEC2-N01): sahifa yangilanganda yoki istalgan so'rov `403 MFA_REQUIRED` qaytarganda ochiladi.
 * Kirish oynasi ochiq bo'lsa, u o'zining ichki 2FA bosqichini ko'rsatadi — bu oyna yashirinadi.
 */
export function MfaModal() {
  const t = useTranslations('mfa');
  const pending = useAuth((s) => s.mfaPending);
  const cancelMfa = useAuth((s) => s.cancelMfa);
  const loginOpen = useUi((s) => s.loginOpen);
  return (
    <Modal
      open={pending && !loginOpen}
      onClose={() => void cancelMfa()}
      title={t('title')}
      description={t('subtitle')}
    >
      <div className="mt-6">
        <MfaChallenge
          onDone={(s) => toast({ message: t('success', { name: s.user.displayName }) })}
        />
      </div>
    </Modal>
  );
}
