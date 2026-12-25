'use client';
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, UserCheck } from 'lucide-react';
import type { ClaimableArtist } from '@zornavo/shared';
import {
  Avatar,
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  StatusBadge,
  Textarea,
  cn,
  formatDate,
  toast,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { errorMessage, getApi } from '@/lib/api';
import { Docs, useDocs } from './docs-upload';

/** Qidiruv so'rovini kechiktirish (har bosishda API chaqirilmasin). */
function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

/** "Bu mening sahifam": platformadagi mavjud (egasi yo'q) artist sahifasiga da'vo — hujjatlar bilan moderatsiyaga. */
export function ClaimCard() {
  const { t, locale } = useT();
  const api = getApi();
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const term = useDebounced(q.trim());
  const [picked, setPicked] = useState<ClaimableArtist | null>(null);
  const [message, setMessage] = useState('');
  const [docErr, setDocErr] = useState<string | undefined>();
  const docs = useDocs();
  const search = useQuery({
    queryKey: ['claimable', term],
    queryFn: () => api.claimableArtists(term),
    enabled: term.length >= 2,
  });
  const mine = useQuery({ queryKey: ['claims'], queryFn: () => api.claims() });
  const submit = useMutation({
    mutationFn: () =>
      api.createClaim({
        artistId: picked!.id,
        message: message.trim() || undefined,
        documentUploadIds: docs.ids,
      }),
    onSuccess: () => {
      toast.success(t('claims.sent'));
      setPicked(null);
      setMessage('');
      setQ('');
      void qc.invalidateQueries({ queryKey: ['claims'] });
    },
    onError: (e) => toast.error(errorMessage(t, e)),
  });
  const send = () => {
    if (!docs.ids.length) return setDocErr(t('validation.required'));
    setDocErr(undefined);
    submit.mutate();
  };
  return (
    <Card>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <UserCheck className="size-5 text-accent" /> {t('claims.title')}
          </span>
        }
        description={t('claims.subtitle')}
      />
      <CardBody className="flex flex-col gap-4">
        {mine.data && mine.data.length > 0 && (
          <ul className="flex flex-col gap-2" aria-label={t('claims.mine')}>
            {mine.data.map((c) => (
              <li
                key={c.id}
                className="flex flex-wrap items-center gap-2 rounded-lg border border-line p-3 text-sm"
              >
                <span className="font-medium text-fg">{c.artistName}</span>
                <StatusBadge status={c.status} label={t(`claims.status.${c.status}`)} />
                <span className="text-xs text-fg-subtle">{formatDate(c.createdAt, locale)}</span>
                {c.decisionNote && <p className="w-full text-xs text-fg-muted">{c.decisionNote}</p>}
              </li>
            ))}
          </ul>
        )}
        <Field label={t('claims.search')} hint={t('claims.searchHint')}>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" />
            <Input
              className="pl-9"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              maxLength={80}
              placeholder={t('claims.searchPlaceholder')}
            />
          </div>
        </Field>
        {term.length >= 2 &&
          search.data &&
          (search.data.length === 0 ? (
            <p className="text-sm text-fg-muted">{t('claims.noMatches')}</p>
          ) : (
            <ul
              className="grid gap-2 sm:grid-cols-2"
              role="listbox"
              aria-label={t('claims.search')}
            >
              {search.data.map((a) => (
                <li key={a.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={picked?.id === a.id}
                    onClick={() => setPicked(a)}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-lg border p-3 text-left transition-colors',
                      picked?.id === a.id
                        ? 'border-accent bg-accent/[0.08]'
                        : 'border-line-strong hover:border-white/25',
                    )}
                  >
                    {a.avatarUrl ? (
                      <img
                        src={a.avatarUrl}
                        alt=""
                        width={40}
                        height={40}
                        className="size-10 rounded-full object-cover"
                      />
                    ) : (
                      <Avatar name={a.name} size={40} />
                    )}
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-fg">{a.name}</span>
                      <span className="block text-xs text-fg-subtle">
                        {t('wizard.tracksCount', { count: a.trackCount })}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ))}
        {picked && (
          <div className="flex flex-col gap-4 rounded-xl border border-accent/30 p-4">
            <p className="text-sm text-fg">{t('claims.claiming', { name: picked.name })}</p>
            <Docs hook={docs} label={t('claims.docs')} hint={t('claims.docsHint')} error={docErr} />
            <Field label={t('claims.message')} optionalLabel={t('common.optional')}>
              <Textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                maxLength={2000}
                className="min-h-24"
              />
            </Field>
            <div className="flex gap-2">
              <Button onClick={send} loading={submit.isPending}>
                {t('claims.submit')}
              </Button>
              <Button variant="ghost" onClick={() => setPicked(null)}>
                {t('common.cancel')}
              </Button>
            </div>
          </div>
        )}
      </CardBody>
    </Card>
  );
}
