'use client';
import { useState } from 'react';
import { Plus, Sparkles, Star } from 'lucide-react';
import { LOCALES } from '@zornavo/shared';
import {
  Badge,
  Button,
  ConfirmDialog,
  DateTimeInput,
  Field,
  Input,
  LOCALE_LABELS,
  PageHeader,
  Select,
  StatusBadge,
  formatDateTime,
  toast,
} from '@zornavo/panel-ui';
import { getApi, isMockMode } from '@/lib/api';
import { errorText } from '@/lib/api-ext/error-text';
import { gapsApi, type PickOption } from '@/lib/api-ext/gaps';
import {
  changedFields,
  intIn,
  isEmptyPatch,
  premierePayload,
  type PremiereForm,
  type PremiereTarget,
} from '@/lib/edit-forms';
import { useInvalidate } from '@/lib/hooks';
import { useT } from '@/lib/i18n';
import type { PremiereRow } from '@/lib/mock-data';
import { DeleteButton, EditButton, FormDialog } from '@/components/edit-form';
import { EntityPicker } from '@/components/entity-picker';
import { ResourceTable } from '@/components/resource-table';

export default function PremieresPage() {
  const { t, locale } = useT();
  const invalidate = useInvalidate();
  const [editing, setEditing] = useState<PremiereRow | 'new' | null>(null);
  const [deleting, setDeleting] = useState<PremiereRow | null>(null);
  const remove = async (p: PremiereRow) => {
    try {
      await getApi().remove('premieres', p.id);
      await invalidate('premieres');
      toast.success(t('xEdit.deleted'));
      setDeleting(null);
    } catch (e) {
      toast.error(errorText(e, t));
    }
  };
  return (
    <>
      <PageHeader
        title={t('premieres.title')}
        description={t('premieres.subtitle')}
        actions={
          <Button onClick={() => setEditing('new')}>
            <Plus /> {t('premieres.add')}
          </Button>
        }
      />
      <ResourceTable
        resource="premieres"
        label={t('premieres.title')}
        searchText={(p) => `${p.title} ${p.artist}`}
        filters={[
          {
            id: 'kind',
            label: t('cols.type'),
            options: [
              { value: 'premiere', label: t('premieres.premiere') },
              { value: 'featured', label: t('premieres.featured') },
            ],
            predicate: (p, v) => p.kind === v,
          },
        ]}
        rowActions={(p) => (
          <>
            <EditButton name={p.title} onClick={() => setEditing(p)} />
            <DeleteButton name={p.title} onClick={() => setDeleting(p)} />
          </>
        )}
        initialSort={{ id: 'start', dir: 'asc' }}
        columns={[
          {
            id: 'title',
            header: t('cols.title'),
            primary: true,
            sortValue: (p) => p.title,
            cell: (p) => <span className="font-medium text-fg">{p.title}</span>,
          },
          { id: 'artist', header: t('cols.artist'), cell: (p) => p.artist },
          {
            id: 'kind',
            header: t('cols.type'),
            cell: (p) => (
              <Badge tone={p.kind === 'premiere' ? 'accent' : 'info'}>
                {p.kind === 'premiere' ? (
                  <Sparkles className="size-3" />
                ) : (
                  <Star className="size-3" />
                )}{' '}
                {p.kind === 'premiere' ? t('premieres.premiere') : t('premieres.featured')}
              </Badge>
            ),
          },
          {
            id: 'slot',
            header: t('premieres.slot'),
            align: 'right',
            sortValue: (p) => p.slot,
            cell: (p) => p.slot,
            hideOnMobile: true,
          },
          {
            id: 'start',
            header: t('ads.start'),
            sortValue: (p) => p.startsAt,
            cell: (p) => formatDateTime(p.startsAt, locale),
          },
          {
            id: 'end',
            header: t('ads.end'),
            sortValue: (p) => p.endsAt,
            cell: (p) => formatDateTime(p.endsAt, locale),
            hideOnMobile: true,
          },
          {
            id: 'status',
            header: t('cols.status'),
            cell: (p) => <StatusBadge status={p.status} />,
          },
        ]}
      />
      {editing && (
        <PremiereDialog
          key={editing === 'new' ? 'new' : editing.id}
          row={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={t('xEdit.deleteTitle', { name: deleting?.title ?? '' })}
        description={t('xEdit.premieres.deleteBody')}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        onConfirm={() => deleting && remove(deleting)}
      />
    </>
  );
}

const TARGETS: PremiereTarget[] = ['album', 'track', 'video'];
const searchTarget = async (type: PremiereTarget, q: string): Promise<PickOption[]> => {
  const api = gapsApi();
  if (type === 'album') return api.searchAlbums(q);
  if (type === 'track') return api.searchTracks(q);
  return (await api.videos(q))
    .slice(0, 20)
    .map((v) => ({ id: v.id, name: v.title, hint: v.artist ?? undefined }));
};

function PremiereDialog({ row, onClose }: { row: PremiereRow | null; onClose: () => void }) {
  const { t } = useT();
  const invalidate = useInvalidate();
  const [initial] = useState<PremiereForm>(() => ({
    kind: row?.kind ?? 'premiere',
    targetType: row?.targetType ?? 'album',
    targetId: row?.targetId ?? '',
    startsAt: row?.startsAt ?? '',
    endsAt: row?.endsAt ?? '',
    slot: String(row?.slot ?? 1),
    locale: (row?.locale as PremiereForm['locale'] | null | undefined) ?? 'all',
  }));
  const [f, setF] = useState(initial);
  const [target, setTarget] = useState<PickOption | null>(
    row ? { id: row.targetId, name: row.title, hint: row.artist } : null,
  );
  const base = premierePayload(initial);
  const next = premierePayload(f);
  const slotOk = intIn(f.slot, 1, 20) || (!!row && f.slot === initial.slot);
  const datesOk = !f.startsAt || !f.endsAt || f.endsAt > f.startsAt;
  const save = async () => {
    if (row) {
      const patch = changedFields(base, next);
      // Obyekt turi almashsa server id bilan birga tekshiradi — ikkalasi ham yuboriladi.
      if (patch.targetType) patch.targetId = next.targetId;
      if (isEmptyPatch(patch)) return;
      await getApi().update('premieres', row.id, {
        ...patch,
        ...(isMockMode() && target ? { title: target.name, artist: target.hint ?? '' } : {}),
      });
    } else {
      await getApi().create('premieres', {
        ...next,
        id: isMockMode() ? `pr_${Date.now()}` : '',
        title: target?.name ?? '',
        artist: target?.hint ?? '',
        status: 'scheduled',
      });
    }
    toast.success(t(row ? 'common.saved' : 'common.created'));
    await invalidate('premieres');
  };
  return (
    <FormDialog
      title={row ? t('xEdit.premieres.edit') : t('premieres.add')}
      isNew={!row}
      valid={!!f.targetId && !!f.startsAt && !!f.endsAt && datesOk && slotOk}
      onSave={save}
      onClose={onClose}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('cols.type')}>
          <Select
            value={f.kind}
            onValueChange={(v) => setF({ ...f, kind: v as PremiereForm['kind'] })}
            options={[
              { value: 'premiere', label: t('premieres.premiere') },
              { value: 'featured', label: t('premieres.featured') },
            ]}
          />
        </Field>
        <Field label={t('xEdit.premieres.target')}>
          <Select
            value={f.targetType}
            onValueChange={(v) => {
              setTarget(null);
              setF({ ...f, targetType: v as PremiereTarget, targetId: '' });
            }}
            options={TARGETS.map((x) => ({ value: x, label: t(`xEdit.premieres.targets.${x}`) }))}
          />
        </Field>
      </div>
      <div className="grid gap-1.5">
        <span className="text-sm font-medium text-fg">
          {t(`xEdit.premieres.targets.${f.targetType}`)}
        </span>
        <EntityPicker
          key={f.targetType}
          kind={f.targetType}
          value={target}
          label={t(`xEdit.premieres.targets.${f.targetType}`)}
          placeholder={t('common.searchPlaceholder')}
          search={(s) => searchTarget(f.targetType, s)}
          onChange={(v) => {
            setTarget(v);
            setF({ ...f, targetId: v?.id ?? '' });
          }}
        />
      </div>
      <Field label={t('ads.start')}>
        <DateTimeInput value={f.startsAt} onChange={(v) => setF({ ...f, startsAt: v })} />
      </Field>
      <Field label={t('ads.end')} error={!datesOk ? t('xEdit.datesInvalid') : undefined}>
        <DateTimeInput value={f.endsAt} onChange={(v) => setF({ ...f, endsAt: v })} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={t('premieres.slot')}
          hint={t('xEdit.premieres.slotHint')}
          error={!slotOk ? t('xEdit.range', { min: 1, max: 20 }) : undefined}
        >
          <Input
            inputMode="numeric"
            value={f.slot}
            onChange={(e) => setF({ ...f, slot: e.target.value })}
          />
        </Field>
        <Field label={t('cols.locale')}>
          <Select
            value={f.locale}
            onValueChange={(v) => setF({ ...f, locale: v as PremiereForm['locale'] })}
            options={[
              { value: 'all', label: t('xEdit.allLocales') },
              ...LOCALES.map((l) => ({ value: l as string, label: LOCALE_LABELS[l].name })),
            ]}
          />
        </Field>
      </div>
    </FormDialog>
  );
}
