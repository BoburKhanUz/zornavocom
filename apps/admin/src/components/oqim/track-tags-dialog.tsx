'use client';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { OQIM_ACTIVITIES, type OqimActivity } from '@zornavo/shared';
import { Button, Dialog, DialogContent, Skeleton, toast } from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { oqimAdminApi } from '@/lib/api-ext/oqim';
import { errorText } from '@/lib/api-ext/error-text';

function Chips({
  legend,
  options,
  selected,
  max,
  onChange,
}: {
  legend: string;
  options: { value: string; label: string }[];
  selected: string[];
  max: number;
  onChange(v: string[]): void;
}) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium text-fg">{legend}</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => {
          const on = selected.includes(o.value);
          return (
            <button
              key={o.value}
              type="button"
              role="checkbox"
              aria-checked={on}
              disabled={!on && selected.length >= max}
              onClick={() =>
                onChange(on ? selected.filter((x) => x !== o.value) : [...selected, o.value])
              }
              className={`inline-flex min-h-9 items-center gap-1 rounded-full border px-3 text-xs font-medium transition-colors disabled:opacity-40 ${on ? 'border-accent bg-accent/15 text-accent' : 'border-line text-fg-muted hover:text-fg'}`}
            >
              {on && <Check className="size-3" aria-hidden />}
              {o.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Katalog: trekning tahririyat kayfiyat/faoliyat teglari (oqim) va hisoblangan audio xususiyatlari. */
export function TrackTagsDialog({
  track,
  onClose,
}: {
  track: { id: string; title: string } | null;
  onClose: () => void;
}) {
  const { t } = useT();
  const api = oqimAdminApi();
  const moods = useQuery({
    queryKey: ['oqim', 'moods'],
    queryFn: () => api.moods(),
    enabled: !!track,
  });
  const view = useQuery({
    queryKey: ['oqim', 'tags', track?.id],
    queryFn: () => api.trackTags(track!.id),
    enabled: !!track,
  });
  const [moodIds, setMoodIds] = useState<string[]>([]);
  const [activities, setActivities] = useState<OqimActivity[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (view.data) {
      setMoodIds(view.data.moodIds);
      setActivities(view.data.activities);
    }
  }, [view.data]);
  const save = async () => {
    if (!track) return;
    setBusy(true);
    try {
      await api.setTrackTags(track.id, { moodIds, activities });
      toast.success(t('xOqim.tagsSaved'));
      onClose();
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setBusy(false);
    }
  };
  const f = view.data?.features;
  return (
    <Dialog open={!!track} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        key={track?.id}
        title={t('xOqim.tagsTitle', { title: track?.title ?? '' })}
        description={t('xOqim.tagsHint')}
        closeLabel={t('common.close')}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button onClick={() => void save()} loading={busy} disabled={!view.data}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        {!view.data || !moods.data ? (
          <Skeleton className="h-40 rounded-lg" />
        ) : (
          <div className="flex flex-col gap-5" data-testid="oqim-track-tags">
            <Chips
              legend={t('xOqim.moods')}
              max={5}
              options={moods.data.map((m) => ({ value: m.id, label: m.name }))}
              selected={moodIds}
              onChange={setMoodIds}
            />
            <Chips
              legend={t('xOqim.activities')}
              max={7}
              options={OQIM_ACTIVITIES.map((a) => ({ value: a, label: t(`xOqim.activity.${a}`) }))}
              selected={activities}
              onChange={(v) => setActivities(v as OqimActivity[])}
            />
            <div className="rounded-lg border border-line p-3 text-xs text-fg-muted">
              <p className="mb-1 font-medium text-fg">{t('xOqim.features')}</p>
              {f ? (
                <p className="tabular">
                  {[
                    f.tempoBpm !== null
                      ? t('xOqim.tempo', { bpm: String(Math.round(f.tempoBpm)) })
                      : null,
                    f.energy !== null ? t('xOqim.energy', { value: f.energy.toFixed(2) }) : null,
                    f.loudnessLufs !== null
                      ? t('xOqim.loudness', { value: f.loudnessLufs.toFixed(1) })
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              ) : (
                <p>{t('xOqim.noFeatures')}</p>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
