'use client';

import { formatDateTime, type PresalePublicView } from '@zornavo/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, BellRing, CheckCircle2, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useState } from 'react';
import { usePageChrome } from '@/components/layout/page-chrome';
import { NotFoundState } from '@/components/views/not-found-state';
import { Button, buttonClass } from '@/components/ui/button';
import { CoverImage } from '@/components/ui/cover-image';
import { HeroSkeleton } from '@/components/ui/skeletons';
import { ErrorState } from '@/components/ui/states';
import { isApiError } from '@/lib/api/errors';
import { getPlayerStore } from '@/stores/player-instance';
import { useAuth } from '@/stores/auth';
import { useUi } from '@/stores/ui';
import { Countdown } from './countdown';
import { presaleApi, presaleKeys } from './presale-api';
import { PreviewPlayer } from './preview-player';
import { PurchaseSheet, useUzs } from './purchase-sheet';
import { SupporterBadge } from './supporter-badge';

/** Xaridorga relizni navbatga qo'yib ijro etish (treklar ro'yxati — faqat xaridor/jamoa uchun API). */
export function usePlayPresale() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const tracks = await qc.fetchQuery({
        queryKey: presaleKeys.tracks(id),
        queryFn: () => presaleApi().tracks(id),
        staleTime: 60_000,
      });
      if (tracks.length)
        await getPlayerStore().getState().playQueue(tracks, 0, 'other', `presale-${id}`);
    },
  });
}

/** "Erta tinglash" sahifasi: artist muxlislarga ulashadigan havola (`/presale/:id`). */
export function PresaleView({ id }: { id: string }) {
  const t = useTranslations('presale');
  const authStatus = useAuth((s) => s.status);
  const q = useQuery({
    queryKey: [...presaleKeys.view(id), authStatus],
    queryFn: () => presaleApi().view(id),
    refetchOnWindowFocus: true,
  });
  usePageChrome(q.data ? q.data.album.title : t('label'), '#3f3a17');
  if (q.isError)
    return isApiError(q.error) && q.error.statusCode === 404 ? (
      <NotFoundState />
    ) : (
      <ErrorState onRetry={() => void q.refetch()} />
    );
  if (q.isLoading || !q.data) return <HeroSkeleton />;
  return <PresaleContent view={q.data} onPremiere={() => void q.refetch()} />;
}

