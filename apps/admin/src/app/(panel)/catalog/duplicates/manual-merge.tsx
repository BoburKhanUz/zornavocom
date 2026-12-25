'use client';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { GitMerge, Plus, X } from 'lucide-react';
import {
  Badge,
  Button,
  Callout,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  Field,
  Segmented,
  toast,
  useStepUp,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { gapsApi, type MergeEntity, type PickOption } from '@/lib/api-ext/gaps';
import { errorText } from '@/lib/api-ext/error-text';
import { useSession } from '@/components/session';
import { EntityPicker } from '@/components/entity-picker';

const MAX_SOURCES = 20;

/**
 * Qo'lda birlashtirish (POST /admin/catalog/merge): avtomatik topilmagan dublikatlar uchun. Manbalar (sources)
 * asosiy yozuvga (target) ko'chiriladi va yashiriladi; amal tarixda qayd etiladi va step-up talab qiladi.
 */
export function ManualMergeCard() {
  const { t } = useT();
  const { can } = useSession();
  const qc = useQueryClient();
  const stepUp = useStepUp();
  const [type, setType] = useState<MergeEntity>('track');
  const [target, setTarget] = useState<PickOption | null>(null);
  const [sources, setSources] = useState<PickOption[]>([]);
  const [pending, setPending] = useState<PickOption | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!can('catalog.merge')) return null;
  const search = (q: string) =>
    type === 'artist'
      ? gapsApi().searchArtists(q)
      : type === 'album'
        ? gapsApi().searchAlbums(q)
        : gapsApi().searchTracks(q);
  const addSource = (o: PickOption | null) => {
    setPending(null);
    if (
      !o ||
      o.id === target?.id ||
      sources.some((s) => s.id === o.id) ||
      sources.length >= MAX_SOURCES
    )
      return;
    setSources([...sources, o]);
  };
  const reset = () => {
    setTarget(null);
    setSources([]);
    setPending(null);
  };
  const merge = async () => {
    if (!target || !sources.length || !(await stepUp('catalog.merge'))) return;
    setBusy(true);
    try {
      await gapsApi().merge(
        type,
        target.id,
        sources.map((s) => s.id),
      );
      toast.success(t('xGaps.merge.done', { n: sources.length }));
      reset();
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['res', 'duplicates'] }),
        qc.invalidateQueries({ queryKey: ['res', 'history'] }),
      ]);
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  };
  return (
    <Card className="mt-6">
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <GitMerge className="size-4 text-fg-subtle" /> {t('xGaps.merge.title')}
          </span>
        }
        description={t('xGaps.merge.subtitle')}
      />
      <CardBody className="flex flex-col gap-4">
        <Segmented
          label={t('cols.type')}
          value={type}
          onChange={(v) => {
            setType(v as MergeEntity);
            reset();
          }}
          options={[
            { value: 'track', label: t('xGaps.merge.track') },
            { value: 'album', label: t('xGaps.merge.album') },
            { value: 'artist', label: t('xGaps.merge.artist') },
          ]}
        />
        <div className="grid gap-4 lg:grid-cols-2">
          <Field label={t('xGaps.merge.target')} hint={t('xGaps.merge.targetHint')}>
            <EntityPicker
              kind={type}
              value={target}
              onChange={(o) => {
                setTarget(o);
                if (o) setSources((s) => s.filter((x) => x.id !== o.id));
              }}
              search={search}
              placeholder={t('xGaps.merge.searchPlaceholder')}
            />
          </Field>
          <Field
            label={t('xGaps.merge.sources')}
            hint={t('xGaps.merge.sourcesHint', { n: MAX_SOURCES })}
          >
            <EntityPicker
              kind={type}
              value={pending}
              onChange={addSource}
              search={search}
              placeholder={t('xGaps.merge.searchPlaceholder')}
            />
          </Field>
        </div>
        {sources.length > 0 && (
          <ul className="flex flex-wrap gap-2" aria-label={t('xGaps.merge.sources')}>
            {sources.map((s) => (
              <li key={s.id}>
                <Badge tone="warning" className="gap-1.5 py-1 pl-2.5 pr-1">
                  {s.name}
                  {s.hint ? ` · ${s.hint}` : ''}
                  <button
                    type="button"
                    className="inline-flex size-5 items-center justify-center rounded hover:bg-white/10"
                    aria-label={`${t('xGaps.common.clear')}: ${s.name}`}
                    onClick={() => setSources(sources.filter((x) => x.id !== s.id))}
                  >
                    <X className="size-3" />
                  </button>
                </Badge>
              </li>
            ))}
          </ul>
        )}
        <Callout tone="warning">{t('xGaps.merge.warning')}</Callout>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={!target && !sources.length} onClick={reset}>
            {t('xGaps.common.clear')}
          </Button>
          <Button disabled={!target || !sources.length} onClick={() => setConfirm(true)}>
            <GitMerge /> {t('xGaps.merge.action', { n: sources.length })}
          </Button>
        </div>
      </CardBody>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={t('xGaps.merge.confirmTitle')}
        description={t('xGaps.merge.confirmBody', {
          n: sources.length,
          target: target?.name ?? '',
        })}
        confirmLabel={t('xGaps.merge.action', { n: sources.length })}
        cancelLabel={t('common.cancel')}
        loading={busy}
        onConfirm={() => void merge()}
      >
        <p className="flex items-center gap-2 text-sm text-fg-muted">
          <Plus className="size-4 rotate-45" /> {sources.map((s) => s.name).join(', ')}
        </p>
      </ConfirmDialog>
    </Card>
  );
}
