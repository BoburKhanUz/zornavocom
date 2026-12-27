import { Skel, TrackListSkeleton } from '@/components/ui/skeletons';

/**
 * Bosilgan zahoti ko'rinadigan holat (Next.js uni oldindan yuklab qo'yadi). Kechikib paydo bo'ladi:
 * sahifa tez kelsa skelet miltillamaydi.
 */
export default function Loading() {
  return (
    <div className="route-loading space-y-6 px-4 pt-6 md:px-8">
      <Skel className="h-9 w-56" />
      <TrackListSkeleton rows={8} />
    </div>
  );
}
