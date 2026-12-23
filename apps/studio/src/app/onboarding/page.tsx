'use client';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQueryClient } from '@tanstack/react-query';
import { Building2, Check, Clock, FileText, Mic2, Send } from 'lucide-react';
import { bankDetailsSchema, isApplicationPending } from '@zornavo/shared';
import { BrandLockup, Button, Callout, Card, CardBody, CardHeader, Field, FileDrop, Input, LocaleSwitcher, Skeleton, UploadRow, cn, formatDateTime, toast, validationText } from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { errorMessage, getApi } from '@/lib/api';
import { studioUpload } from '@/lib/upload';
import { useSessionQueries } from '@/components/session';
import { useMode } from '@/components/root-providers';

interface Doc {
  id: string;
  file: File;
  status: 'uploading' | 'done' | 'error';
  progress: number;
  uploadId?: string;
}

function useDocs() {
  const [docs, setDocs] = useState<Doc[]>([]);
  const start = async (d: Doc) => {
    setDocs((l) => l.map((x) => (x.id === d.id ? { ...x, status: 'uploading', progress: 0 } : x)));
    try {
      const { uploadId } = await studioUpload({ file: d.file, kind: 'document', onProgress: (p) => setDocs((l) => l.map((x) => (x.id === d.id ? { ...x, progress: p } : x))) });
      setDocs((l) => l.map((x) => (x.id === d.id ? { ...x, status: 'done', progress: 1, uploadId } : x)));
    } catch {
      setDocs((l) => l.map((x) => (x.id === d.id ? { ...x, status: 'error' } : x)));
    }
  };
  const add = (files: File[]) => {
    const created = files.map((file) => ({ id: Math.random().toString(36).slice(2), file, status: 'uploading' as const, progress: 0 }));
    setDocs((l) => [...l, ...created]);
    created.forEach((d) => void start(d));
  };
  return { docs, add, retry: start, remove: (id: string) => setDocs((l) => l.filter((d) => d.id !== id)), ids: docs.filter((d) => d.uploadId).map((d) => d.uploadId!) };
}

function Docs({ hook, label, hint, error }: { hook: ReturnType<typeof useDocs>; label: string; hint: string; error?: string }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-medium text-fg">{label}</p>
      <p className="text-xs text-fg-subtle">{hint}</p>
      <FileDrop kind="document" multiple compact onFiles={hook.add} />
      {hook.docs.map((d) => (
        <UploadRow key={d.id} name={d.file.name} size={d.file.size} status={d.status} progress={d.progress} icon={<FileText className="size-4" />} onRetry={() => hook.retry(d)} onRemove={() => hook.remove(d.id)} />
      ))}
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
    </div>
  );
}

function Section({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader title={<span className="flex items-center gap-2.5"><span className="flex size-6 items-center justify-center rounded-full bg-accent text-xs font-bold text-accent-fg">{n}</span>{title}</span>} />
      <CardBody className="grid gap-4 sm:grid-cols-2">{children}</CardBody>
    </Card>
  );
}

