'use client';
import { useEffect, useRef, useState } from 'react';
import { uzPhoneField } from '@/lib/phone';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, Building2, ImagePlus, Save } from 'lucide-react';
import { socialLinksSchema, type LabelProfile } from '@zornavo/shared';
import {
  Avatar,
  Badge,
  Button,
  Callout,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  Skeleton,
  Textarea,
  toast,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { errorMessage, getApi } from '@/lib/api';
import { studioUpload } from '@/lib/upload';
import { useSession } from './session';
import type { LabelProfileUpdate } from '@/lib/api-gaps';

const SOCIALS = ['instagram', 'telegram', 'youtube', 'tiktok'] as const;

/** Formadagi qiymatlar → PATCH /studio/label tanasi (faqat o'zgargan maydonlar; bo'sh — null). */
export function labelProfilePatch(
  before: LabelProfile,
  v: {
    description: string;
    website: string;
    contactEmail: string;
    contactPhone: string;
    socials: Record<string, string>;
  },
): LabelProfileUpdate {
  const out: Record<string, unknown> = {};
  const norm = (x: string) => x.trim();
  if (norm(v.description) !== (before.description ?? ''))
    out.description = norm(v.description) || null;
  if (norm(v.website) !== (before.website ?? '')) out.website = norm(v.website);
  if (norm(v.contactEmail) !== (before.contactEmail ?? ''))
    out.contactEmail = norm(v.contactEmail) || null;
  if (norm(v.contactPhone) !== (before.contactPhone ?? ''))
    out.contactPhone = norm(v.contactPhone) || null;
  const socials = Object.fromEntries(SOCIALS.map((k) => [k, norm(v.socials[k] ?? '')]));
  if (SOCIALS.some((k) => socials[k] !== (before.socials[k] ?? ''))) out.socials = socials;
  return out as LabelProfileUpdate;
}

export function LabelProfileCard() {
  const { t } = useT();
  const { can } = useSession();
  const api = getApi();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['label-profile'], queryFn: () => api.labelProfile() });
  const editable = can('profile.edit');
  const url = z.string().trim().url(t('validation.url')).or(z.literal(''));
  const schema = z.object({
    description: z.string().max(5000),
    website: url,
    contactEmail: z.string().trim().email(t('validation.email')).or(z.literal('')),
    contactPhone: uzPhoneField(t('validation.phone')).or(z.literal('')),
    socials: z.object({ instagram: url, telegram: url, youtube: url, tiktok: url }),
  });
  type F = z.infer<typeof schema>;
  const form = useForm<F>({ resolver: zodResolver(schema), mode: 'onBlur' });
  useEffect(() => {
    if (q.data)
      form.reset({
        description: q.data.description ?? '',
        website: q.data.website ?? '',
        contactEmail: q.data.contactEmail ?? '',
        contactPhone: q.data.contactPhone ?? '',
        socials: {
          instagram: q.data.socials.instagram ?? '',
          telegram: q.data.socials.telegram ?? '',
          youtube: q.data.socials.youtube ?? '',
          tiktok: q.data.socials.tiktok ?? '',
        },
      });
  }, [q.data, form]);
  const done = (p: LabelProfile) => {
    qc.setQueryData(['label-profile'], p);
    void qc.invalidateQueries({ queryKey: ['studio-context'] });
    toast.success(t('labelsX.profileSaved'));
  };
  const save = useMutation({
    mutationFn: (body: LabelProfileUpdate) => api.updateLabelProfile(body),
    onSuccess: done,
    onError: (e) => toast.error(errorMessage(t, e)),
  });
  const logoInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const uploadLogo = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const { uploadId } = await studioUpload({ file, kind: 'avatar' });
      done(await api.updateLabelProfile({ logoUploadId: uploadId }));
    } catch (e) {
      toast.error(errorMessage(t, e));
    } finally {
      setUploading(false);
    }
  };

  if (q.isLoading) return <Skeleton className="h-96 rounded-xl" />;
  if (!q.data) return <Callout tone="danger">{errorMessage(t, q.error)}</Callout>;
  const p = q.data;
  const e = form.formState.errors;
  return (
    <Card>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <Building2 className="size-5 text-accent" /> {t('labelsX.profileTitle')}
          </span>
        }
        description={t('labelsX.profileHint')}
        action={
          p.verified ? (
            <Badge tone="success">
              <BadgeCheck className="size-3" /> {t('publisher.verified')}
            </Badge>
          ) : (
            <Badge tone="warning">{t(`labelsX.status.${p.status}`)}</Badge>
          )
        }
      />
      <CardBody className="flex flex-col gap-5">
        <div className="flex items-center gap-4">
          {p.logoUrl ? (
            <img
              src={p.logoUrl}
              alt={p.name}
              width={64}
              height={64}
              className="size-16 rounded-xl object-cover ring-1 ring-line"
            />
          ) : (
            <Avatar name={p.name} size={64} square />
          )}
          <div className="min-w-0">
            <p className="truncate text-lg font-semibold text-fg">{p.name}</p>
            {p.legalName && <p className="truncate text-sm text-fg-subtle">{p.legalName}</p>}
          </div>
          {editable && (
            <>
              <input
                ref={logoInput}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                tabIndex={-1}
                aria-hidden
                onChange={(ev) => {
                  void uploadLogo(ev.target.files?.[0]);
                  ev.target.value = '';
                }}
              />
              <Button
                variant="secondary"
                size="sm"
                className="ml-auto"
                loading={uploading}
                onClick={() => logoInput.current?.click()}
              >
                <ImagePlus /> {t('labelsX.changeLogo')}
              </Button>
            </>
          )}
        </div>
        {!editable && <Callout tone="info">{t('labelsX.profileReadOnly')}</Callout>}
        <form
          className="grid gap-4 sm:grid-cols-2"
          noValidate
          onSubmit={form.handleSubmit((v) => {
            const body = labelProfilePatch(p, v);
            if (Object.keys(body).length) save.mutate(body);
          })}
        >
          <fieldset disabled={!editable} className="contents">
            <Field
              className="sm:col-span-2"
              label={t('labelsX.description')}
              error={e.description?.message}
            >
              <Textarea {...form.register('description')} maxLength={5000} className="min-h-28" />
            </Field>
            <Field label={t('onboarding.website')} error={e.website?.message}>
              <Input {...form.register('website')} placeholder="https://" />
            </Field>
            <Field label={t('onboarding.contactEmail')} error={e.contactEmail?.message}>
              <Input type="email" {...form.register('contactEmail')} />
            </Field>
            <Field label={t('onboarding.contactPhone')} error={e.contactPhone?.message}>
              <Input type="tel" {...form.register('contactPhone')} placeholder="+998" />
            </Field>
            {SOCIALS.map((k) => (
              <Field key={k} label={t(`onboarding.${k}`)} error={e.socials?.[k]?.message}>
                <Input {...form.register(`socials.${k}`)} placeholder="https://" />
              </Field>
            ))}
            {editable && (
              <div className="sm:col-span-2">
                <Button type="submit" loading={save.isPending} disabled={!form.formState.isDirty}>
                  <Save /> {t('common.save')}
                </Button>
              </div>
            )}
          </fieldset>
        </form>
      </CardBody>
    </Card>
  );
}

// socialLinksSchema bilan mosligi (kalitlar to'plami bir xil bo'lishi uchun) — kompilyatsiya vaqtidagi tekshiruv.
const _socialKeys: readonly (keyof z.infer<typeof socialLinksSchema>)[] = SOCIALS;
void _socialKeys;
