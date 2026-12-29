'use client';
import { useEffect, useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, BadgeCheck, Search, X } from 'lucide-react';
import { FEATURED_ARTISTS_MAX } from '@zornavo/shared';
import { Avatar, Button, Input, cn } from '@zornavo/panel-ui';
import { getApi } from '@/lib/api';
import { useT } from '@/lib/i18n';

export interface FeaturedArtist {
  id: string;
  name: string;
}

const MIN_QUERY = 2;

/** Asosiy sanʼatkor ishtirokchi boʻla olmaydi (reliz sanʼatkori keyin almashtirilgan boʻlishi mumkin). */
export const withoutArtist = (list: FeaturedArtist[], artistId: string | null) =>
  list.filter((a) => a.id !== artistId);

/** Tarkibi va tartibi bir xilmi. */
export const sameArtists = (a: FeaturedArtist[], b: FeaturedArtist[]) =>
  a.length === b.length && a.every((x, i) => x.id === b[i].id);

export function moveArtist(list: FeaturedArtist[], i: number, d: -1 | 1): FeaturedArtist[] {
  const j = i + d;
  if (j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/** Qoʻshiqdagi ishtirokchi (feat.) sanʼatkorlar: platformadagi sanʼatkorlardan qidirib qoʻshish, tartiblash, olib tashlash. */
export function FeaturedArtistsField({
  value,
  onChange,
  primaryArtistId,
  className,
}: {
  value: FeaturedArtist[];
  onChange: (v: FeaturedArtist[]) => void;
  primaryArtistId: string | null;
  className?: string;
}) {
  const { t } = useT();
  const labelId = useId();
  const full = value.length >= FEATURED_ARTISTS_MAX;
  return (
    <div role="group" aria-labelledby={labelId} className={cn('flex flex-col gap-2', className)}>
      <p id={labelId} className="text-sm font-medium text-fg">
        {t('featuredX.label')}
      </p>
      <p className="text-xs text-fg-subtle">{t('featuredX.hint')}</p>
      {value.length > 0 && (
        <ol className="flex flex-col gap-1.5">
          {value.map((a, i) => (
            <li
              key={a.id}
              className="flex min-h-11 items-center gap-1 rounded-lg border border-line-strong pl-3"
            >
              <span className="min-w-0 flex-1 break-words py-1.5 text-sm text-fg">{a.name}</span>
              {value.length > 1 && (
                <>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-11 shrink-0"
                    aria-label={t('featuredX.up', { name: a.name })}
                    disabled={i === 0}
                    onClick={() => onChange(moveArtist(value, i, -1))}
                  >
                    <ArrowUp />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-11 shrink-0"
                    aria-label={t('featuredX.down', { name: a.name })}
                    disabled={i === value.length - 1}
                    onClick={() => onChange(moveArtist(value, i, 1))}
                  >
                    <ArrowDown />
                  </Button>
                </>
              )}
              <Button
                variant="ghost"
                size="icon"
                className="size-11 shrink-0"
                aria-label={t('featuredX.remove', { name: a.name })}
                onClick={() => onChange(value.filter((x) => x.id !== a.id))}
              >
                <X />
              </Button>
            </li>
          ))}
        </ol>
      )}
      {full ? (
        <p className="text-xs text-fg-subtle">
          {t('featuredX.limit', { count: FEATURED_ARTISTS_MAX })}
        </p>
      ) : (
        <ArtistSearch
          exclude={[...value.map((a) => a.id), ...(primaryArtistId ? [primaryArtistId] : [])]}
          onPick={(a) => onChange([...value, a])}
        />
      )}
    </div>
  );
}

/** Klaviatura: ↑/↓, Enter, Escape. Tanlangach maydon tozalanadi. */
function ArtistSearch({
  exclude,
  onPick,
}: {
  exclude: string[];
  onPick: (a: FeaturedArtist) => void;
}) {
  const { t } = useT();
  const listId = useId();
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  useEffect(() => {
    const h = setTimeout(() => setQ(text.trim()), 300);
    return () => clearTimeout(h);
  }, [text]);
  const ready = q.length >= MIN_QUERY;
  const res = useQuery({
    queryKey: ['featured-artists', q],
    queryFn: () => getApi().searchArtists(q),
    enabled: open && ready,
    staleTime: 60_000,
    retry: false,
  });
  const waiting = text.trim() !== q || res.isLoading;
  const options = ready && !waiting ? (res.data ?? []).filter((a) => !exclude.includes(a.id)) : [];
  const active = Math.min(hi, options.length - 1);
  const pick = (a: FeaturedArtist) => {
    onPick({ id: a.id, name: a.name });
    setText('');
    setQ('');
    setHi(0);
    setOpen(false);
  };
  const note =
    text.trim().length < MIN_QUERY
      ? t('featuredX.typeMore')
      : waiting
        ? t('featuredX.searching')
        : res.isError
          ? t('featuredX.failed')
          : options.length
            ? null
            : t('featuredX.empty');
  return (
    <div className="relative">
      <Search
        className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle"
        aria-hidden
      />
      <Input
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && options.length ? `${listId}-${active}` : undefined}
        aria-label={t('featuredX.search')}
        className="min-h-11 pl-9"
        autoComplete="off"
        maxLength={100}
        value={text}
        placeholder={t('featuredX.search')}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
          setHi(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setHi(Math.min(options.length - 1, active + 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setHi(Math.max(0, active - 1));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            if (open && options[active]) pick(options[active]);
          } else if (e.key === 'Escape') setOpen(false);
        }}
      />
      {open && (
        <div className="absolute inset-x-0 top-full z-50 mt-1 max-h-60 overflow-y-auto rounded-lg border border-line-strong bg-bg-overlay py-1 shadow-pop">
          {note && (
            <p role="status" className="px-3 py-2 text-sm text-fg-subtle">
              {note}
            </p>
          )}
          <ul id={listId} role="listbox" aria-label={t('featuredX.label')}>
            {options.map((a, i) => (
              <li
                key={a.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(a)}
                className={cn(
                  'flex min-h-11 cursor-pointer items-center gap-2.5 px-3 text-sm',
                  i === active ? 'bg-accent/10 text-fg' : 'text-fg-muted hover:bg-white/[0.04]',
                )}
              >
                <Avatar name={a.name} src={a.avatarUrl} size={28} />
                <span className="min-w-0 truncate">{a.name}</span>
                {a.verified && (
                  <BadgeCheck
                    className="size-4 shrink-0 text-accent"
                    aria-label={t('featuredX.verified')}
                  />
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
