'use client';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import type { AdvertiserView } from '@zornavo/shared';
import {
  Button,
  DataTable,
  Dialog,
  DialogContent,
  Field,
  Input,
  PageHeader,
  Select,
  StatusBadge,
  formatDate,
  toast,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { gapsApi } from '@/lib/api-ext/gaps';
import { errorText } from '@/lib/api-ext/error-text';
import { advertiserErrors, toAdvertiserInput, type AdvertiserForm } from '@/lib/advertiser-form';

const EMPTY: AdvertiserForm = {
  name: '',
  legalName: '',
  taxId: '',
  contactEmail: '',
  contactPhone: '',
  status: 'active',
};

/** Reklama beruvchilar (GET/POST /admin/advertisers, PATCH /admin/advertisers/:id). */
export default function AdvertisersPage() {
  const { t, locale } = useT();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['advertisers'], queryFn: () => gapsApi().advertisers() });
  const [edit, setEdit] = useState<{ id: string | null; form: AdvertiserForm } | null>(null);
  const [busy, setBusy] = useState(false);
  const errs = edit ? advertiserErrors(edit.form) : {};
  const save = async () => {
    if (!edit || Object.keys(errs).length) return;
    setBusy(true);
    try {
      const body = toAdvertiserInput(edit.form);
      if (edit.id) await gapsApi().updateAdvertiser(edit.id, body);
      else await gapsApi().createAdvertiser(body);
      toast.success(edit.id ? t('common.saved') : t('common.created'));
      setEdit(null);
      await qc.invalidateQueries({ queryKey: ['advertisers'] });
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setBusy(false);
    }
  };
  const open = (a?: AdvertiserView) =>
    setEdit(
      a
        ? {
            id: a.id,
            form: {
              name: a.name,
              legalName: a.legalName ?? '',
              taxId: a.taxId ?? '',
              contactEmail: a.contactEmail ?? '',
              contactPhone: a.contactPhone ?? '',
              status: a.status,
            },
          }
        : { id: null, form: EMPTY },
    );
  const f = edit?.form;
  const set = (p: Partial<AdvertiserForm>) =>
    edit && setEdit({ ...edit, form: { ...edit.form, ...p } });
  return (
    <>
      <PageHeader
        title={t('xGaps.advertisers.title')}
        description={t('xGaps.advertisers.subtitle')}
        actions={
          <Button onClick={() => open()}>
            <Plus /> {t('xGaps.advertisers.add')}
          </Button>
        }
      />
      <DataTable<AdvertiserView>
        label={t('xGaps.advertisers.title')}
        rows={q.data}
        loading={q.isLoading}
        error={q.error}
        onRetry={() => q.refetch()}
        getRowId={(a) => a.id}
        storageKey="admin-advertisers"
        searchText={(a) => `${a.name} ${a.legalName ?? ''} ${a.taxId ?? ''}`}
        filters={[
          {
            id: 'status',
            label: t('cols.status'),
            options: (['active', 'pending', 'suspended'] as const).map((s) => ({
              value: s,
              label: t(`xGaps.advertisers.status.${s}`),
            })),
            predicate: (a, v) => a.status === v,
          },
        ]}
        columns={[
          {
            id: 'name',
            header: t('cols.name'),
            primary: true,
            sortValue: (a) => a.name,
            cell: (a) => (
              <span className="flex flex-col">
                <span className="font-medium text-fg">{a.name}</span>
                {a.legalName && <span className="text-xs text-fg-subtle">{a.legalName}</span>}
              </span>
            ),
          },
          {
            id: 'stir',
            header: t('xGaps.advertisers.taxId'),
            cell: (a) => <span className="font-mono text-xs">{a.taxId ?? '—'}</span>,
            hideOnMobile: true,
          },
          {
            id: 'contact',
            header: t('xGaps.advertisers.contact'),
            cell: (a) => (
              <span className="flex flex-col text-xs text-fg-muted">
                <span>{a.contactEmail ?? '—'}</span>
                {a.contactPhone && <span>{a.contactPhone}</span>}
              </span>
            ),
            hideOnMobile: true,
          },
          {
            id: 'campaigns',
            header: t('xGaps.advertisers.campaigns'),
            align: 'right',
            sortValue: (a) => a.campaigns,
            cell: (a) => a.campaigns,
          },
          {
            id: 'created',
            header: t('cols.created'),
            sortValue: (a) => a.createdAt,
            cell: (a) => formatDate(a.createdAt, locale),
            hideOnMobile: true,
          },
          {
            id: 'status',
            header: t('cols.status'),
            cell: (a) => <StatusBadge status={a.status} />,
          },
        ]}
        rowActions={(a) => (
          <Button size="sm" variant="ghost" onClick={() => open(a)}>
            <Pencil /> {t('common.edit')}
          </Button>
        )}
      />
      <Dialog open={!!edit} onOpenChange={(o) => !o && !busy && setEdit(null)}>
        <DialogContent
          title={edit?.id ? t('xGaps.advertisers.edit') : t('xGaps.advertisers.add')}
          closeLabel={t('common.close')}
          footer={
            <>
              <Button variant="secondary" disabled={busy} onClick={() => setEdit(null)}>
                {t('common.cancel')}
              </Button>
              <Button
                disabled={Object.keys(errs).length > 0}
                loading={busy}
                onClick={() => void save()}
              >
                {t('common.save')}
              </Button>
            </>
          }
        >
          {f && (
            <div className="grid gap-4">
              <Field
                label={t('cols.name')}
                error={f.name && errs.name ? t('xGaps.advertisers.errors.name') : undefined}
              >
                <Input
                  value={f.name}
                  maxLength={200}
                  onChange={(e) => set({ name: e.target.value })}
                />
              </Field>
              <Field label={t('xGaps.advertisers.legalName')} optionalLabel={t('common.optional')}>
                <Input
                  value={f.legalName}
                  maxLength={255}
                  onChange={(e) => set({ legalName: e.target.value })}
                />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label={t('xGaps.advertisers.taxId')}
                  optionalLabel={t('common.optional')}
                  error={errs.taxId ? t('xGaps.advertisers.errors.taxId') : undefined}
                >
                  <Input
                    inputMode="numeric"
                    value={f.taxId}
                    maxLength={14}
                    onChange={(e) => set({ taxId: e.target.value.replace(/\D/g, '') })}
                  />
                </Field>
                <Field label={t('cols.status')}>
                  <Select
                    value={f.status}
                    onValueChange={(v) => set({ status: v as AdvertiserForm['status'] })}
                    options={(['active', 'pending', 'suspended'] as const).map((s) => ({
                      value: s,
                      label: t(`xGaps.advertisers.status.${s}`),
                    }))}
                  />
                </Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label={t('cols.email')}
                  optionalLabel={t('common.optional')}
                  error={errs.contactEmail ? t('validation.email') : undefined}
                >
                  <Input
                    type="email"
                    value={f.contactEmail}
                    maxLength={254}
                    onChange={(e) => set({ contactEmail: e.target.value.trim() })}
                  />
                </Field>
                <Field
                  label={t('cols.phone')}
                  optionalLabel={t('common.optional')}
                  error={errs.contactPhone ? t('xGaps.advertisers.errors.phone') : undefined}
                >
                  <Input
                    inputMode="tel"
                    value={f.contactPhone}
                    placeholder="+998901234567"
                    maxLength={16}
                    onChange={(e) => set({ contactPhone: e.target.value.replace(/[^\d+]/g, '') })}
                  />
                </Field>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
