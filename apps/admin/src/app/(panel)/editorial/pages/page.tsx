'use client';
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, FileText, Plus, Save, Send, Undo2 } from 'lucide-react';
import { LEGAL_DOCUMENTS, LOCALES, type Locale } from '@zornavo/shared';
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
import { errorText } from '@/lib/api-ext/error-text';
import { emptyLocalized, slugFrom, slugOk } from '@/lib/edit-forms';
import { useResource } from '@/lib/hooks';
import { FormDialog } from '@/components/edit-form';
import type { StaticPage } from '@/lib/mock-data';

/** Huquqiy hujjatlar (shartlar, maxfiylik) saytda aynan shu manzil bilan qidiriladi — almashtirilmaydi. */
const isLegal = (slug: string | undefined) => LEGAL_DOCUMENTS.some((d) => d.slug === slug);

export default function PagesCms() {
  const { t, locale } = useT();
  const api = getApi();
  const qc = useQueryClient();
  const q = useResource('pages');
  const [activeId, setActiveId] = useState<string | null>(null);
  const active = q.data?.find((p) => p.id === activeId) ?? q.data?.[0];
  const [draft, setDraft] = useState<StaticPage | null>(null);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const setCache = (fn: (l: StaticPage[]) => StaticPage[]) =>
    qc.setQueryData<StaticPage[]>(['res', 'pages'], (l) => fn(l ?? []));
  useEffect(() => {
    if (active) setDraft(active);
  }, [active]);
  const missing = (p: StaticPage) =>
    LOCALES.filter((l) => !p.title[l]?.trim() || !p.body[l]?.trim());
  const slugValid = !!draft && (slugOk(draft.slug, 120) || draft.slug === active?.slug);
  const save = async (status?: StaticPage['status']) => {
    if (!draft || !slugValid) return;
    const next = { ...draft, status: status ?? draft.status, updatedAt: new Date().toISOString() };
    setBusy(true);
    try {
      const saved = (await api.update('pages', draft.id, next)) ?? next;
      setCache((l) => l.map((p) => (p.id === saved.id ? saved : p)));
      toast.success(t(status === 'draft' ? 'xEdit.pages.nowDraft' : 'pages.saved'));
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setBusy(false);
    }
  };
  const setField = (field: 'title' | 'body', l: Locale, v: string) =>
    draft && setDraft({ ...draft, [field]: { ...draft[field], [l]: v } });
  return (
    <>
      <PageHeader
        title={t('pages.title')}
        description={t('pages.subtitle')}
        actions={
          <Button variant="secondary" onClick={() => setCreating(true)}>
            <Plus /> {t('pages.new')}
          </Button>
        }
      />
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
                <div className="flex flex-wrap gap-2 sm:ml-auto">
                  {active?.status === 'published' && (
                    <Button variant="ghost" disabled={busy} onClick={() => void save('draft')}>
                      <Undo2 /> {t('xEdit.pages.toDraft')}
                    </Button>
                  )}
                  <Button
                    variant="secondary"
                    disabled={!slugValid || busy}
                    onClick={() => void save()}
                  >
                    <Save /> {t('common.save')}
                  </Button>
                  <Button
                    disabled={missing(draft).length > 0 || !slugValid || busy}
                    onClick={() => void save('published')}
                  >
                    <Send /> {t('home.publish')}
                  </Button>
                </div>
              </div>
              <Field
                label={t('xEdit.slug')}
                hint={t(isLegal(active?.slug) ? 'xEdit.pages.slugLegal' : 'xEdit.pages.slugHint')}
                error={!slugValid ? t('xEdit.slugError') : undefined}
              >
                <Input
                  className="font-mono"
                  value={draft.slug}
                  maxLength={120}
                  disabled={isLegal(active?.slug)}
                  autoCapitalize="none"
                  spellCheck={false}
                  onChange={(e) =>
                    setDraft({ ...draft, slug: e.target.value.toLowerCase().trim() })
                  }
                />
              </Field>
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
      {creating && (
        <NewPageDialog
          onClose={() => setCreating(false)}
          onCreated={(p) => {
            setCache((l) => [p, ...l.filter((x) => x.id !== p.id)]);
            setActiveId(p.id);
          }}
        />
      )}
    </>
  );
}

function NewPageDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (p: StaticPage) => void;
}) {
  const { t } = useT();
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [touched, setTouched] = useState(false);
  const value = touched ? slug : slugFrom(title, 120);
  const valid = slugOk(value, 120);
  const create = async () => {
    const saved = await getApi().create('pages', {
      id: `pg_${Date.now()}`,
      slug: value,
      title: { ...emptyLocalized(), 'uz-Latn': title.trim() },
      body: emptyLocalized(),
      status: 'draft',
      updatedAt: new Date().toISOString(),
    });
    onCreated(saved);
    toast.success(t('common.created'));
  };
  return (
    <FormDialog
      title={t('pages.new')}
      description={t('xEdit.pages.newHint')}
      isNew
      valid={title.trim().length > 0 && valid}
      onSave={create}
      onClose={onClose}
    >
      <Field label={`${t('cols.title')} (${LOCALE_LABELS['uz-Latn'].short})`}>
        <Input value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field
        label={t('xEdit.slug')}
        hint={t('xEdit.slugRule')}
        error={value && !valid ? t('xEdit.slugError') : undefined}
      >
        <Input
          className="font-mono"
          value={value}
          maxLength={120}
          autoCapitalize="none"
          spellCheck={false}
          onChange={(e) => {
            setTouched(true);
            setSlug(e.target.value.toLowerCase().trim());
          }}
        />
      </Field>
    </FormDialog>
  );
}
