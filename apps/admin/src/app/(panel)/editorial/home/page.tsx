'use client';
import { useState } from 'react';
import { CalendarClock, Eye, EyeOff, Plus, Send, Smartphone } from 'lucide-react';
import { HOME_SECTION_TYPES, LOCALES, type AdminHomeSectionConfig } from '@zornavo/shared';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  DateInput,
  Field,
  LOCALE_LABELS,
  PageHeader,
  Segmented,
  Select,
  Skeleton,
  SortableList,
  Switch,
  cn,
  formatDate,
  toast,
} from '@zornavo/panel-ui';
import type { Locale } from '@zornavo/shared';
import { useT } from '@/lib/i18n';
import { getApi, isMockMode } from '@/lib/api';
import { errorText } from '@/lib/api-ext/error-text';
import {
  changedFields,
  isEmptyPatch,
  orderedSections,
  sectionForm,
  sectionPayload,
  titlesReady,
  type HomeSectionRow,
} from '@/lib/edit-forms';
import { useInvalidate, useResource, useUpdateRow } from '@/lib/hooks';
import { DeleteButton, EditButton, FormDialog, LocalizedTitles } from '@/components/edit-form';

export default function HomeLayoutPage() {
  const { t, locale } = useT();
  const invalidate = useInvalidate();
  const upd = useUpdateRow('homeSections');
  const q = useResource('homeSections');
  const [loc, setLoc] = useState<Locale>('uz-Latn');
  /** Har til uchun hali e'lon qilinmagan tartib (bo'lim id'lari). */
  const [orders, setOrders] = useState<Partial<Record<Locale, string[]>>>({});
  const [editing, setEditing] = useState<HomeSectionRow | 'new' | null>(null);
  const [deleting, setDeleting] = useState<HomeSectionRow | null>(null);
  const [publishing, setPublishing] = useState(false);
  const visibleFor = orderedSections((q.data ?? []) as HomeSectionRow[], loc, orders[loc]);
  const dirty = !!orders[loc];
  const publish = async () => {
    setPublishing(true);
    try {
      await getApi().action('home.publish', { target: loc, order: visibleFor.map((s) => s.id) });
      await invalidate('homeSections');
      setOrders((o) => ({ ...o, [loc]: undefined }));
      toast.success(t('home.published'));
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setPublishing(false);
    }
  };
  const remove = async (s: HomeSectionRow) => {
    try {
      await getApi().remove('homeSections', s.id);
      await invalidate('homeSections');
      toast.success(t('xEdit.deleted'));
      setDeleting(null);
    } catch (e) {
      toast.error(errorText(e, t));
    }
  };
  const schedule = (s: HomeSectionRow) =>
    s.startsAt || s.endsAt
      ? `${s.startsAt ? formatDate(s.startsAt, locale, { day: 'numeric', month: 'short' }) : '…'} – ${s.endsAt ? formatDate(s.endsAt, locale, { day: 'numeric', month: 'short' }) : '…'}`
      : t('home.always');
  return (
    <>
      <PageHeader
        title={t('home.title')}
        description={t('home.subtitle')}
        actions={
          <>
            <Button variant="secondary" onClick={() => setEditing('new')}>
              <Plus /> {t('home.addSection')}
            </Button>
            <Button disabled={!dirty} loading={publishing} onClick={() => void publish()}>
              <Send /> {t('home.publish')}
            </Button>
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Segmented
          label={t('home.locale')}
          value={loc}
          onChange={setLoc}
          options={LOCALES.map((l) => ({ value: l, label: LOCALE_LABELS[l].short }))}
        />
        {dirty && (
          <Badge tone="warning" dot>
            {t('home.unsaved')}
          </Badge>
        )}
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card>
          <CardHeader title={LOCALE_LABELS[loc].name} description={t('home.drag')} />
          <CardBody>
            {q.isLoading ? (
              <Skeleton className="h-80" />
            ) : (
              <SortableList
                items={visibleFor}
                getId={(s) => s.id}
                onReorder={(next) => setOrders((o) => ({ ...o, [loc]: next.map((s) => s.id) }))}
                handleLabel={t('home.drag')}
                render={(s, i) => (
                  <div
                    className={cn(
                      'flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1',
                      !s.visible && 'opacity-50',
                    )}
                  >
                    <span className="w-5 text-right text-xs tabular text-fg-subtle">{i + 1}</span>
                    <div className="min-w-0 flex-1 basis-44">
                      <p className="font-medium text-fg sm:truncate">{s.title[loc]}</p>
                      <p className="flex flex-wrap items-center gap-2 text-xs text-fg-subtle">
                        <span>{t(`home.types.${s.type}`)}</span>
                        <span className="inline-flex items-center gap-1">
                          <CalendarClock className="size-3" /> {schedule(s)}
                        </span>
                      </p>
                    </div>
                    <span className="ml-auto flex items-center gap-2 sm:gap-3">
                      <Switch
                        checked={s.visible}
                        aria-label={`${s.title[loc]}: ${t('home.visible')}`}
                        onCheckedChange={(v) =>
                          upd(
                            s.id,
                            { visible: v },
                            {
                              message: t('common.saved'),
                              undoLabel: t('common.undo'),
                              before: { visible: s.visible },
                            },
                          )
                        }
                      />
                      {s.visible ? (
                        <Eye className="size-4 text-fg-subtle" aria-hidden />
                      ) : (
                        <EyeOff className="size-4 text-fg-subtle" aria-hidden />
                      )}
                      <EditButton name={s.title[loc]} onClick={() => setEditing(s)} />
                      <DeleteButton name={s.title[loc]} onClick={() => setDeleting(s)} />
                    </span>
                  </div>
                )}
              />
            )}
          </CardBody>
        </Card>
        <Card className="xl:sticky xl:top-24 xl:self-start">
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <Smartphone className="size-4 text-fg-subtle" /> {t('home.preview')}
              </span>
            }
          />
          <CardBody>
            <div className="mx-auto w-full max-w-[260px] rounded-[2rem] border-4 border-white/10 bg-bg p-3">
              <div className="mb-3 h-1.5 w-16 rounded-full bg-white/10 mx-auto" />
              <div className="flex flex-col gap-3">
                {visibleFor
                  .filter((s) => s.visible)
                  .map((s) => (
                    <div key={s.id}>
                      <p className="mb-1.5 truncate text-[11px] font-bold text-fg">
                        {s.title[loc]}
                      </p>
                      {s.type === 'hero_banner' ? (
                        <div className="h-16 rounded-lg bg-gradient-to-r from-amber-500/50 to-orange-600/30" />
                      ) : (
                        <div className="flex gap-1.5">
                          {Array.from({ length: 4 }, (_, k) => (
                            <div
                              key={k}
                              className={cn(
                                'size-12 shrink-0 bg-white/10',
                                s.type === 'artists' ? 'rounded-full' : 'rounded-md',
                              )}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
              </div>
            </div>
          </CardBody>
        </Card>
      </div>
      {editing && (
        <SectionDialog
          key={editing === 'new' ? 'new' : editing.id}
          row={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={t('xEdit.deleteTitle', { name: deleting?.title[loc] ?? '' })}
        description={t('xEdit.home.deleteBody')}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        onConfirm={() => deleting && remove(deleting)}
      />
    </>
  );
}

function SectionDialog({ row, onClose }: { row: HomeSectionRow | null; onClose: () => void }) {
  const { t } = useT();
  const invalidate = useInvalidate();
  const [initial] = useState(() => sectionForm(row));
  const [f, setF] = useState(initial);
  const datesOk = !f.startsAt || !f.endsAt || f.endsAt >= f.startsAt;
  const save = async () => {
    if (row) {
      const patch = changedFields(sectionPayload(initial), sectionPayload(f));
      if (isEmptyPatch(patch)) return;
      await getApi().update('homeSections', row.id, patch as Partial<AdminHomeSectionConfig>);
    } else {
      await getApi().create('homeSections', {
        ...(isMockMode() ? { id: `hs_${Date.now()}` } : { id: '' }),
        ...sectionPayload(f),
        visible: true,
      } as AdminHomeSectionConfig);
    }
    toast.success(t(row ? 'common.saved' : 'common.created'));
    await invalidate('homeSections');
  };
  return (
    <FormDialog
      title={row ? t('xEdit.home.edit') : t('home.addSection')}
      isNew={!row}
      valid={titlesReady(f.title, f.locales) && datesOk}
      onSave={save}
      onClose={onClose}
    >
      <Field label={t('cols.type')}>
        <Select
          value={f.type}
          onValueChange={(v) => setF({ ...f, type: v as typeof f.type })}
          options={HOME_SECTION_TYPES.map((x) => ({ value: x, label: t(`home.types.${x}`) }))}
        />
      </Field>
      <LocalizedTitles
        label={t('home.sectionTitle')}
        title={f.title}
        locales={f.locales}
        onTitle={(title) => setF({ ...f, title })}
        onLocales={(locales) => setF({ ...f, locales })}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('home.scheduleFrom')} optionalLabel={t('common.optional')}>
          <DateInput value={f.startsAt} onChange={(v) => setF({ ...f, startsAt: v })} />
        </Field>
        <Field
          label={t('home.scheduleTo')}
          optionalLabel={t('common.optional')}
          error={!datesOk ? t('xEdit.datesInvalid') : undefined}
        >
          <DateInput
            value={f.endsAt}
            min={f.startsAt || undefined}
            onChange={(v) => setF({ ...f, endsAt: v })}
          />
        </Field>
      </div>
    </FormDialog>
  );
}
