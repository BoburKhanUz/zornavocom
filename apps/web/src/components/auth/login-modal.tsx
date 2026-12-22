'use client';

import { useTranslations } from 'next-intl';
import { Modal } from '@/components/ui/modal';
import { useUi } from '@/stores/ui';
import { AuthForm } from './auth-form';

export function LoginModal() {
  const t = useTranslations('auth');
  const open = useUi((s) => s.loginOpen);
  const reason = useUi((s) => s.loginReason);
  const close = useUi((s) => s.closeLogin);
  return (
    <Modal
      open={open}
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
