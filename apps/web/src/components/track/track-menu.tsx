'use client';

import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Disc3,
  Heart,
  ListEnd,
  ListPlus,
  ListStart,
  Mic2,
  Music2,
  Plus,
  AudioWaveform,
  Share2,
  ThumbsDown,
  CircleMinus,
  Trash2,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useAddToPlaylist, useIsAuthed, useLike, useMyPlaylists } from '@/hooks/use-library';
import { useMediaQuery } from '@/hooks/use-media-query';
import { cn } from '@/lib/utils/cn';
import { startWaveWithToast, useWaveAccess } from '@/components/oqim/wave';
import { dislikeTrack, isOqimPlaying, rejectCurrent } from '@/components/oqim/oqim-store';
import { useOqimAccess } from '@/components/oqim/use-oqim-access';
import { useFlag } from '@/lib/listener-config';
import { shareTarget } from '@/components/social/share';
import { useContextMenu, type TrackMenuContext } from '@/stores/context-menu';
import { getPlayerStore } from '@/stores/player-instance';
import { toast } from '@/stores/toast';
import { useUi } from '@/stores/ui';
import { isAuthed } from '@/stores/auth';
import type { TrackSummary } from '@zornavo/shared';

function MenuItem({
  icon,
  children,
  onSelect,
  danger,
  trailing,
}: {
  icon: ReactNode;
  children: ReactNode;
  onSelect(): void;
  danger?: boolean;
  trailing?: ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      onClick={onSelect}
      className={cn(
        'flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-[15px] outline-none transition-colors hover:bg-white/8 focus-visible:bg-white/10 focus-visible:outline-none sm:min-h-10 sm:text-sm',
        danger ? 'text-danger' : 'text-fg',
      )}
    >
      <span className="text-fg-2 [&>svg]:size-[18px]" aria-hidden>
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {trailing}
    </button>
  );
}

/** I-9: trek sahifasidagi "Pleylistga qo'shish" — menyu pleylistlar ro'yxatida ochiladi (faqat kirgan foydalanuvchiga). */
export function initialMenuView(ctx: TrackMenuContext, authed: boolean): 'main' | 'playlists' {
  return ctx.initialView === 'playlists' && authed ? 'playlists' : 'main';
}

