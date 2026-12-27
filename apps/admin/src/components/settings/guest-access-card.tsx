'use client';
import { useState } from 'react';
import { Globe, Info, Smartphone, Store } from 'lucide-react';
import {
  Badge,
  Callout,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  Switch,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';

export type GuestAccessField = 'guestAccessWeb' | 'guestAccessMobile';

interface Props {
  /** Forma qiymatlari (saqlanmagan o'zgarish bilan). */
  value: Record<GuestAccessField, boolean>;
  /** API'dagi joriy (saqlangan) qiymatlar — holat belgilari shulardan. */
  saved: Record<GuestAccessField, boolean>;
  onChange: (field: GuestAccessField, next: boolean) => void;
}

/**
 * "Mehmonlarga kirish" — web sayt va mobil ilova uchun alohida "faqat akkaunt bilan" rejimi
 * (`guest_access_web` / `guest_access_mobile`). Har bir almashtirish tasdiqlash dialogi orqali; saqlash — to'rt ko'z.
 */
export function GuestAccessCard({ value, saved, onChange }: Props) {
  const { t } = useT();
  const [confirm, setConfirm] = useState<{ field: GuestAccessField; next: boolean } | null>(null);
  const rows: { field: GuestAccessField; label: string; hint: string; icon: typeof Globe }[] = [
    {
      field: 'guestAccessWeb',
      label: t('settings.guestAccess.web'),
      hint: t('settings.guestAccess.webHint'),
      icon: Globe,
    },
    {
      field: 'guestAccessMobile',
      label: t('settings.guestAccess.mobile'),
      hint: t('settings.guestAccess.mobileHint'),
      icon: Smartphone,
    },
  ];
  const scope = confirm ? rows.find((r) => r.field === confirm.field)!.label : '';

  return (
    <Card>
      <CardHeader
        title={t('settings.guestAccess.title')}
        description={t('settings.guestAccess.intro')}
      />
      <ul className="divide-y divide-line border-y border-line">
        {rows.map(({ field, label, hint, icon: Icon }) => {
          const id = `guest-${field}`;
          const dirty = value[field] !== saved[field];
          return (
            <li key={field} className="flex items-center gap-4 p-5" data-testid={id}>
              <span
                className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-white/5 text-fg-muted"
                aria-hidden
              >
                <Icon className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor={id} className="text-sm font-semibold text-fg">
                    {label}
                  </label>
                  <Badge tone={saved[field] ? 'success' : 'warning'} dot>
                    {saved[field]
                      ? t('settings.guestAccess.statusOpen')
                      : t('settings.guestAccess.statusClosed')}
                  </Badge>
                  {dirty && (
                    <Badge tone="accent">
                      {t('settings.guestAccess.unsaved', {
                        status: value[field]
                          ? t('settings.guestAccess.statusOpen')
                          : t('settings.guestAccess.statusClosed'),
                      })}
                    </Badge>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-fg-subtle">{hint}</p>
              </div>
              <Switch
                id={id}
                checked={value[field]}
                onCheckedChange={(next) => setConfirm({ field, next })}
                aria-label={t('settings.guestAccess.switchLabel', { scope: label })}
              />
            </li>
          );
        })}
      </ul>
      <CardBody className="flex flex-col gap-3">
        <Callout tone="info" icon={<Info />}>
          {t('settings.guestAccess.seoNote')}
        </Callout>
        <Callout tone="warning" icon={<Store />}>
          {t('settings.guestAccess.storeNote')}
        </Callout>
      </CardBody>
      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(o) => !o && setConfirm(null)}
        danger={confirm?.next === false}
        title={
          confirm?.next
            ? t('settings.guestAccess.confirmOpenTitle', { scope })
            : t('settings.guestAccess.confirmCloseTitle', { scope })
        }
        description={
          confirm?.next
            ? t('settings.guestAccess.confirmOpenBody', { scope })
            : t('settings.guestAccess.confirmCloseBody', { scope })
        }
        confirmLabel={
          confirm?.next
            ? t('settings.guestAccess.confirmOpen')
            : t('settings.guestAccess.confirmClose')
        }
        cancelLabel={t('common.cancel')}
        onConfirm={() => {
          if (confirm) onChange(confirm.field, confirm.next);
          setConfirm(null);
        }}
      >
        {confirm?.field === 'guestAccessMobile' && confirm.next === false && (
          <Callout tone="warning" icon={<Store />}>
            {t('settings.guestAccess.storeNote')}
          </Callout>
        )}
      </ConfirmDialog>
    </Card>
  );
}
