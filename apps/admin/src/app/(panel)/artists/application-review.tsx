'use client';
import { openSignedUrl } from '@/lib/open-signed-url';
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  Check,
  Eye,
  EyeOff,
  ExternalLink,
  FileImage,
  FileText,
  Lock,
  Mic2,
  PencilLine,
  X,
} from 'lucide-react';
import {
  Badge,
  Button,
  Callout,
  DefinitionList,
  Field,
  Segmented,
  Sheet,
  Textarea,
  cn,
  formatBytes,
  formatDateTime,
  toast,
  useStepUp,
} from '@zornavo/panel-ui';
import { useT, type AdminKey } from '@/lib/i18n';
import { flattenPayload } from '@/lib/application-payload';
import { gapsApi, type ApplicationDecision, type ApplicationDetails } from '@/lib/api-ext/gaps';
import { errorText } from '@/lib/api-ext/error-text';
import { useSession } from '@/components/session';

/** Ariza qatori (ro'yxat API'si yoki mock) — qo'shimcha maydonlar ixtiyoriy. */
export interface ReviewApplication {
  id: string;
  kind: 'artist' | 'label';
  name: string;
  applicant: string;
  phone: string;
  documents: number;
  submittedAt: string;
  status: string;
  genres?: string[];
  links?: string[];
  city?: string | null;
  decisionNote?: string | null;
}

/** Shifrlangan maydon kaliti → tarjima kaliti. Noma'lum kalitlar o'z nomi bilan ko'rsatiladi. */
const FIELD_LABELS: Record<string, AdminKey> = {
  fullName: 'xGaps.review.fields.fullName',
  birthDate: 'xGaps.review.fields.birthDate',
  phone: 'xGaps.review.fields.phone',
  email: 'xGaps.review.fields.email',
  pinfl: 'xGaps.review.fields.pinfl',
  passportSeries: 'xGaps.review.fields.passportSeries',
  address: 'xGaps.review.fields.address',
  legalName: 'xGaps.review.fields.legalName',
  stir: 'xGaps.review.fields.stir',
  directorFullName: 'xGaps.review.fields.directorFullName',
  legalAddress: 'xGaps.review.fields.legalAddress',
  bankAccount: 'xGaps.review.fields.bankAccount',
  bankMfo: 'xGaps.review.fields.bankMfo',
  'bank.holderName': 'xGaps.review.fields.bankHolder',
  'bank.bankName': 'xGaps.review.fields.bankName',
  'bank.account': 'xGaps.review.fields.bankAccount',
  'bank.mfo': 'xGaps.review.fields.bankMfo',
  'bank.inn': 'xGaps.review.fields.bankInn',
};

const NOTE_REQUIRED: ApplicationDecision[] = ['reject', 'needs_changes'];

/**
 * Hamkorlik arizasini ko'rib chiqish: ochiq ma'lumot, shifrlangan shaxsiy ma'lumotlar (step-up + har ochilish auditda),
 * hujjatlar (har bosishda yangi 60 soniyalik imzolangan havola — keshlanmaydi) va sabab bilan qaror.
 * Ochilgan ma'lumot faqat shu komponent holatida; panel yopilganda o'chiriladi.
 */
