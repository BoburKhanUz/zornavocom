'use client';
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link2, Send } from 'lucide-react';
import { Button, Dialog, DialogContent, Field, Input, OtpInput, toast } from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { uzPhone } from '@/lib/api-ext/artist-edit';
import { errorText } from '@/lib/api-ext/error-text';
import { releaseUploadApi } from '@/lib/api-ext/release-upload';

export interface LinkTarget {
  id: string;
  name: string;
}

/** Sanʼatkor sahifasini hisobga biriktirish: telefon → kod (Telegram yoki SMS) → biriktirildi. */
export function ArtistAccountDialog({
  artist,
  onClose,
}: {
  artist: LinkTarget | null;
  onClose: () => void;
}) {
  const { t } = useT();
  const qc = useQueryClient();
  const [phone, setPhone] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [wait, setWait] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!artist) return;
    setPhone('');
    setSentTo(null);
    setCode('');
    setWait(0);
    setError(null);
  }, [artist]);
  useEffect(() => {
    if (wait <= 0) return;
    const h = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(h);
  }, [wait]);

  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorText(e, t));
      setCode('');
    } finally {
      setBusy(false);
    }
  };
  const send = () =>
    run(async () => {
      const to = uzPhone(phone);
      if (!artist) return;
      if (!to) {
        setError(t('xArtist.phoneError'));
        return;
      }
      const r = await releaseUploadApi().artistAccountCode(artist.id, to);
      setCode('');
      setSentTo(to);
      setWait(r.retryAfterSec);
    });
  const link = (value: string) =>
    run(async () => {
      if (!artist || !sentTo) return;
      const r = await releaseUploadApi().linkArtistAccount(artist.id, sentTo, value);
      toast.success(t(r.created ? 'xArtist.doneNew' : 'xArtist.done', { name: artist.name }));
      await Promise.all(
        [
          ['res', 'catalogArtists'],
          ['res', 'claims'],
          ['admin-artist', artist.id],
        ].map((queryKey) => qc.invalidateQueries({ queryKey })),
      );
      onClose();
    });

  return (
    <Dialog open={!!artist} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        title={t('xArtist.linkFor', { name: artist?.name ?? '' })}
        description={sentTo ? t('xArtist.codeStep', { phone: sentTo }) : t('xArtist.phoneStep')}
        closeLabel={t('common.close')}
        footer={
          sentTo ? (
            <Button
              loading={busy}
              disabled={code.length !== 6}
              onClick={() => void link(code)}
              className="max-sm:w-full"
            >
              <Link2 /> {t('xArtist.link')}
            </Button>
          ) : (
            <Button
              type="submit"
              form="artist-account-phone"
              loading={busy}
              disabled={!phone.trim()}
              className="max-sm:w-full"
            >
              <Send /> {t('auth.getCode')}
            </Button>
          )
        }
      >
        {sentTo ? (
          <div className="flex flex-col gap-4">
            <OtpInput
              value={code}
              onChange={setCode}
              label={t('auth.code')}
              autoFocus
              invalid={!!error}
              disabled={busy}
              onComplete={(v) => void link(v)}
            />
            {error && (
              <p role="alert" className="text-sm text-red-400">
                {error}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="ghost"
                disabled={wait > 0 || busy}
                onClick={() => void send()}
              >
                {wait > 0 ? t('auth.resendIn', { sec: wait }) : t('auth.resend')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  setSentTo(null);
                  setError(null);
                }}
              >
                {t('xArtist.otherPhone')}
              </Button>
            </div>
          </div>
        ) : (
          <form
            id="artist-account-phone"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <Field label={t('auth.phone')} error={error ?? undefined}>
              <Input
                autoFocus
                type="tel"
                inputMode="tel"
                autoComplete="off"
                placeholder="+998 90 123 45 67"
                maxLength={20}
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  setError(null);
                }}
              />
            </Field>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
