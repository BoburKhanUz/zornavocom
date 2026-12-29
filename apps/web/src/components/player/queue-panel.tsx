'use client';

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { GripVertical, ListMusic, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { AiBadge, ExplicitBadge } from '@/components/ui/badges';
import { CoverImage } from '@/components/ui/cover-image';
import { Equalizer } from '@/components/ui/equalizer';
import { IconButton } from '@/components/ui/icon-button';
import { cn } from '@/lib/utils/cn';
import { formatDuration } from '@/lib/utils/format';
import type { QueueItem } from '@/stores/player';
import { getPlayerStore, usePlayer } from '@/stores/player-instance';
import { toast } from '@/stores/toast';
import { useUi } from '@/stores/ui';

function QueueRow({
  item,
  index,
  current,
  sortable,
}: {
  item: QueueItem;
  index: number;
  current?: boolean;
  sortable?: boolean;
}) {
  const t = useTranslations('queue');
  const playing = usePlayer((s) => s.isPlaying);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.key,
    disabled: !sortable,
  });
  const { track } = item;
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        'group flex items-center gap-2 rounded-lg p-1.5 pr-1 hover:bg-white/[0.06]',
        isDragging && 'relative z-10 bg-elevated shadow-pop',
      )}
    >
      {sortable ? (
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label={t('dragHandle', { title: track.title })}
          className="flex size-8 shrink-0 cursor-grab touch-none items-center justify-center rounded text-fg-3 hover:text-fg active:cursor-grabbing"
        >
          <GripVertical className="size-4" aria-hidden />
        </button>
      ) : (
        <span className="w-1 shrink-0" />
      )}
      <button
        type="button"
        onClick={() => void getPlayerStore().getState().jumpTo(index)}
        className="flex min-w-0 flex-1 items-center gap-3 text-left"
      >
        <div className="relative shrink-0">
          <CoverImage src={track.coverUrl} alt="" className="size-10" rounded="sm" />
          {current && (
            <span className="absolute inset-0 flex items-center justify-center rounded-sm bg-black/50">
              <Equalizer playing={playing} />
            </span>
          )}
        </div>
        <span className="min-w-0 flex-1">
          <span
            className={cn(
              'block truncate text-sm font-medium',
              current ? 'text-accent' : 'text-fg',
            )}
          >
            {track.title}
          </span>
          <span className="flex items-center gap-1.5 truncate text-xs text-fg-2">
            {track.explicit && <ExplicitBadge />}
            {track.ai && <AiBadge />}
            <span className="truncate">{track.artists.map((a) => a.name).join(', ')}</span>
          </span>
        </span>
        <span className="text-xs tabular-nums text-fg-3">{formatDuration(track.durationSec)}</span>
      </button>
      {!current && (
        <IconButton
          label={t('remove')}
          size="sm"
          onClick={() => getPlayerStore().getState().removeAt(index)}
          className="opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
        >
          <X className="size-4" aria-hidden />
        </IconButton>
      )}
    </li>
  );
}

/** Navbat ro'yxati: sudrab tartiblash (sichqoncha, teginish, klaviatura: Space + strelkalar). */
export function QueueList({ className }: { className?: string }) {
  const t = useTranslations('queue');
  const tt = useTranslations('toast');
  const queue = usePlayer((s) => s.queue);
  const index = usePlayer((s) => s.index);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const current = queue[index];
  const upcoming = queue.slice(index + 1);

  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const from = queue.findIndex((q) => q.key === e.active.id);
    const to = queue.findIndex((q) => q.key === e.over!.id);
    getPlayerStore().getState().move(from, to);
  };

  if (!current) {
    return (
      <div className={cn('flex flex-col items-center px-6 py-16 text-center', className)}>
        <ListMusic className="mb-4 size-10 text-fg-3" aria-hidden />
        <p className="font-semibold">{t('empty')}</p>
        <p className="mt-1.5 text-sm text-fg-2">{t('emptyHint')}</p>
      </div>
    );
  }
  return (
    <div className={className}>
      <h3 className="mb-2 px-2 text-sm font-bold text-fg-2">{t('nowPlaying')}</h3>
      {/* DndContext o'zining yashirin tavsif elementlarini chiqaradi — ular <ul> ichida bo'lmasligi kerak (axe list) */}
      <DndContext sensors={sensors} collisionDetection={closestCenter}>
        <SortableContext items={[current.key]}>
          <ul>
            <QueueRow item={current} index={index} current />
          </ul>
        </SortableContext>
      </DndContext>
      {upcoming.length > 0 && (
        <>
          <div className="mb-2 mt-6 flex items-center justify-between px-2">
            <h3 className="text-sm font-bold text-fg-2">{t('nextUp')}</h3>
            <button
              type="button"
              onClick={() => {
                getPlayerStore().getState().clearUpcoming();
                toast({ message: tt('queueCleared') });
              }}
              className="rounded-full px-2 py-1 text-xs font-semibold text-fg-2 hover:text-fg"
            >
              {t('clear')}
            </button>
          </div>
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext
              items={upcoming.map((q) => q.key)}
              strategy={verticalListSortingStrategy}
            >
              <ul>
                {upcoming.map((item, i) => (
                  <QueueRow key={item.key} item={item} index={index + 1 + i} sortable />
                ))}
              </ul>
            </SortableContext>
          </DndContext>
        </>
      )}
    </div>
  );
}

/** Desktopda o'ng tomondan chiqadigan navbat paneli. */
export function QueuePanel() {
  const t = useTranslations('queue');
  const tc = useTranslations('common');
  const open = useUi((s) => s.queueOpen);
  const toggle = useUi((s) => s.toggleQueue);
  return (
    <AnimatePresence>
      {open && (
        <m.aside
          aria-label={t('title')}
          initial={{ x: '100%', opacity: 0.6 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: '100%', opacity: 0.6 }}
          transition={{ type: 'spring', stiffness: 380, damping: 40 }}
          className="print:hidden fixed bottom-[var(--player-h)] right-0 top-0 z-30 hidden w-[360px] flex-col border-l border-white/[0.06] bg-surface/95 backdrop-blur-xl md:flex"
        >
          <div className="flex h-[var(--header-h)] shrink-0 items-center justify-between px-5 pt-[var(--safe-top)]">
            <h2 className="text-lg font-bold">{t('title')}</h2>
            <IconButton label={tc('close')} onClick={() => toggle(false)} size="sm">
              <X className="size-5" aria-hidden />
            </IconButton>
          </div>
          <QueueList className="flex-1 overflow-y-auto px-3 pb-6" />
        </m.aside>
      )}
    </AnimatePresence>
  );
}