export function ApplicationReviewSheet({
  app,
  onClose,
}: {
  app: ReviewApplication | null;
  onClose: () => void;
}) {
  const { t, locale } = useT();
  const { can } = useSession();
  const qc = useQueryClient();
  const stepUp = useStepUp();
  const [details, setDetails] = useState<ApplicationDetails | null>(null);
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [decision, setDecision] = useState<ApplicationDecision>('approve');
  const [note, setNote] = useState('');
  useEffect(() => {
    // Boshqa ariza ochilsa yoki panel yopilsa — ochilgan shaxsiy ma'lumot xotiradan tozalanadi.
    setDetails(null);
    setHidden(false);
    setDecision('approve');
    setNote('');
  }, [app?.id]);
  if (!app) return null;
  const open = app.status === 'pending';
  const reveal = async () => {
    if (!(await stepUp('partners.decrypt'))) return;
    setBusy('decrypt');
    try {
      setDetails(await gapsApi().decryptApplication(app.id));
      setHidden(false);
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setBusy(null);
    }
  };
  const openDoc = async (assetId: string) => {
    if (!(await stepUp('partners.decrypt'))) return;
    setBusy(`doc:${assetId}`);
    try {
      await openSignedUrl(() => gapsApi().applicationDocumentUrl(app.id, assetId));
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setBusy(null);
    }
  };
  const decide = async () => {
    const n = note.trim();
    if (NOTE_REQUIRED.includes(decision) && n.length < 3) return;
    if (!(await stepUp('partners.decide'))) return;
    setBusy('decide');
    try {
      await gapsApi().decideApplication(app.id, decision, n || undefined);
      toast.success(
        decision === 'approve'
          ? t('artists.approved')
          : decision === 'reject'
            ? t('artists.rejectedMsg')
            : t('xGaps.review.changesRequested'),
      );
      await qc.invalidateQueries({ queryKey: ['res', 'applications'] });
      onClose();
    } catch (e) {
      toast.error(errorText(e, t));
    } finally {
      setBusy(null);
    }
  };
  const fields = details
    ? flattenPayload(details.payload as unknown as Record<string, unknown>)
    : [];
  const files =
    details?.files ??
    details?.documents.map((id) => ({ id, filename: null, mimeType: null, sizeBytes: null })) ??
    [];
  const noteMissing = NOTE_REQUIRED.includes(decision) && note.trim().length < 3;
  return (
    <Sheet
      open
      onOpenChange={(o) => !o && onClose()}
      width="max-w-2xl"
      closeLabel={t('common.close')}
      title={
        <span className="flex items-center gap-2">
          {app.kind === 'label' ? (
            <Building2 className="size-5 text-fg-subtle" />
          ) : (
            <Mic2 className="size-5 text-fg-subtle" />
          )}
          {app.name}
        </span>
      }
      description={`${app.kind === 'label' ? t('artists.label') : t('artists.artist')} · ${formatDateTime(app.submittedAt, locale)}`}
      footer={
        open && can('partners.manage') ? (
          <div className="flex w-full flex-col gap-3">
            <Segmented
              label={t('xGaps.review.decision')}
              value={decision}
              onChange={(v) => setDecision(v as ApplicationDecision)}
              options={[
                { value: 'approve', label: t('artists.approve') },
                { value: 'needs_changes', label: t('xGaps.review.needsChanges') },
                { value: 'reject', label: t('artists.reject') },
              ]}
            />
            <Field
              label={t('xGaps.common.reason')}
              optionalLabel={NOTE_REQUIRED.includes(decision) ? undefined : t('common.optional')}
              hint={t('xGaps.review.reasonHint')}
              error={note && noteMissing ? t('xGaps.common.reasonMin', { n: 3 }) : undefined}
            >
              <Textarea
                rows={2}
                maxLength={2000}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={onClose}>
                {t('common.cancel')}
              </Button>
              <Button
                variant={decision === 'reject' ? 'danger' : 'primary'}
                disabled={noteMissing}
                loading={busy === 'decide'}
                onClick={() => void decide()}
              >
                {decision === 'approve' ? (
                  <Check />
                ) : decision === 'reject' ? (
                  <X />
                ) : (
                  <PencilLine />
                )}{' '}
                {t('xGaps.review.submit')}
              </Button>
            </div>
          </div>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-6">
        <section>
          <h3 className="mb-2 text-sm font-semibold text-fg">{t('xGaps.review.public')}</h3>
          <DefinitionList
            items={[
              { label: t('artists.applicant'), value: app.applicant },
              {
                label: t('cols.phone'),
                value: <span className="font-mono text-xs">{app.phone}</span>,
              },
              ...(app.city ? [{ label: t('xGaps.review.city'), value: app.city }] : []),
              ...(app.genres?.length
                ? [
                    {
                      label: t('xGaps.review.genres'),
                      value: (
                        <span className="flex flex-wrap gap-1">
                          {app.genres.map((g) => (
                            <Badge key={g}>{g}</Badge>
                          ))}
                        </span>
                      ),
                    },
                  ]
                : []),
              ...(app.links?.length
                ? [
                    {
                      label: t('xGaps.review.links'),
                      value: (
                        <span className="flex flex-col gap-0.5">
                          {app.links.map((l) => (
                            <a
                              key={l}
                              href={/^https?:\/\//i.test(l) ? l : undefined}
                              target="_blank"
                              rel="noopener noreferrer nofollow"
                              className="truncate text-accent hover:underline"
                            >
                              {l}
                            </a>
                          ))}
                        </span>
                      ),
                    },
                  ]
                : []),
              ...(app.decisionNote
                ? [{ label: t('xGaps.review.previousNote'), value: app.decisionNote }]
                : []),
            ]}
          />
        </section>
        <section>
          <div className="mb-2 flex items-center justify-between gap-3">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-fg">
              <Lock className="size-3.5 text-fg-subtle" /> {t('xGaps.review.private')}
            </h3>
            {details ? (
              <Button size="sm" variant="ghost" onClick={() => setHidden((h) => !h)}>
                {hidden ? <Eye /> : <EyeOff />}{' '}
                {hidden ? t('xGaps.review.show') : t('xGaps.review.hide')}
              </Button>
            ) : (
              <Button
                size="sm"
                variant="secondary"
                loading={busy === 'decrypt'}
                disabled={!can('partners.manage')}
                onClick={() => void reveal()}
              >
                <Eye /> {t('xGaps.review.reveal')}
              </Button>
            )}
          </div>
          <Callout tone="info" className="mb-3">
            {t('xGaps.review.auditNote')}
          </Callout>
          {details && !hidden && (
            <DefinitionList
              items={fields.map(([k, v]) => ({
                label: FIELD_LABELS[k] ? t(FIELD_LABELS[k]) : k,
                value: <span className="break-all font-mono text-xs">{v}</span>,
              }))}
            />
          )}
        </section>
        <section>
          <h3 className="mb-2 text-sm font-semibold text-fg">
            {t('artists.documents')} ({details ? files.length : app.documents})
          </h3>
          {!details ? (
            <p className="text-sm text-fg-subtle">{t('xGaps.review.docsHint')}</p>
          ) : !files.length ? (
            <p className="text-sm text-fg-subtle">{t('xGaps.review.noDocs')}</p>
          ) : (
            <ul className="divide-y divide-line rounded-xl border border-line">
              {files.map((f, i) => (
                <li key={f.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  {f.mimeType?.startsWith('image/') ? (
                    <FileImage className="size-4 shrink-0 text-fg-subtle" />
                  ) : (
                    <FileText className="size-4 shrink-0 text-fg-subtle" />
                  )}
                  <span
                    className={cn(
                      'min-w-0 flex-1 truncate',
                      f.filename ? 'text-fg' : 'text-fg-muted',
                    )}
                  >
                    {f.filename ?? t('xGaps.review.docN', { n: i + 1 })}
                  </span>
                  {f.sizeBytes ? (
                    <span className="hidden text-xs text-fg-subtle sm:inline">
                      {formatBytes(f.sizeBytes)}
                    </span>
                  ) : null}
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={busy === `doc:${f.id}`}
                    onClick={() => void openDoc(f.id)}
                  >
                    <ExternalLink /> {t('xGaps.review.openDoc')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {details && (
            <p className="mt-2 text-xs text-fg-subtle">{t('xGaps.review.docLinkNote')}</p>
          )}
        </section>
      </div>
    </Sheet>
  );
}