function MenuBody({ track, onClose }: { track: TrackSummary; onClose(): void }) {
  const t = useTranslations('menu');
  const tt = useTranslations('toast');
  const ts = useTranslations('social');
  const router = useRouter();
  const ctx = useContextMenu((s) => s.ctx);
  const [view, setView] = useState<'main' | 'playlists'>(() => initialMenuView(ctx, isAuthed()));
  const { liked, toggle } = useLike(track);
  const authed = useIsAuthed();
  const { data: playlists } = useMyPlaylists();
  const add = useAddToPlaylist();
  const to = useTranslations('oqim');
  const oqimOn = useFlag('listener.oqim');
  const oqimAccess = useOqimAccess();
  const waveAccess = useWaveAccess();
  // "Bu oqimda kamroq" — faqat oqimda hozir ijro etilayotgan trek uchun (sessiya signali).
  const currentInOqim =
    isOqimPlaying() &&
    getPlayerStore().getState().queue[getPlayerStore().getState().index]?.track.id === track.id;
  const oqimAction = (kind: 'dislike' | 'less_like_this') =>
    requireAuth(() => {
      onClose();
      if (!oqimAccess.canTune) {
        toast({
          message: to('lockedTune'),
          action: { label: to('getPremium'), onClick: () => router.push('/premium') },
        });
        return;
      }
      void (kind === 'dislike' ? dislikeTrack(track) : rejectCurrent('less_like_this'))
        .then(() => toast({ message: kind === 'dislike' ? to('dislikedToast') : to('lessToast') }))
        .catch(() => toast({ message: tt('error'), tone: 'error' }));
    });

  const go = (href: string) => {
    onClose();
    router.push(href);
  };
  const requireAuth = (fn: () => void) => () => {
    if (!isAuthed()) {
      onClose();
      useUi.getState().openLogin('generic');
      return;
    }
    fn();
  };

  if (view === 'playlists') {
    return (
      <>
        <MenuItem icon={<ChevronLeft />} onSelect={() => setView('main')}>
          {t('addToPlaylist')}
        </MenuItem>
        <div className="my-1 h-px bg-white/8" role="separator" />
        <MenuItem
          icon={<Plus />}
          onSelect={() => {
            onClose();
            useUi.getState().openCreatePlaylist(track.id);
          }}
        >
          {t('newPlaylist')}
        </MenuItem>
        {playlists?.length === 0 && (
          <p className="px-3 py-2 text-sm text-fg-3">{t('noPlaylists')}</p>
        )}
        {playlists?.map((p) => (
          <MenuItem
            key={p.id}
            icon={<Music2 />}
            onSelect={() => {
              add.mutate({ playlist: p, trackIds: [track.id] });
              onClose();
            }}
          >
            {p.title}
          </MenuItem>
        ))}
      </>
    );
  }

  const artist = track.artists[0];
  return (
    <>
      <div className="mb-1 truncate px-3 pb-1 pt-1 text-xs font-semibold uppercase tracking-wider text-fg-3">
        {track.title}
      </div>
      <MenuItem
        icon={<ListStart />}
        onSelect={requireAuth(() => {
          getPlayerStore().getState().playNext(track);
          toast({ message: tt('playingNext') });
          onClose();
        })}
      >
        {t('playNext')}
      </MenuItem>
      <MenuItem
        icon={<ListEnd />}
        onSelect={requireAuth(() => {
          getPlayerStore().getState().addToQueue(track);
          toast({ message: tt('addedToQueue') });
          onClose();
        })}
      >
        {t('addToQueue')}
      </MenuItem>
      <MenuItem
        icon={<ListPlus />}
        trailing={<ChevronRight className="size-4 text-fg-3" aria-hidden />}
        onSelect={requireAuth(() => setView('playlists'))}
      >
        {t('addToPlaylist')}
      </MenuItem>
      <MenuItem
        icon={<Heart className={cn(liked && 'fill-like text-like')} />}
        onSelect={() => {
          toggle();
          onClose();
        }}
      >
        {liked && authed ? t('unlike') : t('like')}
      </MenuItem>
      {ctx.onMoveUp && (
        <MenuItem
          icon={<ArrowUp />}
          onSelect={() => {
            ctx.onMoveUp?.();
            onClose();
          }}
        >
          {t('moveUp')}
        </MenuItem>
      )}
      {ctx.onMoveDown && (
        <MenuItem
          icon={<ArrowDown />}
          onSelect={() => {
            ctx.onMoveDown?.();
            onClose();
          }}
        >
          {t('moveDown')}
        </MenuItem>
      )}
      {ctx.onRemove && (
        <MenuItem
          icon={<Trash2 />}
          danger
          onSelect={() => {
            ctx.onRemove?.();
            onClose();
          }}
        >
          {t('removeFromPlaylist')}
        </MenuItem>
      )}
      <MenuItem
        icon={<AudioWaveform />}
        onSelect={() => {
          onClose();
          void startWaveWithToast({ type: 'track', track }, waveAccess, to, () =>
            router.push('/premium'),
          );
        }}
      >
        {to('fromTrack')}
      </MenuItem>
      {oqimOn && authed && (
        <MenuItem icon={<ThumbsDown />} onSelect={oqimAction('dislike')}>
          {to('dislike')}
        </MenuItem>
      )}
      {oqimOn && currentInOqim && (
        <MenuItem icon={<CircleMinus />} onSelect={oqimAction('less_like_this')}>
          {to('less')}
        </MenuItem>
      )}
      <div className="my-1 h-px bg-white/8" role="separator" />
      <MenuItem icon={<Music2 />} onSelect={() => go(`/track/${track.id}`)}>
        {t('goToTrack')}
      </MenuItem>
      {artist && (
        <MenuItem icon={<Mic2 />} onSelect={() => go(`/artist/${artist.id}`)}>
          {t('goToArtist')}
        </MenuItem>
      )}
      {track.album && (
        <MenuItem icon={<Disc3 />} onSelect={() => go(`/album/${track.album!.id}`)}>
          {t('goToAlbum')}
        </MenuItem>
      )}
      <MenuItem
        icon={<Share2 />}
        onSelect={() => {
          onClose();
          void shareTarget(
            { type: 'track', id: track.id, title: track.title },
            { copied: tt('linkCopied'), failed: ts('shareFailed') },
          );
        }}
      >
        {t('share')}
      </MenuItem>
    </>
  );
}