function ArtistForm({ onDone }: { onDone: () => void }) {
  const { t } = useT();
  const api = getApi();
  const docs = useDocs();
  const [docErr, setDocErr] = useState<string | undefined>();
  const url = z.string().trim().url(t('validation.url')).or(z.literal(''));
  const schema = z.object({
    stageName: z.string().trim().min(1, t('validation.required')).max(80),
    realName: z.string().trim().min(3, t('validation.min', { min: 3 })).max(120),
    birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, t('validation.required')),
    city: z.string().max(80).optional(),
    instagram: url,
    telegram: url,
    youtube: url,
    bank: bankDetailsSchema,
  });
  type F = z.infer<typeof schema>;
  const f = useForm<F>({ resolver: zodResolver(schema), mode: 'onBlur', defaultValues: { stageName: '', realName: '', birthDate: '', city: '', instagram: '', telegram: '', youtube: '', bank: { holderName: '', bankName: '', account: '', mfo: '', inn: '' } } });
  const e = f.formState.errors;
  const submit = f.handleSubmit(async (v) => {
    if (!docs.ids.length) return setDocErr(t('validation.required'));
    try {
      await api.submitArtistApplication({ stageName: v.stageName, realName: v.realName, birthDate: v.birthDate, country: 'UZ', city: v.city, documentUploadIds: docs.ids, socials: { instagram: v.instagram, telegram: v.telegram, youtube: v.youtube }, bank: v.bank });
      onDone();
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
  });
  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <Section n={1} title={t('onboarding.stepIdentity')}>
        <Field label={t('onboarding.stageName')} hint={t('onboarding.stageNameHint')} error={e.stageName?.message}><Input {...f.register('stageName')} autoFocus /></Field>
        <Field label={t('onboarding.realName')} error={e.realName?.message}><Input {...f.register('realName')} autoComplete="name" /></Field>
        <Field label={t('onboarding.birthDate')} error={e.birthDate?.message}><Input type="date" {...f.register('birthDate')} autoComplete="bday" max={new Date().toISOString().slice(0, 10)} /></Field>
        <Field label={t('onboarding.city')} optionalLabel={t('common.optional')}><Input {...f.register('city')} /></Field>
      </Section>
      <Section n={2} title={t('onboarding.stepDocs')}>
        <div className="sm:col-span-2"><Docs hook={docs} label={t('onboarding.docs')} hint={t('onboarding.docsHint')} error={docErr} /></div>
      </Section>
      <Section n={3} title={t('onboarding.stepSocials')}>
        <Field label={t('onboarding.instagram')} optionalLabel={t('common.optional')} error={e.instagram?.message}><Input {...f.register('instagram')} placeholder="https://instagram.com/…" /></Field>
        <Field label={t('onboarding.telegram')} optionalLabel={t('common.optional')} error={e.telegram?.message}><Input {...f.register('telegram')} placeholder="https://t.me/…" /></Field>
        <Field label={t('onboarding.youtube')} optionalLabel={t('common.optional')} error={e.youtube?.message}><Input {...f.register('youtube')} placeholder="https://youtube.com/@…" /></Field>
      </Section>
      <Section n={4} title={t('onboarding.stepBank')}>
        <Field label={t('onboarding.holderName')} error={validationText(t, e.bank?.holderName?.message)}><Input {...f.register('bank.holderName')} /></Field>
        <Field label={t('onboarding.bankName')} error={validationText(t, e.bank?.bankName?.message)}><Input {...f.register('bank.bankName')} /></Field>
        <Field className="sm:col-span-2" label={t('onboarding.account')} hint={t('onboarding.accountHint')} error={validationText(t, e.bank?.account?.message)}><Input {...f.register('bank.account', { setValueAs: (v: string) => v.replace(/\s/g, '') })} inputMode="numeric" /></Field>
        <Field label={t('onboarding.mfo')} optionalLabel={t('common.optional')} error={validationText(t, e.bank?.mfo?.message)}><Input {...f.register('bank.mfo')} inputMode="numeric" /></Field>
        <Field label={t('onboarding.inn')} optionalLabel={t('common.optional')} error={validationText(t, e.bank?.inn?.message)}><Input {...f.register('bank.inn')} inputMode="numeric" /></Field>
        <p className="text-xs text-fg-subtle sm:col-span-2">{t('onboarding.bankSecure')}</p>
      </Section>
      <Callout tone="info">{t('onboarding.claimHint')}</Callout>
      <Button type="submit" size="lg" loading={f.formState.isSubmitting} className="self-end"><Send /> {t('onboarding.submit')}</Button>
    </form>
  );
}

function LabelForm({ onDone }: { onDone: () => void }) {
  const { t } = useT();
  const api = getApi();
  const docs = useDocs();
  const [docErr, setDocErr] = useState<string | undefined>();
  const schema = z.object({
    companyName: z.string().trim().min(2, t('validation.min', { min: 2 })).max(160),
    inn: z.string().regex(/^\d{9}$/, t('validation.invalid')),
    legalAddress: z.string().trim().min(5, t('validation.min', { min: 5 })),
    contactName: z.string().trim().min(3, t('validation.min', { min: 3 })),
    contactPhone: z.string().regex(/^\+998\d{9}$/, t('validation.phone')),
    contactEmail: z.string().email(t('validation.email')),
    website: z.string().url(t('validation.url')).or(z.literal('')),
  });
  type F = z.infer<typeof schema>;
  const f = useForm<F>({ resolver: zodResolver(schema), mode: 'onBlur', defaultValues: { companyName: '', inn: '', legalAddress: '', contactName: '', contactPhone: '+998', contactEmail: '', website: '' } });
  const e = f.formState.errors;
  const submit = f.handleSubmit(async (v) => {
    if (!docs.ids.length) return setDocErr(t('validation.required'));
    try {
      await api.submitLabelApplication({ ...v, documentUploadIds: docs.ids });
      onDone();
    } catch (err) {
      toast.error(errorMessage(t, err));
    }
  });
  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <Section n={1} title={t('onboarding.stepIdentity')}>
        <Field label={t('onboarding.companyName')} error={e.companyName?.message}><Input {...f.register('companyName')} autoFocus /></Field>
        <Field label={t('onboarding.inn')} error={e.inn?.message}><Input {...f.register('inn')} inputMode="numeric" maxLength={9} /></Field>
        <Field className="sm:col-span-2" label={t('onboarding.legalAddress')} error={e.legalAddress?.message}><Input {...f.register('legalAddress')} /></Field>
        <Field label={t('onboarding.website')} optionalLabel={t('common.optional')} error={e.website?.message}><Input {...f.register('website')} placeholder="https://" /></Field>
      </Section>
      <Section n={2} title={t('onboarding.stepDocs')}>
        <div className="sm:col-span-2"><Docs hook={docs} label={t('onboarding.docsLabel')} hint={t('onboarding.docsLabelHint')} error={docErr} /></div>
      </Section>
      <Section n={3} title={t('onboarding.stepContacts')}>
        <Field label={t('onboarding.contactName')} error={e.contactName?.message}><Input {...f.register('contactName')} /></Field>
        <Field label={t('onboarding.contactPhone')} error={e.contactPhone?.message}><Input {...f.register('contactPhone')} type="tel" /></Field>
        <Field label={t('onboarding.contactEmail')} error={e.contactEmail?.message}><Input {...f.register('contactEmail')} type="email" /></Field>
      </Section>
      <Button type="submit" size="lg" loading={f.formState.isSubmitting} className="self-end"><Send /> {t('onboarding.submit')}</Button>
    </form>
  );
}

