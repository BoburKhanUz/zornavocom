'use client';

import type { TrackSummary } from '@zornavo/shared';
import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { ArrowRight, Clock, Loader2, Search, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AiBadge, ExplicitBadge, VerifiedBadge } from '@/components/ui/badges';
import { CoverImage } from '@/components/ui/cover-image';
import { useFocusTrap } from '@/components/ui/modal';
import { useVisibleTracks } from '@/hooks/use-visible-tracks';
import { suggestRecent } from '@/lib/search/search';
import { cn } from '@/lib/utils/cn';
import { getPlayerStore } from '@/stores/player-instance';
import { useSettings } from '@/stores/settings';
import { useUi } from '@/stores/ui';
import { useSearch } from './use-search';

interface Option {
  id: string;
  kind: 'recent' | 'track' | 'artist' | 'album' | 'playlist' | 'all';
  title: string;
  subtitle?: string;
  cover?: string | null;
  explicit?: boolean;
  verified?: boolean;
  ai?: boolean;
  run(): void;
}

/** Ctrl/⌘+K qidiruv oynasi: so'nggi qidiruvlar, jonli natijalar, klaviatura bilan boshqaruv. */
export function CommandPalette() {
  const t = useTranslations();
  const open = useUi((s) => s.paletteOpen);
  const setOpen = useUi((s) => s.setPalette);
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const listId = useId();
  const recent = useSettings((s) => s.recentSearches);
  const { addRecentSearch, removeRecentSearch, clearRecentSearches } = useSettings.getState();
  const { data, pending, debouncedQuery } = useSearch(query, 5);
  const tracks = useVisibleTracks(data?.tracks);
  const close = () => setOpen(false);
  useFocusTrap(open, ref, close);

  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  const options = useMemo<Option[]>(() => {
    const q = query.trim();
    const remember = () => q && addRecentSearch(q);
    const go = (href: string) => () => {
      remember();
      close();
      router.push(href);
    };
    const past = (items: readonly string[]) =>
      items.map<Option>((r) => ({
        id: `recent-${r}`,
        kind: 'recent',
        title: r,
        run: () => setQuery(r),
      }));
    if (!q) return past(recent);
    if (!data || debouncedQuery !== q) return [];
    const playTrack = (track: TrackSummary) => () => {
      remember();
      close();
      void getPlayerStore().getState().playTrack(track, 'search');
    };
    return [
      ...tracks.slice(0, 4).map<Option>((x) => ({
        id: x.id,
        kind: 'track',
        title: x.title,
        subtitle: x.artists.map((a) => a.name).join(', '),
        cover: x.coverUrl,
        explicit: x.explicit,
        ai: x.ai,
        run: playTrack(x),
      })),
      ...data.artists.slice(0, 3).map<Option>((a) => ({
        id: a.id,
        kind: 'artist',
        title: a.name,
        subtitle: t('artist.label'),
        cover: a.avatarUrl,
        verified: a.verified,
        ai: a.ai,
        run: go(`/artist/${a.id}`),
      })),
      ...data.albums.slice(0, 3).map<Option>((a) => ({
        id: a.id,
        kind: 'album',
        title: a.title,
        subtitle: `${t(`album.type.${a.type}`)} • ${a.artists.map((x) => x.name).join(', ')}`,
        cover: a.coverUrl,
        run: go(`/album/${a.id}`),
      })),
      ...data.playlists.slice(0, 2).map<Option>((p) => ({
        id: p.id,
        kind: 'playlist',
        title: p.title,
        subtitle: t('playlist.label'),
        cover: p.coverUrl,
        run: go(`/playlist/${p.id}`),
      })),
      // Natijalardan keyin: Enter avvalgidek birinchi natijani ochadi.
      ...past(suggestRecent(q, recent)),
      {
        id: 'all',
        kind: 'all',
        title: t('search.openPage'),
        run: go(`/search?q=${encodeURIComponent(q)}`),
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, data, debouncedQuery, recent, tracks]);

  useEffect(() => setActive(0), [options.length, query]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => Math.min(options.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const opt = options[active];
      if (opt) opt.run();
      else if (query.trim()) {
        addRecentSearch(query.trim());
        close();
        router.push(`/search?q=${encodeURIComponent(query.trim())}`);
      }
    }
  };

  const noResults =
    query.trim() &&
    data &&
    debouncedQuery === query.trim() &&
    options.every((o) => o.kind === 'recent' || o.kind === 'all');
  const kindLabel: Record<Option['kind'], string> = {
    recent: query.trim() ? t('search.recent') : '',
    track: t('search.tracks'),
    artist: t('search.artists'),
    album: t('search.albums'),
    playlist: t('search.playlists'),
    all: '',
  };

  if (typeof document === 'undefined') return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[85] flex items-start justify-center p-0 sm:p-4 sm:pt-[12vh]">
          <m.div
            className="absolute inset-0 bg-black/70 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={close}
            aria-hidden
          />
          <m.div
            ref={ref}
            role="dialog"
            aria-modal="true"
            aria-label={t('search.title')}
            initial={{ opacity: 0, y: -12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 450, damping: 36 }}
            className="relative flex h-full w-full flex-col overflow-hidden bg-surface shadow-pop sm:h-auto sm:max-h-[70vh] sm:max-w-xl sm:rounded-2xl sm:border sm:border-white/10"
          >
            <div className="flex items-center gap-3 border-b border-white/[0.08] px-4 pt-[var(--safe-top)] sm:pt-0">
              {pending && query ? (
                <Loader2 className="size-5 animate-spin text-fg-3" aria-hidden />
              ) : (
                <Search className="size-5 text-fg-3" aria-hidden />
              )}
              <input
                data-autofocus
                role="combobox"
                aria-expanded={options.length > 0}
                aria-controls={listId}
                aria-activedescendant={options[active] ? `${listId}-${active}` : undefined}
                aria-autocomplete="list"
                aria-label={t('search.label')}
                placeholder={t('search.placeholder')}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onKeyDown}
                enterKeyHint="search"
                className="h-14 min-w-0 flex-1 bg-transparent text-base text-fg outline-none placeholder:text-fg-3 focus-visible:outline-none"
              />
              <button
                type="button"
                onClick={close}
                className="rounded-md border border-white/10 px-2 py-1 text-xs font-semibold text-fg-3 hover:text-fg"
              >
                <span className="sm:hidden">
                  <X className="size-4" aria-label={t('common.close')} />
                </span>
                <span className="hidden sm:inline">Esc</span>
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-2">
              {!query.trim() && recent.length > 0 && (
                <div className="flex items-center justify-between px-2 pb-1 pt-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-fg-3">
                    {t('search.recent')}
                  </span>
                  <button
                    type="button"
                    onClick={clearRecentSearches}
                    className="text-xs font-semibold text-fg-2 hover:text-fg"
                  >
                    {t('search.clearRecent')}
                  </button>
                </div>
              )}
              {!query.trim() && recent.length === 0 && (
                <p className="px-3 py-8 text-center text-sm text-fg-3">{t('search.paletteHint')}</p>
              )}
              {noResults && (
                <div className="px-4 py-10 text-center">
                  <p className="font-semibold">{t('search.noResults', { query: query.trim() })}</p>
                  <p className="mx-auto mt-1.5 max-w-sm text-sm text-fg-2">
                    {t('search.noResultsHint')}
                  </p>
                </div>
              )}
              <ul id={listId} role="listbox" aria-label={t('search.title')}>
                {options.map((o, i) => {
                  const prevKind = options[i - 1]?.kind;
                  return (
                    <li key={o.id} role="presentation">
                      {o.kind !== prevKind && kindLabel[o.kind] && (
                        <div className="px-2 pb-1 pt-3 text-xs font-bold uppercase tracking-wider text-fg-3">
                          {kindLabel[o.kind]}
                        </div>
                      )}
                      <div
                        id={`${listId}-${i}`}
                        role="option"
                        aria-selected={i === active}
                        onMouseMove={() => setActive(i)}
                        onClick={o.run}
                        className={cn(
                          'flex min-h-12 cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5',
                          i === active && 'bg-white/[0.08]',
                        )}
                      >
                        {o.kind === 'recent' ? (
                          <Clock className="ml-1 size-5 text-fg-3" aria-hidden />
                        ) : o.kind === 'all' ? (
                          <ArrowRight className="ml-1 size-5 text-accent" aria-hidden />
                        ) : (
                          <CoverImage
                            src={o.cover}
                            alt=""
                            className="size-10 shrink-0"
                            rounded={o.kind === 'artist' ? 'full' : 'sm'}
                            kind={o.kind === 'artist' ? 'artist' : 'cover'}
                          />
                        )}
                        <span className="min-w-0 flex-1">
                          <span
                            className={cn(
                              'flex items-center gap-1.5 truncate text-[15px]',
                              o.kind === 'all' ? 'font-semibold text-accent' : 'font-medium',
                            )}
                          >
                            <span className="truncate">{o.title}</span>
                            {o.verified && <VerifiedBadge className="size-4" />}
                            {o.ai && o.kind === 'artist' && <AiBadge kind="artist" />}
                          </span>
                          {o.subtitle && (
                            <span className="flex items-center gap-1.5 truncate text-[13px] text-fg-2">
                              {o.explicit && <ExplicitBadge />}
                              {o.ai && o.kind === 'track' && <AiBadge />}
                              <span className="truncate">{o.subtitle}</span>
                            </span>
                          )}
                        </span>
                        {o.kind === 'recent' && (
                          <button
                            type="button"
                            aria-label={t('search.removeRecent', { query: o.title })}
                            onClick={(e) => {
                              e.stopPropagation();
                              removeRecentSearch(o.title);
                            }}
                            className="inline-flex size-8 items-center justify-center rounded-full text-fg-3 hover:bg-white/10 hover:text-fg"
                          >
                            <X className="size-4" aria-hidden />
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
            <div className="hidden border-t border-white/[0.08] px-4 py-2 text-xs text-fg-3 sm:block">
              {t('search.paletteHint')}
            </div>
          </m.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