export function PresaleContent({
  view,
  onPremiere,
}: {
  view: PresalePublicView;
  onPremiere: () => void;
}) {
  const t = useTranslations('presale');
  const locale = useLocale();
  const uzs = useUzs();
  const qc = useQueryClient();
  const authStatus = useAuth((s) => s.status);
  const openLogin = useUi((s) => s.openLogin);
  const [sheet, setSheet] = useState(false);
  const play = usePlayPresale();
  const now = Date.now();
  const premiered = Date.parse(view.premiereAt) <= now || view.status === 'ended';
  const cancelled = view.status === 'cancelled';
  const salesOpen = view.status === 'live' && Date.parse(view.startsAt) <= now && !premiered;
  const me = view.me;
  const remind = useMutation({
    mutationFn: (on: boolean) => presaleApi().remind(view.id, on),
    onSuccess: () => void qc.invalidateQueries({ queryKey: presaleKeys.view(view.id) }),
  });
  const onDone = useCallback(() => onPremiere(), [onPremiere]);

  const buy = () => {
    if (authStatus !== 'authenticated') return openLogin('generic');
    setSheet(true);
  };
  const toggleRemind = () => {
    if (authStatus !== 'authenticated') return openLogin('generic');
    remind.mutate(!me?.reminded);
  };

  return (
    <div className="px-4 pb-16 pt-4 md:px-6 lg:px-8">
      <div className="relative overflow-hidden rounded-3xl border border-white/[0.06] bg-gradient-to-br from-accent/15 via-surface to-surface p-5 md:p-8">
        <div className="flex flex-col gap-6 md:flex-row md:items-end">
          <CoverImage
            src={view.album.coverUrl}
            alt=""
            rounded="lg"
            className="size-44 shrink-0 shadow-pop md:size-56"
            priority
          />
          <div className="min-w-0 flex-1">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-accent/15 px-3 py-1 text-xs font-bold uppercase tracking-wide text-accent">
              <Sparkles className="size-3.5" aria-hidden />
              {t('label')}
            </span>
            <h1 className="mt-3 text-3xl font-extrabold tracking-tight md:text-5xl">
              {view.album.title}
            </h1>
            <p className="mt-2 text-lg font-semibold text-fg-2">
              {view.artist.slug ? (
                <Link href={`/artist/${view.artist.slug}`} className="hover:underline">
                  {view.artist.name}
                </Link>
              ) : (
                view.artist.name
              )}
            </p>
            <p className="mt-1 text-sm text-fg-3">
              {t('premiereOn', { date: formatDateTime(view.premiereAt, locale) })} ·{' '}
              {t('supporters', { count: view.supportersCount })}
            </p>
          </div>
        </div>

        {!premiered && !cancelled && (
          <div className="mt-6">
            <p className="mb-2 text-sm font-semibold text-fg-2">{t('premiereIn')}</p>
            <Countdown target={view.premiereAt} onDone={onDone} />
          </div>
        )}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section className="space-y-4 rounded-2xl border border-white/[0.06] bg-surface p-5 md:p-6">
          {cancelled ? (
            <p className="text-fg-2">{t('cancelled')}</p>
          ) : premiered ? (
            <>
              <p className="text-fg-2">{t('ended')}</p>
              <Link href={`/album/${view.album.id}`} className={buttonClass({ size: 'lg' })}>
                {t('toRelease')}
              </Link>
            </>
          ) : me?.purchased ? (
            <>
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 size-6 shrink-0 text-success" aria-hidden />
                <p className="text-fg-2">{t('purchased', { number: me.supporterNumber ?? 0 })}</p>
              </div>
              {me.supporterNumber && <SupporterBadge number={me.supporterNumber} />}
              <Button
                size="lg"
                className="w-full sm:w-auto"
                loading={play.isPending}
                onClick={() => play.mutate(view.id)}
              >
                {t('listenNow')}
              </Button>
            </>
          ) : me?.isOwner ? (
            <>
              <p className="text-fg-2">{t('owner')}</p>
              <Button
                size="lg"
                variant="outline"
                loading={play.isPending}
                onClick={() => play.mutate(view.id)}
              >
                {t('listenNow')}
              </Button>
            </>
          ) : (
            <>
              <div className="flex items-baseline gap-3">
                <span className="text-4xl font-extrabold tabular-nums" data-testid="presale-price">
                  {t('price', { amount: uzs(view.effectivePriceUzs) })}
                </span>
                {view.effectivePriceUzs < view.priceUzs && (
                  <span className="text-lg text-fg-3 line-through">
                    {t('price', { amount: uzs(view.priceUzs) })}
                  </span>
                )}
              </div>
              {salesOpen ? (
                <Button size="lg" className="w-full" onClick={buy}>
                  {authStatus === 'authenticated' ? t('buy') : t('loginToBuy')}
                </Button>
              ) : (
                <p className="text-sm text-fg-2">
                  {t('salesStart', { date: formatDateTime(view.startsAt, locale) })}
                </p>
              )}
            </>
          )}
          {!premiered && !cancelled && (
            <Button
              variant="ghost"
              size="sm"
              onClick={toggleRemind}
              loading={remind.isPending}
              aria-pressed={Boolean(me?.reminded)}
            >
              {me?.reminded ? (
                <BellRing className="size-4 text-accent" aria-hidden />
              ) : (
                <Bell className="size-4" aria-hidden />
              )}
              {me?.reminded ? t('reminded') : t('remind')}
            </Button>
          )}
          <p className="text-xs leading-relaxed text-fg-3">{t('legal')}</p>
        </section>

        {view.previewTrack && !premiered && !cancelled && (
          <aside className="rounded-2xl border border-white/[0.06] bg-surface p-5 md:p-6">
            <p className="mb-3 truncate text-sm text-fg-3">{view.previewTrack.title}</p>
            <PreviewPlayer presaleId={view.id} seconds={view.previewSeconds} />
          </aside>
        )}
      </div>
      {salesOpen && !me?.purchased && sheet && (
        <PurchaseSheet open onClose={() => setSheet(false)} view={view} />
      )}
    </div>
  );
}
