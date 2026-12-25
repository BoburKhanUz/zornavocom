'use client';
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Eye, EyeOff, Send, Smartphone } from 'lucide-react';
import { LOCALES, type AdminHomeSectionConfig } from '@zornavo/shared';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  LOCALE_LABELS,
  PageHeader,
  Segmented,
  Skeleton,
  SortableList,
  Switch,
  cn,
  formatDate,
  toast,
} from '@zornavo/panel-ui';
import type { Locale } from '@zornavo/shared';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { useResource } from '@/lib/hooks';

export default function HomeLayoutPage() {
  const { t, locale } = useT();
  const api = getApi();
  const qc = useQueryClient();
  const q = useResource('homeSections');
  const [loc, setLoc] = useState<Locale>('uz-Latn');
  const [items, setItems] = useState<AdminHomeSectionConfig[]>([]);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (q.data) setItems(q.data);
  }, [q.data]);
  const visibleFor = items.filter((s) => s.locales.includes(loc));
  const change = (next: AdminHomeSectionConfig[]) => {
    setItems(next);
    setDirty(true);
  };
  const reorder = (subset: AdminHomeSectionConfig[]) => {
    // Faqat tanlangan tildagi bo'limlar tartibi o'zgaradi; qolganlar o'z joyida
    const queue = [...subset];
    change(items.map((s) => (s.locales.includes(loc) ? queue.shift()! : s)));
  };
  const publish = async () => {
    await api.action('home.publish', { target: loc, order: items.map((s) => s.id) });
    qc.setQueryData(['res', 'homeSections'], items);
    setDirty(false);
    toast.success(t('home.published'));
  };
  const schedule = (s: AdminHomeSectionConfig) =>
    s.startsAt || s.endsAt
      ? `${s.startsAt ? formatDate(s.startsAt, locale, { day: 'numeric', month: 'short' }) : '…'} – ${s.endsAt ? formatDate(s.endsAt, locale, { day: 'numeric', month: 'short' }) : '…'}`
      : t('home.always');
  return (
    <>
      <PageHeader
        title={t('home.title')}
        description={t('home.subtitle')}
        actions={
          <Button disabled={!dirty} onClick={() => void publish()}>
            <Send /> {t('home.publish')}
          </Button>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Segmented
          label={t('home.locale')}
          value={loc}
          onChange={setLoc}
          options={LOCALES.map((l) => ({ value: l, label: LOCALE_LABELS[l].short }))}
        />
        {dirty && (
          <Badge tone="warning" dot>
            {t('home.unsaved')}
          </Badge>
        )}
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card>
          <CardHeader title={LOCALE_LABELS[loc].name} description={t('home.drag')} />
          <CardBody>
            {q.isLoading ? (
              <Skeleton className="h-80" />
            ) : (
              <SortableList
                items={visibleFor}
                getId={(s) => s.id}
                onReorder={reorder}
                handleLabel={t('home.drag')}
                render={(s, i) => (
                  <div
                    className={cn(
                      'flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1',
                      !s.visible && 'opacity-50',
                    )}
                  >
                    <span className="w-5 text-right text-xs tabular text-fg-subtle">{i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-fg">{s.title[loc]}</p>
                      <p className="flex flex-wrap items-center gap-2 text-xs text-fg-subtle">
                        <span>{t(`home.types.${s.type}`)}</span>
                        <span className="inline-flex items-center gap-1">
                          <CalendarClock className="size-3" /> {schedule(s)}
                        </span>
                      </p>
                    </div>
                    <Switch
                      checked={s.visible}
                      aria-label={`${s.title[loc]}: ${t('home.visible')}`}
                      onCheckedChange={(v) =>
                        change(items.map((x) => (x.id === s.id ? { ...x, visible: v } : x)))
                      }
                    />
                    {s.visible ? (
                      <Eye className="size-4 text-fg-subtle" aria-hidden />
                    ) : (
                      <EyeOff className="size-4 text-fg-subtle" aria-hidden />
                    )}
                  </div>
                )}
              />
            )}
          </CardBody>
        </Card>
        <Card className="xl:sticky xl:top-24 xl:self-start">
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <Smartphone className="size-4 text-fg-subtle" /> {t('home.preview')}
              </span>
            }
          />
          <CardBody>
            <div className="mx-auto w-full max-w-[260px] rounded-[2rem] border-4 border-white/10 bg-bg p-3">
              <div className="mb-3 h-1.5 w-16 rounded-full bg-white/10 mx-auto" />
              <div className="flex flex-col gap-3">
                {visibleFor
                  .filter((s) => s.visible)
                  .map((s) => (
                    <div key={s.id}>
                      <p className="mb-1.5 truncate text-[11px] font-bold text-fg">
                        {s.title[loc]}
                      </p>
                      {s.type === 'hero_banner' ? (
                        <div className="h-16 rounded-lg bg-gradient-to-r from-amber-500/50 to-orange-600/30" />
                      ) : (
                        <div className="flex gap-1.5">
                          {Array.from({ length: 4 }, (_, k) => (
                            <div
                              key={k}
                              className={cn(
                                'size-12 shrink-0 bg-white/10',
                                s.type === 'artists' ? 'rounded-full' : 'rounded-md',
                              )}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
              </div>
            </div>
          </CardBody>
        </Card>
      </div>
    </>
  );
}
