'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Button } from './button';
import { Modal } from './modal';

interface ConfirmDialogProps {
  open: boolean;
  onClose(): void;
  /** Tasdiqlanganda; Promise bo'lsa yakunlangunicha tugma "yuklanmoqda" holatida. */
  onConfirm(): void | Promise<void>;
  title: string;
  description?: string;
  confirmLabel: string;
  /** Qaytarib bo'lmaydigan amal (qizil tugma). */
  destructive?: boolean;
}

/** Xavfli amallar (o'chirish, chiqarish) uchun tasdiqlash oynasi. Fokus "Bekor qilish" tugmasida boshlanadi. */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel,
  destructive = true,
}: ConfirmDialogProps) {
  const t = useTranslations('common');
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
    setBusy(true);
    try {
      await onConfirm();
      onClose();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={open} onClose={onClose} title={title} description={description}>
      <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="ghost" onClick={onClose} data-autofocus>
          {t('cancel')}
        </Button>
        <Button
          variant="primary"
          loading={busy}
          onClick={() => void confirm()}
          className={
            destructive
              ? 'bg-danger-strong text-white shadow-none hover:brightness-95 focus-visible:outline-danger'
              : undefined
          }
          data-testid="confirm-action"
        >
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}
