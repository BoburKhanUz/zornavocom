'use client';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Unlink } from 'lucide-react';
import { Button, Dialog, DialogContent, Field, Input, toast } from '@zornavo/panel-ui';
import type { AdminArtistDetail } from '@zornavo/shared';
import { useT } from '@/lib/i18n';
import { errorText } from '@/lib/api-ext/error-text';
import { releaseUploadApi } from '@/lib/api-ext/release-upload';

/** Sabab API talabiga mosmi (3–255 belgi). */
export const unlinkReasonOk = (reason: string) => {
  const n = reason.trim().length;
  return n >= 3 && n <= 255;
};

/** Sahifani hisobdan uzish: oqibatlari aytiladi, sabab yoziladi, keyin tasdiqlanadi. */
export function ArtistUnlinkDialog({
  artist,
  account,
  onClose,
}: {
  artist: Pick<AdminArtistDetail, 'id' | 'name'>;
  account: NonNullable<AdminArtistDetail['account']>;
  onClose: () => void;
}) {
  const { t } = useT();
  const qc = useQueryClient();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (busy || !unlinkReasonOk(reason)) return;
    setBusy(true);
    setError(null);
    try {
      await releaseUploadApi().unlinkArtistAccount(artist.id, {
        userId: account.userId,
        reason: reason.trim(),
      });
      toast.success(t('xArtist.unlinkDone', { name: artist.name }));
      await Promise.all(
        [
          ['res', 'catalogArtists'],
          ['admin-artist', artist.id],
        ].map((queryKey) => qc.invalidateQueries({ queryKey })),
      );
      onClose();
    } catch (e) {
      setError(errorText(e, t));
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        title={t('xArtist.unlinkTitle', { name: artist.name })}
        description={t('xArtist.unlinkOwner', { name: account.name, phone: account.phone })}
        closeLabel={t('common.close')}
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button
              type="submit"
              form="artist-unlink"
              variant="danger"
              loading={busy}
              disabled={!unlinkReasonOk(reason)}
            >
              <Unlink /> {t('xArtist.unlinkConfirm')}
            </Button>
          </>
        }
      >
        <form
          id="artist-unlink"
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm text-fg-muted">
            <li>{t('xArtist.unlinkAccess')}</li>
            <li>{t('xArtist.unlinkKeeps')}</li>
            <li>{t('xArtist.unlinkCard')}</li>
          </ul>
          <Field label={t('xArtist.unlinkReason')} hint={t('xArtist.unlinkReasonHint')}>
            <Input
              autoFocus
              value={reason}
              maxLength={255}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          {error && (
            <p role="alert" className="text-sm text-red-400">
              {error}
            </p>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}