/** Global kontekst menyu (o'ng tugma, uzoq bosish yoki "…" tugmasi). Mobil ekranda pastdan chiqadi. */
export function TrackContextMenuHost() {
  const { open, x, y, track, close } = useContextMenu();
  const ref = useRef<HTMLDivElement>(null);
  const isSheet = useMediaQuery('(max-width: 639px)');
  const [pos, setPos] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    if (!open || isSheet || !ref.current) return;
    const { width, height } = ref.current.getBoundingClientRect();
    const pad = 8;
    setPos({
      left: Math.min(Math.max(pad, x), window.innerWidth - width - pad),
      top: Math.min(Math.max(pad, y), window.innerHeight - height - pad),
    });
  }, [open, x, y, isSheet, track]);

  useEffect(() => {
    if (!open) return;
    const el = ref.current;
    const focusFirst = () => el?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const raf = requestAnimationFrame(focusFirst);
    const onKey = (e: KeyboardEvent) => {
      const items = [...(el?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
      const i = items.indexOf(document.activeElement as HTMLElement);
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        items[(i + 1) % items.length]?.focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        items[(i - 1 + items.length) % items.length]?.focus();
      } else if (e.key === 'Tab') {
        e.preventDefault();
        close();
      }
    };
    const onDown = (e: PointerEvent) => {
      if (el && !el.contains(e.target as Node)) close();
    };
    const onScroll = () => !isSheet && close();
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', close);
    // ichki ko'rinish almashganda (pleylistlar) fokus birinchi bandga
    const mo = new MutationObserver(() => {
      if (!el?.contains(document.activeElement)) focusFirst();
    });
    if (el) mo.observe(el, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', close);
      mo.disconnect();
    };
  }, [open, close, isSheet]);

  if (typeof document === 'undefined') return null;
  return createPortal(
    <AnimatePresence>
      {open && track && (
        <>
          {isSheet && (
            <m.div
              key="scrim"
              className="fixed inset-0 z-[90] bg-black/60"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              aria-hidden
            />
          )}
          <m.div
            key="menu"
            ref={ref}
            role="menu"
            aria-label={track.title}
            initial={isSheet ? { y: '100%' } : { opacity: 0, scale: 0.96 }}
            animate={isSheet ? { y: 0 } : { opacity: 1, scale: 1 }}
            exit={isSheet ? { y: '100%' } : { opacity: 0, scale: 0.96 }}
            transition={
              isSheet ? { type: 'spring', stiffness: 400, damping: 40 } : { duration: 0.12 }
            }
            style={
              isSheet ? undefined : { left: pos.left, top: pos.top, transformOrigin: 'top left' }
            }
            className={cn(
              'fixed z-[91] border border-white/10 bg-elevated/95 p-1.5 shadow-pop backdrop-blur-xl',
              isSheet
                ? 'inset-x-0 bottom-0 max-h-[80dvh] overflow-y-auto rounded-t-2xl pb-[max(0.5rem,env(safe-area-inset-bottom))]'
                : 'max-h-[70vh] w-64 overflow-y-auto rounded-xl',
            )}
          >
            {isSheet && (
              <div className="mx-auto mb-2 mt-1 h-1 w-10 rounded-full bg-white/20" aria-hidden />
            )}
            <MenuBody track={track} onClose={close} />
          </m.div>
        </>
      )}
    </AnimatePresence>,
    document.body,
  );
}
