'use client';
import { useState } from 'react';
import { Checkbox, Field, Input, Select, toast } from '@zornavo/panel-ui';
import { getApi } from '@/lib/api';
import { isEmptyPatch, labelPatch, type LabelForm } from '@/lib/edit-forms';
import { useInvalidate } from '@/lib/hooks';
import { useT } from '@/lib/i18n';
import type { LabelRow } from '@/lib/mock-data';
import { FormDialog } from '@/components/edit-form';

/** Leybl nomi, STIR, holati va tasdiq belgisi. Egasi bu yerda almashmaydi. */
export function LabelDialog({ row, onClose }: { row: LabelRow; onClose: () => void }) {
  const { t } = useT();
  const invalidate = useInvalidate();
  const [initial] = useState<LabelForm>(() => ({
    name: row.name,
    inn: '',
    status: row.status,
    verified: row.verified ?? false,
  }));
  const [f, setF] = useState(initial);
  const name = f.name.trim();
  const nameOk = name.length >= 2 && name.length <= 160;
  const innOk = !f.inn || /^\d{9}$/.test(f.inn);
  const save = async () => {
    const patch = labelPatch(initial, f);
    if (isEmptyPatch(patch)) return;
    await getApi().update('labels', row.id, patch);
    toast.success(t('common.saved'));
    await invalidate('labels');
  };
  const statuses: { value: string; label: string }[] = [
    { value: 'active', label: t('status.active') },
    { value: 'suspended', label: t('xEdit.label.suspended') },
  ];
  return (
    <FormDialog
      title={t('xEdit.label.edit')}
      valid={nameOk && innOk}
      onSave={save}
      onClose={onClose}
    >
      <Field label={t('cols.name')} error={!nameOk ? t('xEdit.label.nameError') : undefined}>
        <Input
          value={f.name}
          maxLength={160}
          onChange={(e) => setF({ ...f, name: e.target.value })}
        />
      </Field>
      <Field
        label={t('xEdit.label.inn')}
        hint={row.inn ? t('xEdit.label.innHint', { inn: row.inn }) : t('xEdit.label.innEmpty')}
        error={!innOk ? t('xEdit.label.innError') : undefined}
      >
        <Input
          inputMode="numeric"
          autoComplete="off"
          value={f.inn}
          maxLength={9}
          onChange={(e) => setF({ ...f, inn: e.target.value.replace(/\D/g, '') })}
        />
      </Field>
      <Field label={t('cols.status')}>
        <Select
          value={f.status}
          onValueChange={(v) => setF({ ...f, status: v as LabelForm['status'] })}
          options={
            initial.status === 'pending'
              ? [{ value: 'pending', label: t('status.pending') }, ...statuses]
              : statuses
          }
        />
      </Field>
      <label className="flex min-h-11 items-center gap-2 text-sm text-fg">
        <Checkbox
          checked={f.verified}
          aria-label={t('catalog.verified')}
          onCheckedChange={(v) => setF({ ...f, verified: v === true })}
        />
        {t('catalog.verified')}
      </label>
    </FormDialog>
  );
}
