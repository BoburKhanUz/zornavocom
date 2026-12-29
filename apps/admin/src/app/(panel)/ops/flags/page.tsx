'use client';
import { useState } from 'react';
import { Flag, Plus } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { LOCALES, type FeatureFlag } from '@zornavo/shared';
import {
  Badge,
  Button,
  Card,
  CardBody,
  Checkbox,
  ConfirmDialog,
  Dialog,
  DialogContent,
  Field,
  Input,
  LOCALE_LABELS,
  PageHeader,
  Skeleton,
  Switch,
  formatRelative,
  toast,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { changedFields, isEmptyPatch } from '@/lib/edit-forms';
import { useInvalidate, useResource, useUpdateRow } from '@/lib/hooks';
import { CheckGroup, DeleteButton, EditButton, FormDialog } from '@/components/edit-form';
import { useSession } from '@/components/session';
import { opsApi } from '@/lib/api-ext/ops';
import { errorText } from '@/lib/api-ext/error-text';

const PLATFORMS = ['android', 'ios', 'web'] as const;
const PLANS = ['free', 'individual', 'duo', 'family', 'student'] as const;

export default function FlagsPage() {
  const { t, locale } = useT();
  const q = useResource('flags');
  const upd = useUpdateRow('flags');
  const [edit, setEdit] = useState<FeatureFlag | null>(null);
  const [deleting, setDeleting] = useState<FeatureFlag | null>(null);
  const { can } = useSession();
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState({ key: '', description: '' });
  const keyOk = /^[a-z0-9_.-]{2,80}$/.test(draft.key);
  const create = async () => {
    try {
      // Yangi bayroq o'chiq va 0% bilan yaratiladi — keyin bosqichma-bosqich yoqiladi.
      await opsApi().createFlag({
        key: draft.key,
        description: draft.description.trim(),
        enabled: false,
        rolloutPercent: 0,
        targeting: {},
      });
      await qc.invalidateQueries({ queryKey: ['res', 'flags'] });
      setCreating(false);
      setDraft({ key: '', description: '' });
      toast.success(t('common.created'));
    } catch (e) {
      toast.error(errorText(e, t));
    }
  };
  const remove = async (f: FeatureFlag) => {
    try {
      await getApi().remove('flags', f.key);
      await qc.invalidateQueries({ queryKey: ['res', 'flags'] });
      toast.success(t('xEdit.deleted'));
      setDeleting(null);
    } catch (e) {
      toast.error(errorText(e, t));
    }
  };
  return (
    <>
      <PageHeader
        title={t('flags.title')}
        description={t('flags.subtitle')}
        actions={
          can('flags.manage') && (
            <Button onClick={() => setCreating(true)}>
              <Plus /> {t('xOps.flags.create')}
            </Button>
          )
        }
      />
      <div className="flex flex-col gap-3">
        {q.isLoading && <Skeleton className="h-60 rounded-xl" />}
        {q.data?.map((f) => (
          <Card key={f.key}>
            <CardBody className="flex flex-col gap-3 lg:flex-row lg:items-center">
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2">
                  <Flag className="size-4 text-fg-subtle" />
                  <span className="font-mono text-sm font-semibold text-fg">{f.key}</span>
                </p>
                <p className="mt-0.5 text-sm text-fg-muted">{f.description}</p>
                <p className="mt-2 flex flex-wrap gap-1">
                  {[
                    ...f.targeting.platforms,
                    ...f.targeting.locales.map((l) => LOCALE_LABELS[l].short),
                    ...f.targeting.plans,
                  ].map((x) => (
                    <Badge key={x}>{x}</Badge>
                  ))}
                  {!f.targeting.platforms.length &&
                    !f.targeting.locales.length &&
                    !f.targeting.plans.length && <Badge>{t('flags.allUsers')}</Badge>}
                  <Badge tone={f.public ? 'info' : undefined}>
                    {f.public ? t('xOps.flags.publicBadge') : t('xOps.flags.internalBadge')}
                  </Badge>
                  <span className="ml-1 text-xs text-fg-subtle">
                    {formatRelative(f.updatedAt, locale)}
                  </span>
                </p>
              </div>
              <div className="flex items-center gap-3 lg:w-72">
                <label className="flex flex-1 flex-col gap-1 text-xs text-fg-subtle">
                  <span className="flex justify-between">
                    <span>{t('flags.rollout')}</span>
                    <span className="font-semibold tabular text-fg">{f.rolloutPercent}%</span>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    disabled={!f.enabled}
                    defaultValue={f.rolloutPercent}
                    aria-label={`${f.key}: ${t('flags.rollout')}`}
                    className="h-11 w-full accent-[#facc15] disabled:opacity-40"
                    onPointerUp={(e) =>
                      upd(
                        f.key,
                        { rolloutPercent: Number(e.currentTarget.value) },
                        {
                          message: t('flags.saved'),
                          undoLabel: t('common.undo'),
                          before: { rolloutPercent: f.rolloutPercent },
                        },
                      )
                    }
                    onKeyUp={(e) => {
                      if (e.key.startsWith('Arrow'))
                        upd(
                          f.key,
                          { rolloutPercent: Number(e.currentTarget.value) },
                          { message: t('flags.saved') },
                        );
                    }}
                  />
                </label>
              </div>
              <div className="flex items-center gap-2">
                {can('flags.manage') && (
                  <>
                    <EditButton name={f.key} onClick={() => setEdit(f)} />
                    <DeleteButton name={f.key} onClick={() => setDeleting(f)} />
                  </>
                )}
                <Switch
                  checked={f.enabled}
                  aria-label={`${f.key}`}
                  onCheckedChange={(v) =>
                    upd(
                      f.key,
                      { enabled: v },
                      {
                        message: t('flags.saved'),
                        undoLabel: t('common.undo'),
                        before: { enabled: f.enabled },
                      },
                    )
                  }
                />
              </div>
            </CardBody>
          </Card>
        ))}
      </div>
      {edit && <FlagDialog key={edit.key} flag={edit} onClose={() => setEdit(null)} />}
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={t('xEdit.deleteTitle', { name: deleting?.key ?? '' })}
        description={t('xEdit.flags.deleteBody')}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        onConfirm={() => deleting && remove(deleting)}
      />
      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent
          title={t('xOps.flags.create')}
          closeLabel={t('common.close')}
          footer={
            <>
              <Button variant="secondary" onClick={() => setCreating(false)}>
                {t('common.cancel')}
              </Button>
              <Button disabled={!keyOk} onClick={() => void create()}>
                {t('common.create')}
              </Button>
            </>
          }
        >
          <div className="grid gap-4">
            <Field
              label={t('xOps.flags.key')}
              hint="a-z 0-9 _ . -"
              error={draft.key && !keyOk ? t('validation.invalid') : undefined}
            >
              <Input
                className="font-mono"
                value={draft.key}
                maxLength={80}
                onChange={(e) => setDraft({ ...draft, key: e.target.value.toLowerCase().trim() })}
              />
            </Field>
            <Field label={t('cols.description')} optionalLabel={t('common.optional')}>
              <Input
                value={draft.description}
                maxLength={500}
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              />
            </Field>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function FlagDialog({ flag, onClose }: { flag: FeatureFlag; onClose: () => void }) {
  const { t } = useT();
  const invalidate = useInvalidate();
  const [description, setDescription] = useState(flag.description);
  const [targeting, setTargeting] = useState(flag.targeting);
  const [isPublic, setPublic] = useState(flag.public ?? false);
  const save = async () => {
    const patch = changedFields(
      { description: flag.description, targeting: flag.targeting, public: flag.public ?? false },
      { description: description.trim(), targeting, public: isPublic },
    );
    if (isEmptyPatch(patch)) return;
    await getApi().update('flags', flag.key, patch);
    toast.success(t('flags.saved'));
    await invalidate('flags');
  };
  return (
    <FormDialog title={flag.key} valid onSave={save} onClose={onClose}>
      <Field label={t('cols.description')} optionalLabel={t('common.optional')}>
        <Input
          value={description}
          maxLength={500}
          onChange={(e) => setDescription(e.target.value)}
        />
      </Field>
      <CheckGroup
        legend={t('flags.platforms')}
        hint={t('xEdit.flags.emptyAll')}
        options={PLATFORMS.map((x) => ({ value: x, label: x }))}
        value={targeting.platforms}
        onChange={(platforms) => setTargeting({ ...targeting, platforms })}
      />
      <CheckGroup
        legend={t('flags.locales')}
        hint={t('xEdit.flags.emptyAll')}
        options={LOCALES.map((x) => ({ value: x, label: LOCALE_LABELS[x].name }))}
        value={targeting.locales}
        onChange={(locales) => setTargeting({ ...targeting, locales })}
      />
      <CheckGroup
        legend={t('flags.plans')}
        hint={t('xEdit.flags.emptyAll')}
        options={PLANS.map((x) => ({ value: x, label: t(`plans.names.${x}`) }))}
        value={targeting.plans}
        onChange={(plans) => setTargeting({ ...targeting, plans })}
      />
      <div>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-fg">
          <Checkbox
            checked={isPublic}
            aria-label={t('xOps.flags.publicLabel')}
            onCheckedChange={(v) => setPublic(v === true)}
          />
          {t('xOps.flags.publicLabel')}
        </label>
        <p className="text-xs text-fg-subtle">{t('xOps.flags.publicHint')}</p>
      </div>
    </FormDialog>
  );
}
