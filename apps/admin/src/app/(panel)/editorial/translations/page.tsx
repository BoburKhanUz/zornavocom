'use client';
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Search, Wand2 } from 'lucide-react';
import { LOCALES, type Locale } from '@zornavo/shared';
import { latnToCyrl } from '@zornavo/panel-ui/i18n';
import {
  Button,
  Card,
  Checkbox,
  Input,
  LOCALE_LABELS,
  PageHeader,
  Progress,
  Skeleton,
  cn,
  formatPercent,
  toast,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { useResource } from '@/lib/hooks';
import type { TranslationRow } from '@/lib/mock-data';

export default function TranslationsPage() {
  const { t, locale } = useT();
  const api = getApi();
  const qc = useQueryClient();
  const q = useResource('translations');
  const [rows, setRows] = useState<TranslationRow[]>([]);
  const [search, setSearch] = useState('');
  const [missingOnly, setMissingOnly] = useState(false);
  useEffect(() => {
    if (q.data) setRows(q.data);
  }, [q.data]);
  const pct = (l: Locale) =>
    rows.length ? rows.filter((r) => r[l].trim()).length / rows.length : 0;
  const visible = rows.filter(
    (r) =>
      (!missingOnly || LOCALES.some((l) => !r[l].trim())) &&
      `${r.key} ${LOCALES.map((l) => r[l]).join(' ')}`.toLowerCase().includes(search.toLowerCase()),
  );
  const commit = async (key: string, l: Locale, value: string) => {
    const orig = q.data?.find((r) => r.key === key);
    if (orig && orig[l] === value) return;
    await api.update('translations', key, { [l]: value } as Partial<TranslationRow>);
    qc.setQueryData<TranslationRow[]>(['res', 'translations'], (list) =>
      list?.map((r) => (r.key === key ? { ...r, [l]: value } : r)),
    );
    toast.success(t('translations.saved'));
  };
  const autoCyrl = async () => {
    const targets = rows.filter((r) => !r['uz-Cyrl'].trim() && r['uz-Latn'].trim());
    for (const r of targets)
      await api.update('translations', r.key, { 'uz-Cyrl': latnToCyrl(r['uz-Latn']) });
    const next = rows.map((r) =>
      !r['uz-Cyrl'].trim() && r['uz-Latn'].trim()
        ? { ...r, 'uz-Cyrl': latnToCyrl(r['uz-Latn']) }
        : r,
    );
    setRows(next);
    qc.setQueryData(['res', 'translations'], next);
    toast.success(t('translations.filled', { count: targets.length }));
  };
  return (
    <>
      <PageHeader
        title={t('translations.title')}
        description={t('translations.subtitle')}
        actions={
          <Button variant="secondary" onClick={() => void autoCyrl()}>
            <Wand2 /> {t('translations.autoCyrl')}
          </Button>
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {LOCALES.map((l) => (
          <Card key={l} className="p-4">
            <p className="flex justify-between text-sm">
              <span className="text-fg-muted">{LOCALE_LABELS[l].name}</span>
              <span className="font-semibold tabular text-fg">
                {formatPercent(pct(l), locale, 0)}
              </span>
            </p>
            <Progress
              value={pct(l)}
              tone={pct(l) === 1 ? 'success' : 'accent'}
              className="mt-2"
              label={t('translations.progress', {
                locale: LOCALE_LABELS[l].name,
                percent: Math.round(pct(l) * 100),
              })}
            />
          </Card>
        ))}
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" />
          <Input
            className="pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('common.searchPlaceholder')}
            aria-label={t('common.search')}
          />
        </div>
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-fg">
          <Checkbox checked={missingOnly} onCheckedChange={(v) => setMissingOnly(v === true)} />{' '}
          {t('translations.missingOnly')}
        </label>
      </div>
      <Card className="overflow-x-auto">
        {q.isLoading ? (
          <Skeleton className="m-4 h-60" />
        ) : (
          <table className="w-full min-w-[900px] text-sm">
            <thead className="sticky top-0 bg-bg-raised text-left text-xs uppercase tracking-wide text-fg-subtle">
              <tr>
                <th className="px-4 py-3 font-medium">{t('translations.key')}</th>
                {LOCALES.map((l) => (
                  <th key={l} className="px-2 py-3 font-medium">
                    {LOCALE_LABELS[l].short}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {visible.map((r) => (
                <tr key={r.key}>
                  <td className="px-4 py-2 font-mono text-xs text-fg-muted">{r.key}</td>
                  {LOCALES.map((l) => (
                    <td key={l} className="px-2 py-1.5">
                      <Input
                        lang={l}
                        aria-label={`${r.key} — ${LOCALE_LABELS[l].name}`}
                        value={r[l]}
                        onChange={(e) =>
                          setRows((list) =>
                            list.map((x) => (x.key === r.key ? { ...x, [l]: e.target.value } : x)),
                          )
                        }
                        onBlur={(e) => void commit(r.key, l, e.target.value)}
                        className={cn(
                          'h-9',
                          !r[l].trim() && 'border-amber-400/50 bg-amber-500/[0.05]',
                        )}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}
