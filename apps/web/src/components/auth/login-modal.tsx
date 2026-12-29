'use client';

import { useTranslations } from 'next-intl';
import { useEffect } from 'react';
import { Modal } from '@/components/ui/modal';
import { useAuth } from '@/stores/auth';
import { useUi } from '@/stores/ui';
import { AuthForm } from './auth-form';

export function LoginModal() {
  const t = useTranslations('auth');
  const open = useUi((s) => s.loginOpen);
  const reason = useUi((s) => s.loginReason);
  const close = useUi((s) => s.closeLogin);
  const status = useAuth((s) => s.status);
  // Sessiya hali tiklanayotgan paytda bosilsa oyna kutadi: foydalanuvchi kirgan bo'lib chiqsa umuman ko'rinmaydi.
  useEffect(() => {
    if (status === 'authenticated') close();
  }, [status, close]);
  return (
    <Modal
      open={open && status === 'anonymous'}
      onClose={close}
      title={reason === 'play' ? t('modalTitle') : t('title')}
      description={reason === 'play' ? t('modalSubtitle') : t('subtitle')}
    >
      <div className="mt-6">
        <AuthForm onSuccess={close} />
      </div>
    </Modal>
  );
}
