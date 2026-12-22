import { cn } from '@/lib/utils/cn';

export function Skel({ className }: { className?: string }) {
  return <div aria-hidden className={cn('skeleton rounded-md', className)} />;
}

/** TrackRow bilan bir xil balandlik va ustunlar — yuklangach siljish bo'lmaydi. */
export function TrackRowSkeleton({
  showAlbum = true,
  index = true,
}: {
  showAlbum?: boolean;
  index?: boolean;
}) {
  return (
    <div
      aria-hidden
      className="grid h-14 grid-cols-[auto_1fr_auto] items-center gap-3 px-2 sm:px-3 md:grid-cols-[2rem_minmax(0,1fr)_minmax(0,0.7fr)_auto]"
    >
      {index && <Skel className="hidden h-3 w-4 md:block" />}
      <div className="flex min-w-0 items-center gap-3 max-md:col-span-2">
        <Skel className="size-10 shrink-0 rounded" />
        <div className="flex-1 space-y-2">
          <Skel className="h-3.5 w-2/5" />
          <Skel className="h-3 w-1/4" />
        </div>
      </div>
      {showAlbum && <Skel className="hidden h-3 w-1/3 md:block" />}
      <Skel className="h-3 w-10" />
    </div>
  );
}

export function TrackListSkeleton({ rows = 6, showAlbum }: { rows?: number; showAlbum?: boolean }) {
  return (
    <div role="status" aria-busy="true" className="space-y-0.5">
      {Array.from({ length: rows }, (_, i) => (
        <TrackRowSkeleton key={i} showAlbum={showAlbum} />
      ))}
    </div>
  );
}

export function CardSkeleton({ round }: { round?: boolean }) {
  return (
    <div aria-hidden className="w-full p-3">
      <Skel className={cn('aspect-square w-full', round ? 'rounded-full' : 'rounded-lg')} />
      <Skel className={cn('mt-3 h-3.5 w-3/4', round && 'mx-auto')} />
      <Skel className={cn('mt-2 h-3 w-1/2', round && 'mx-auto')} />
    </div>
  );
}

export function ShelfSkeleton({ round, count = 6 }: { round?: boolean; count?: number }) {
  return (
    <div
      role="status"
      aria-busy="true"
      className="grid grid-flow-col auto-cols-[minmax(150px,1fr)] gap-1 overflow-hidden sm:auto-cols-[minmax(170px,1fr)]"
    >
      {Array.from({ length: count }, (_, i) => (
        <CardSkeleton key={i} round={round} />
      ))}
    </div>
  );
}

export function HeroSkeleton() {
  return (
    <div
      aria-hidden
      className="flex flex-col gap-6 px-4 pb-6 pt-8 sm:flex-row sm:items-end md:px-8"
    >
      <Skel className="mx-auto size-48 shrink-0 rounded-lg sm:mx-0 md:size-56" />
      <div className="flex-1 space-y-4">
        <Skel className="h-3 w-20" />
        <Skel className="h-10 w-2/3 md:h-14" />
        <Skel className="h-3.5 w-1/3" />
      </div>
    </div>
  );
}
