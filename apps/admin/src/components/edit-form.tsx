'use client';
import { useState, type ReactNode } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { LOCALES, type Locale } from '@zornavo/shared';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  Field,
  Input,
  LOCALE_LABELS,
  toast,
} from '@zornavo/panel-ui';
import { errorText } from '@/lib/api-ext/error-text';
import type { Localized } from '@/lib/edit-forms';
import { useT } from '@/lib/i18n';

/** Qatordagi qalamcha: nomi `aria-label`da, ustiga borilganda "Tahrirlash". */
export function EditButton({
  name,
  onClick,
  title,
}: {
  name: string;
  onClick: () => void;
  title?: string;
}) {
  const { t } = useT();
  const text = title ?? t('common.edit');
  return (
    <Button
      size="icon-sm"
      className="[@media(pointer:coarse)]:min-w-11"
      variant="ghost"
      title={text}
      aria-label={`${text}: ${name}`}
      onClick={onClick}
    >
      <Pencil />
    </Button>
  );
}
export function DeleteButton({
  name,
  onClick,
  title,
}: {
  name: string;
  onClick: () => void;
  title?: string;
}) {
  const { t } = useT();
  const text = title ?? t('common.delete');
  return (
    <Button
      size="icon-sm"
      className="[@media(pointer:coarse)]:min-w-11"
      variant="danger-ghost"
      title={text}
      aria-label={`${text}: ${name}`}
      onClick={onClick}
    >
      <Trash2 />
    </Button>
  );
}

/**
 * Qo'shish/tahrirlash oynasi: saqlash paytida yopilmaydi, xato bo'lsa ochiq qoladi va yozilganlar yo'qolmaydi.
 * `onSave` xato tashlasa — matni ko'rsatiladi; tugasa — oyna yopiladi.
 */
export function FormDialog({
  title,
  description,
  isNew,
  valid,
  onSave,
  onClose,
  saveLabel,
  children,
}: {
  title: string;
  description?: ReactNode;
  isNew?: boolean;
  valid: boolean;
  onSave: () => Promise<unknown>;
  onClose: () => void;
  saveLabel?: string;
  children: ReactNode;
}) {
  const { t } = useT();
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!valid || busy) return;
    setBusy(true);
    try {
      await onSave();
      onClose();
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        className="sm:max-w-xl"
        title={title}
        description={description}
        closeLabel={t('common.close')}
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button disabled={!valid} loading={busy} onClick={() => void save()}>
              {saveLabel ?? t(isNew ? 'common.create' : 'common.save')}
            </Button>
          </>
        }
      >
        <div className="grid gap-4">{children}</div>
      </DialogContent>
    </Dialog>
  );
}

/** Bir nechta variantni belgilash (tillar, tariflar, rollar, joylar). */
export function CheckGroup<T extends string>({
  legend,
  hint,
  options,
  value,
  onChange,
}: {
  legend: string;
  hint?: ReactNode;
  options: { value: T; label: string; disabled?: boolean }[];
  value: T[];
  onChange: (v: T[]) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-medium text-fg">{legend}</legend>
      <div className="flex flex-wrap gap-x-5">
        {options.map((o) => (
          <label
            key={o.value}
            className="flex min-h-9 items-center gap-2 text-sm text-fg-muted [@media(pointer:coarse)]:min-h-11"
          >
            <Checkbox
              checked={value.includes(o.value)}
              disabled={o.disabled}
              aria-label={o.label}
              onCheckedChange={(v) =>
                onChange(v === true ? [...value, o.value] : value.filter((x) => x !== o.value))
              }
            />
            {o.label}
          </label>
        ))}
      </div>
      {hint && <p className="mt-1 text-xs text-fg-subtle">{hint}</p>}
    </fieldset>
  );
}

/** Tillar va har tanlangan til uchun sarlavha. */
export function LocalizedTitles({
  label,
  title,
  locales,
  maxLength = 200,
  onTitle,
  onLocales,
}: {
  label: string;
  title: Localized;
  locales: Locale[];
  maxLength?: number;
  onTitle: (v: Localized) => void;
  onLocales?: (v: Locale[]) => void;
}) {
  const { t } = useT();
  return (
    <>
      {onLocales && (
        <CheckGroup
          legend={t('xEdit.locales')}
          options={LOCALES.map((l) => ({ value: l, label: LOCALE_LABELS[l].name }))}
          value={locales}
          onChange={onLocales}
        />
      )}
      {LOCALES.filter((l) => locales.includes(l)).map((l) => (
        <Field key={l} label={`${label} (${LOCALE_LABELS[l].short})`}>
          <Input
            value={title[l]}
            maxLength={maxLength}
            onChange={(e) => onTitle({ ...title, [l]: e.target.value })}
          />
        </Field>
      ))}
    </>
  );
}
