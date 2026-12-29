'use client';
import { useState } from 'react';
import { LOCALES, type Genre } from '@zornavo/shared';
import { Checkbox, Field, Input, LOCALE_LABELS, Select, Skeleton, toast } from '@zornavo/panel-ui';
import { FormDialog } from '@/components/edit-form';
import { getApi, isMockMode } from '@/lib/api';
import {
  changedFields,
  fullLocalized,
  isEmptyPatch,
  isrcOk,
  slugFrom,
  slugOk,
  trackPayload,
  type TrackForm,
} from '@/lib/edit-forms';
import { useInvalidate, useResource } from '@/lib/hooks';
import { useT } from '@/lib/i18n';
import type { CatalogTrack } from '@/lib/mock-data';

/** Janr nomi (4 tilda) va manzili. Yangi janrda manzil inglizcha nomdan olinadi, qo'lda ham yozsa bo'ladi. */
export function GenreDialog({ genre, onClose }: { genre: Genre | null; onClose: () => void }) {
  const { t } = useT();
  const invalidate = useInvalidate();
  const [names, setNames] = useState(() => fullLocalized(genre?.names));
  const [slug, setSlug] = useState<string | null>(genre?.slug ?? null);
  const value = slug ?? slugFrom(names.en);
  const slugValid = slugOk(value) || value === genre?.slug;
  const save = async () => {
    const clean = Object.fromEntries(LOCALES.map((l) => [l, names[l].trim()])) as Genre['names'];
    if (genre) {
      const patch = changedFields(
        { slug: genre.slug, names: fullLocalized(genre.names) },
        { slug: value, names: clean },
      );
      if (isEmptyPatch(patch)) return;
      await getApi().update('genres', genre.id, patch);
    } else {
      await getApi().create('genres', {
        id: `gen_${Date.now()}`,
        slug: value,
        names: clean,
        trackCount: 0,
        active: true,
      });
    }
    toast.success(t('catalog.genreSaved'));
    await invalidate('genres');
  };
  return (
    <FormDialog
      title={genre ? t('xEdit.genre.edit') : t('catalog.addGenre')}
      description={t('catalog.genreNames')}
      isNew={!genre}
      valid={LOCALES.every((l) => names[l].trim()) && slugValid}
      onSave={save}
      onClose={onClose}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {LOCALES.map((l) => (
          <Field key={l} label={LOCALE_LABELS[l].name}>
            <Input
              value={names[l]}
              maxLength={80}
              lang={l}
              onChange={(e) => setNames({ ...names, [l]: e.target.value })}
            />
          </Field>
        ))}
      </div>
      <Field
        label={t('xEdit.slug')}
        hint={t(genre ? 'xEdit.genre.slugHint' : 'xEdit.slugRule')}
        error={value && !slugValid ? t('xEdit.slugError') : undefined}
      >
        <Input
          className="font-mono"
          value={value}
          maxLength={80}
          autoCapitalize="none"
          spellCheck={false}
          onChange={(e) => setSlug(e.target.value.toLowerCase().trim())}
        />
      </Field>
    </FormDialog>
  );
}

/** Albomsiz trek: albomi bor treklar reliz sahifasida tahrirlanadi. */
export function TrackDialog({ track, onClose }: { track: CatalogTrack; onClose: () => void }) {
  const genres = useResource('genres');
  const { t } = useT();
  if (genres.isLoading)
    return (
      <FormDialog
        title={t('xEdit.track.edit')}
        valid={false}
        onSave={async () => undefined}
        onClose={onClose}
      >
        <Skeleton className="h-60" />
      </FormDialog>
    );
  return <TrackForm track={track} genres={genres.data ?? []} onClose={onClose} />;
}

const NONE = 'none';
function TrackForm({
  track,
  genres,
  onClose,
}: {
  track: CatalogTrack;
  genres: Genre[];
  onClose: () => void;
}) {
  const { t, locale } = useT();
  const invalidate = useInvalidate();
  // API ro'yxati janrning faqat nomini beradi (uz-Latn) — id shu nom bo'yicha topiladi.
  const [initial] = useState<TrackForm>(() => ({
    title: track.title,
    isrc: track.isrc ?? '',
    genreId:
      genres.find((g) => g.names['uz-Latn'] === track.genre || g.slug === track.genre)?.id ?? '',
    explicit: track.explicit,
  }));
  const [f, setF] = useState(initial);
  const isrcValid = f.isrc === initial.isrc || isrcOk(f.isrc.trim());
  const save = async () => {
    const patch = changedFields(trackPayload(initial), trackPayload(f));
    if (isEmptyPatch(patch)) return;
    await getApi().update('tracks', track.id, {
      ...patch,
      ...(isMockMode() && patch.genreId !== undefined
        ? { genre: genres.find((g) => g.id === patch.genreId)?.names['uz-Latn'] ?? '' }
        : {}),
    } as Partial<CatalogTrack>);
    toast.success(t('common.saved'));
    await invalidate('tracks');
  };
  return (
    <FormDialog
      title={t('xEdit.track.edit')}
      description={track.artist}
      valid={f.title.trim().length > 0 && isrcValid}
      onSave={save}
      onClose={onClose}
    >
      <Field label={t('cols.title')}>
        <Input
          value={f.title}
          maxLength={255}
          onChange={(e) => setF({ ...f, title: e.target.value })}
        />
      </Field>
      <Field
        label="ISRC"
        optionalLabel={t('common.optional')}
        hint={t('xEdit.track.isrcHint')}
        error={!isrcValid ? t('xEdit.track.isrcError') : undefined}
      >
        <Input
          className="font-mono uppercase"
          value={f.isrc}
          maxLength={15}
          autoCapitalize="characters"
          spellCheck={false}
          onChange={(e) => setF({ ...f, isrc: e.target.value })}
        />
      </Field>
      <Field label={t('cols.genre')}>
        <Select
          value={f.genreId || NONE}
          onValueChange={(v) => setF({ ...f, genreId: v === NONE ? '' : v })}
          options={[
            { value: NONE, label: t('xEdit.track.noGenre') },
            ...genres.map((g) => ({ value: g.id, label: g.names[locale] || g.names['uz-Latn'] })),
          ]}
        />
      </Field>
      <label className="flex min-h-11 items-center gap-2 text-sm text-fg">
        <Checkbox
          checked={f.explicit}
          aria-label={t('xEdit.track.explicit')}
          onCheckedChange={(v) => setF({ ...f, explicit: v === true })}
        />
        {t('xEdit.track.explicit')}
      </label>
    </FormDialog>
  );
}
