'use client';
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, FileText, Save, Send } from 'lucide-react';
import { LOCALES, type Locale } from '@zornavo/shared';
import {
  Badge,
  Button,
  Card,
  CardBody,
  Field,
  Input,
  LOCALE_LABELS,
  PageHeader,
  Skeleton,
  StatusBadge,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  cn,
  formatDateTime,
  toast,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { useResource } from '@/lib/hooks';
import type { StaticPage } from '@/lib/mock-data';

export default function PagesCms() {
  const { t, locale } = useT();
  const api = getApi();
  const qc = useQueryClient();
  const q = useResource('pages');
  const [activeId, setActiveId] = useState<string | null>(null);
  const active = q.data?.find((p) => p.id === activeId) ?? q.data?.[0];
  const [draft, setDraft] = useState<StaticPage | null>(null);
  useEffect(() => {
    if (active) setDraft(active);
  }, [active]);
  const missing = (p: StaticPage) =>
    LOCALES.filter((l) => !p.title[l]?.trim() || !p.body[l]?.trim());
  const save = async (status?: StaticPage['status']) => {
    if (!draft) return;
    const next = { ...draft, status: status ?? draft.status, updatedAt: new Date().toISOString() };
    await api.update('pages', draft.id, next);
    qc.setQueryData<StaticPage[]>(['res', 'pages'], (l) =>
      l?.map((p) => (p.id === next.id ? next : p)),
    );
    toast.success(t('pages.saved'));
  };
  const setField = (field: 'title' | 'body', l: Locale, v: string) =>
    draft && setDraft({ ...draft, [field]: { ...draft[field], [l]: v } });
  return (
    <>
      <PageHeader title={t('pages.title')} description={t('pages.subtitle')} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        <Card className="self-start overflow-hidden">
          <ul className="divide-y divide-line">
            {q.isLoading && (
              <li className="p-4">
                <Skeleton className="h-24" />
              </li>
            )}
            {q.data?.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => setActiveId(p.id)}
                  aria-current={p.id === active?.id}
                  className={cn(
                    'flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left',
                    p.id === active?.id ? 'bg-accent/[0.07]' : 'hover:bg-white/[0.03]',
                  )}
                >
                  <FileText className="size-4 shrink-0 text-fg-subtle" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-fg">
                      {p.title[locale] || p.title['uz-Latn']}
                    </span>
                    <span className="block font-mono text-xs text-fg-subtle">/{p.slug}</span>
                  </span>
                  {missing(p).length > 0 && (
                    <AlertTriangle
                      className="size-4 text-amber-300"
                      aria-label={t('pages.missingLocale', { locale: missing(p).join(', ') })}
                    />
                  )}
                </button>
              </li>
            ))}
          </ul>
        </Card>
        {draft && (
          <Card>
            <CardBody className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge
                  status={draft.status}
                  label={draft.status === 'published' ? t('pages.published') : t('pages.draft')}
                />
                <span className="text-xs text-fg-subtle">
                  {t('pages.lastEdited', { date: formatDateTime(draft.updatedAt, locale) })}
                </span>
                <div className="ml-auto flex gap-2">
                  <Button variant="secondary" onClick={() => void save()}>
                    <Save /> {t('common.save')}
                  </Button>
                  <Button
                    disabled={missing(draft).length > 0}
                    onClick={() => void save('published')}
                  >
                    <Send /> {t('home.publish')}
                  </Button>
                </div>
              </div>
              <Tabs defaultValue="uz-Latn">
                <TabsList>
                  {LOCALES.map((l) => (
                    <TabsTrigger key={l} value={l}>
                      {LOCALE_LABELS[l].short}
                      {(!draft.title[l]?.trim() || !draft.body[l]?.trim()) && (
                        <span
                          className="ml-1.5 size-1.5 rounded-full bg-amber-300"
                          aria-label={t('pages.missingLocale', { locale: LOCALE_LABELS[l].name })}
                        />
                      )}
                    </TabsTrigger>
                  ))}
                </TabsList>
                {LOCALES.map((l) => (
                  <TabsContent key={l} value={l} className="flex flex-col gap-4">
                    {(!draft.title[l]?.trim() || !draft.body[l]?.trim()) && (
                      <Badge tone="warning">
                        {t('pages.missingLocale', { locale: LOCALE_LABELS[l].name })}
                      </Badge>
                    )}
                    <Field label={t('cols.title')}>
                      <Input
                        lang={l}
                        value={draft.title[l] ?? ''}
                        maxLength={120}
                        onChange={(e) => setField('title', l, e.target.value)}
                      />
                    </Field>
                    <Field label={t('pages.body')} hint={t('pages.bodyHint')}>
                      <Textarea
                        lang={l}
                        rows={14}
                        className="font-mono text-sm"
                        value={draft.body[l] ?? ''}
                        onChange={(e) => setField('body', l, e.target.value)}
                      />
                    </Field>
                  </TabsContent>
                ))}
              </Tabs>
            </CardBody>
          </Card>
        )}
      </div>
    </>
  );
}
