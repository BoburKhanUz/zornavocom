'use client';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { FileSignature, PenLine, Send, ShieldCheck } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  Dialog,
  DialogContent,
  Field,
  PageHeader,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  formatDate,
  formatDateTime,
  formatNumber,
  toast,
  useStepUp,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { useInvalidate, useResource } from '@/lib/hooks';
import { gapsApi } from '@/lib/api-ext/gaps';
import { errorText } from '@/lib/api-ext/error-text';
import { useSession } from '@/components/session';
import { ResourceTable } from '@/components/resource-table';
import type { ContractTemplate } from '@/lib/mock-data';

type TextLocale = 'uz-Latn' | 'uz-Cyrl' | 'ru' | 'en';
const TEXT_LOCALES: TextLocale[] = ['uz-Latn', 'uz-Cyrl', 'ru', 'en'];
/** Til nomlari o'z tilida (endonim) — tarjima qilinmaydi. */
const LANG_LABEL: Record<TextLocale, string> = {
  'uz-Latn': 'Oʻzbek',
  'uz-Cyrl': 'Ўзбек',
  ru: 'Русский',
  en: 'English',
};

function TemplateEditor({ tpl }: { tpl: ContractTemplate }) {
  const { t, locale } = useT();
  const api = getApi();
  const qc = useQueryClient();
  const initial: Partial<Record<TextLocale, string>> = {
    ...(tpl.texts ?? {}),
    'uz-Latn': tpl.texts?.['uz-Latn'] ?? tpl.body,
  };
  const [texts, setTexts] = useState(initial);
  const [lang, setLang] = useState<TextLocale>('uz-Latn');
  const body = texts['uz-Latn'] ?? '';
  const [changes, setChanges] = useState('');
  const [confirm, setConfirm] = useState(false);
  const dirty = TEXT_LOCALES.some((l) => (texts[l] ?? '') !== (initial[l] ?? ''));
  return (
    <Card>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <FileSignature className="size-5 text-accent" /> {tpl.name}
          </span>
        }
        description={`${t('contracts.currentVersion')}: v${tpl.version} · ${formatDate(tpl.publishedAt, locale)} · ${formatNumber(tpl.signatures, locale)} ${t('cols.signatures').toLowerCase()} · ${tpl.pending} ${t('status.pending').toLowerCase()}`}
        action={<Badge tone="accent">v{tpl.version}</Badge>}
      />
      <CardBody className="flex flex-col gap-4">
        <Tabs value={lang} onValueChange={(v) => setLang(v as TextLocale)}>
          <TabsList>
            {TEXT_LOCALES.map((l) => (
              <TabsTrigger key={l} value={l}>
                {LANG_LABEL[l]}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <Field label={`${t('contracts.body')} · ${LANG_LABEL[lang]}`}>
          <Textarea
            rows={10}
            lang={lang}
            className="font-mono text-sm"
            value={texts[lang] ?? ''}
            onChange={(e) => setTexts((x) => ({ ...x, [lang]: e.target.value }))}
          />
        </Field>
        <Field label={t('contracts.changes')} hint={tpl.changes}>
          <Textarea
            rows={2}
            value={changes}
            maxLength={500}
            onChange={(e) => setChanges(e.target.value)}
          />
        </Field>
        <div className="flex justify-end">
          <Button disabled={!dirty || !changes.trim()} onClick={() => setConfirm(true)}>
            <Send /> {t('contracts.publishVersion')} v{tpl.version + 1}
          </Button>
        </div>
      </CardBody>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        danger={false}
        title={t('contracts.publishConfirm')}
        description={t('contracts.publishBody')}
        confirmLabel={t('contracts.publishVersion')}
        cancelLabel={t('common.cancel')}
        onConfirm={async () => {
          const next = {
            ...tpl,
            body,
            texts,
            changes,
            version: tpl.version + 1,
            publishedAt: new Date().toISOString(),
            pending: tpl.signatures + tpl.pending,
            signatures: 0,
          };
          await api.update('contractTemplates', tpl.id, next);
          qc.setQueryData<ContractTemplate[]>(['res', 'contractTemplates'], (l) =>
            l?.map((x) => (x.id === tpl.id ? next : x)),
          );
          setConfirm(false);
          setChanges('');
          toast.success(t('contracts.published'));
        }}
      />
    </Card>
  );
}

type SigExtra = { countersignedAt?: string | null; revoked?: boolean };

export default function ContractsPage() {
  const { t, locale } = useT();
  const { can } = useSession();
  const stepUp = useStepUp();
  const invalidate = useInvalidate();
  const q = useResource('contractTemplates');
  // Platforma nomidan qarshi imzo (POST /admin/contracts/signatures/:id/countersign): step-up + izoh, bir marta.
  const [counter, setCounter] = useState<{ id: string; signer: string } | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Record<string, string>>({});
  const countersign = async () => {
    if (!counter || !(await stepUp('contracts.countersign'))) return;
    setBusy(true);
    try {
      const r = await gapsApi().countersign(counter.id, note.trim() || undefined);
      setDone((d) => ({ ...d, [counter.id]: r.countersignedAt }));
      toast.success(t('xGaps.countersign.done'));
      setCounter(null);
      setNote('');
      await invalidate('signatures');
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <PageHeader title={t('contracts.title')} description={t('contracts.subtitle')} />
      <Tabs defaultValue="templates">
        <TabsList>
          <TabsTrigger value="templates">{t('contracts.tabTemplates')}</TabsTrigger>
          <TabsTrigger value="signatures">{t('contracts.tabSignatures')}</TabsTrigger>
        </TabsList>
        <TabsContent value="templates" className="flex max-w-4xl flex-col gap-4">
          {q.isLoading && <Skeleton className="h-96 rounded-xl" />}
          {q.data?.map((tpl) => (
            <TemplateEditor key={`${tpl.id}-${tpl.version}`} tpl={tpl} />
          ))}
        </TabsContent>
        <TabsContent value="signatures">
          <ResourceTable
            resource="signatures"
            label={t('contracts.tabSignatures')}
            searchText={(s) => `${s.signer} ${s.template} ${s.hash}`}
            initialSort={{ id: 'at', dir: 'desc' }}
            columns={[
              {
                id: 'signer',
                header: t('cols.artist'),
                primary: true,
                sortValue: (s) => s.signer,
                cell: (s) => <span className="font-medium text-fg">{s.signer}</span>,
              },
              {
                id: 'tpl',
                header: t('contracts.tabTemplates'),
                cell: (s) => s.template,
                hideOnMobile: true,
              },
              {
                id: 'v',
                header: t('cols.version'),
                cell: (s) => (
                  <Badge
                    tone={s.version === 3 || s.template.startsWith('Leybl') ? 'success' : 'neutral'}
                  >
                    v{s.version}
                  </Badge>
                ),
              },
              {
                id: 'at',
                header: t('contracts.signedAt'),
                sortValue: (s) => s.signedAt,
                cell: (s) => formatDateTime(s.signedAt, locale),
              },
              {
                id: 'ip',
                header: t('cols.ip'),
                cell: (s) => <span className="font-mono text-xs">{s.ip}</span>,
                hideOnMobile: true,
              },
              {
                id: 'hash',
                header: t('contracts.hash'),
                cell: (s) => <span className="font-mono text-xs text-fg-subtle">{s.hash}</span>,
                hideOnMobile: true,
              },
              {
                id: 'counter',
                header: t('xGaps.countersign.column'),
                cell: (s) => {
                  const at = done[s.id] ?? (s as typeof s & SigExtra).countersignedAt;
                  return at ? (
                    <span className="inline-flex items-center gap-1 text-xs text-emerald-300">
                      <ShieldCheck className="size-3.5" /> {formatDate(at, locale)}
                    </span>
                  ) : (
                    <span className="text-xs text-fg-subtle">—</span>
                  );
                },
              },
            ]}
            rowActions={(s) =>
              can('contracts.manage') &&
              !(done[s.id] ?? (s as typeof s & SigExtra).countersignedAt) &&
              !(s as typeof s & SigExtra).revoked && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setCounter({ id: s.id, signer: s.signer });
                    setNote('');
                  }}
                >
                  <PenLine /> {t('xGaps.countersign.action')}
                </Button>
              )
            }
          />
          <Dialog open={!!counter} onOpenChange={(o) => !o && !busy && setCounter(null)}>
            <DialogContent
              title={`${t('xGaps.countersign.title')}: ${counter?.signer ?? ''}`}
              description={t('xGaps.countersign.hint')}
              closeLabel={t('common.close')}
              footer={
                <>
                  <Button variant="secondary" disabled={busy} onClick={() => setCounter(null)}>
                    {t('common.cancel')}
                  </Button>
                  <Button loading={busy} onClick={() => void countersign()}>
                    <PenLine /> {t('xGaps.countersign.action')}
                  </Button>
                </>
              }
            >
              <Field label={t('xGaps.countersign.note')} optionalLabel={t('common.optional')}>
                <Textarea
                  rows={2}
                  maxLength={500}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </Field>
            </DialogContent>
          </Dialog>
        </TabsContent>
      </Tabs>
    </>
  );
}