function Pending({ date }: { date: string | null }) {
  const { t, locale } = useT();
  const steps = [
    { label: t('onboarding.pendingSteps.sent'), state: 'done' },
    { label: t('onboarding.pendingSteps.review'), state: 'current' },
    { label: t('onboarding.pendingSteps.done'), state: 'todo' },
  ];
  return (
    <Card className="mx-auto max-w-xl">
      <CardBody className="flex flex-col items-center py-10 text-center">
        <div className="mb-5 flex size-16 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-300"><Clock className="size-8" /></div>
        <h1 className="text-2xl font-bold text-fg">{t('onboarding.pendingTitle')}</h1>
        <p className="mt-2 max-w-md text-fg-muted">{t('onboarding.pendingBody', { date: formatDateTime(date ?? new Date().toISOString(), locale) })}</p>
        <ol className="mt-8 flex w-full flex-col gap-3 text-left">
          {steps.map((s, i) => (
            <li key={i} className="flex items-center gap-3">
              <span className={cn('flex size-8 items-center justify-center rounded-full text-sm font-bold', s.state === 'done' ? 'bg-emerald-500/20 text-emerald-300' : s.state === 'current' ? 'bg-accent text-accent-fg' : 'bg-white/10 text-fg-subtle')}>
                {s.state === 'done' ? <Check className="size-4" /> : i + 1}
              </span>
              <span className={s.state === 'todo' ? 'text-fg-subtle' : 'text-fg'}>{s.label}</span>
            </li>
          ))}
        </ol>
      </CardBody>
    </Card>
  );
}

export default function OnboardingPage() {
  const { t } = useT();
  const mode = useMode();
  const qc = useQueryClient();
  const { ctx } = useSessionQueries();
  const [kind, setKind] = useState<'artist' | 'label'>(mode);
  const [submittedAt, setSubmittedAt] = useState<string | null>(null);
  const pending = isApplicationPending(ctx.data?.application?.status) || submittedAt;
  return (
    <div className="min-h-dvh">
      <header className="flex h-16 items-center justify-between border-b border-line px-4 sm:px-8">
        <BrandLockup product="Studio" />
        <LocaleSwitcher />
      </header>
      <main className="mx-auto max-w-3xl px-4 py-8 sm:py-12">
        {!ctx.data ? (
          <Skeleton className="h-96 rounded-xl" />
        ) : pending ? (
          <Pending date={submittedAt ?? ctx.data.application?.submittedAt ?? null} />
        ) : (
          <>
            <h1 className="text-2xl font-bold tracking-tight text-fg sm:text-3xl">{t('onboarding.title')}</h1>
            <p className="mt-2 text-fg-muted">{t('onboarding.subtitle')}</p>
            <div className="my-6 grid gap-3 sm:grid-cols-2" role="radiogroup">
              {([['artist', Mic2, t('onboarding.chooseArtist'), t('onboarding.chooseArtistHint')], ['label', Building2, t('onboarding.chooseLabel'), t('onboarding.chooseLabelHint')]] as const).map(([k, Icon, title, hint]) => (
                <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)} className={cn('flex items-center gap-4 rounded-xl border p-4 text-left transition-colors', kind === k ? 'border-accent bg-accent/[0.08]' : 'border-line-strong hover:border-white/25')}>
                  <span className={cn('flex size-11 shrink-0 items-center justify-center rounded-lg', kind === k ? 'bg-accent text-accent-fg' : 'bg-white/5 text-fg-muted')}><Icon className="size-5" /></span>
                  <span><span className="block font-semibold text-fg">{title}</span><span className="block text-sm text-fg-subtle">{hint}</span></span>
                </button>
              ))}
            </div>
            {kind === 'artist' ? (
              <ArtistForm onDone={() => { setSubmittedAt(new Date().toISOString()); void qc.invalidateQueries({ queryKey: ['studio-context'] }); }} />
            ) : (
              <LabelForm onDone={() => setSubmittedAt(new Date().toISOString())} />
            )}
          </>
        )}
      </main>
    </div>
  );
}
