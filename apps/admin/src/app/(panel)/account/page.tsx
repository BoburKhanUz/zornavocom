'use client';
import { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { useQueryClient } from '@tanstack/react-query';
import { ShieldCheck, ShieldOff } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  OtpInput,
  PageHeader,
  RecoveryCodesCard,
  RecoveryCodesList,
  Skeleton,
  toast,
  useStepUp,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi, type TotpSetup } from '@/lib/api';
import { errorText } from '@/lib/api-ext/error-text';
import { useSession } from '@/components/session';

/**
 * O'z hisobim xavfsizligi: 2FA ixtiyoriy — har bir xodim o'zi yoqadi va o'chiradi (qayta tasdiqlash bilan; API audit
 * va email xabar yuboradi). Yoqilgan bo'lsa zaxira kodlar: qolgan soni, qayta yaratish (bir marta ko'rsatiladi).
 */
export default function AccountSecurityPage() {
  const { t, locale } = useT();
  const { me } = useSession();
  const api = getApi();
  const qc = useQueryClient();
  const stepUp = useStepUp();
  const [setup, setSetup] = useState<TotpSetup | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.recoveryStatus(), [api]);
  const regenerate = useCallback(
    async () => ((await stepUp('mfa.recovery_codes')) ? api.regenerateRecoveryCodes() : null),
    [api, stepUp],
  );
  useEffect(() => {
    if (setup)
      void QRCode.toDataURL(setup.otpauthUrl, {
        margin: 1,
        width: 200,
        color: { dark: '#09090b', light: '#ffffff' },
      }).then(setQr);
  }, [setup]);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (e) {
      toast.error(errorText(e, t));
      setCode('');
    } finally {
      setBusy(false);
    }
  };
  const close = () => {
    setSetup(null);
    setQr(null);
    setCode('');
  };
  const refreshMe = () => qc.invalidateQueries({ queryKey: ['admin-me'] });
  // API yoqishda ham qayta tasdiqlash (parol) talab qiladi — ochiq qolgan sessiyada begona telefon ulanmasin.
  const enable = async () => {
    if (!(await stepUp('2fa.enable'))) return;
    await run(async () => setSetup(await api.totpSetup()));
  };
  const confirm = (value: string) =>
    run(async () => {
      const r = await api.totpConfirm(value);
      close();
      setCodes(r.recoveryCodes);
      toast.success(t('accountSecurity.enabledMsg'));
      await refreshMe();
    });
  const disable = async () => {
    if (!(await stepUp('2fa.disable'))) return;
    await run(async () => {
      await api.totpDisable();
      toast.success(t('accountSecurity.disabledMsg'));
      await refreshMe();
    });
  };
  const on = me.totpEnabled;
  return (
    <>
      <PageHeader title={t('accountSecurity.title')} description={t('accountSecurity.subtitle')} />
      <Card className="max-w-3xl">
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <ShieldCheck className="size-5 text-accent" /> {t('accountSecurity.twofa')}
            </span>
          }
          description={me.email}
          action={
            <Badge tone={on ? 'success' : 'neutral'} dot>
              {on ? t('accountSecurity.twofaOn') : t('accountSecurity.twofaOff')}
            </Badge>
          }
        />
        <CardBody className="flex flex-col gap-5">
          <p className="text-sm text-fg-muted">
            {on ? t('accountSecurity.selfOn') : t('accountSecurity.selfOff')}
          </p>
          {codes ? (
            <RecoveryCodesList codes={codes} product="Admin" onDone={() => setCodes(null)} />
          ) : setup ? (
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-[auto_minmax(0,1fr)]">
              {qr ? (
                <img
                  src={qr}
                  alt="QR"
                  width={200}
                  height={200}
                  className="self-start rounded-lg max-sm:justify-self-center"
                />
              ) : (
                <Skeleton className="size-[200px]" />
              )}
              <div className="flex min-w-0 flex-col gap-4">
                <p className="text-sm font-medium text-fg">{t('accountSecurity.scanQr')}</p>
                <div>
                  <p className="text-xs text-fg-subtle">{t('accountSecurity.manualKey')}</p>
                  <code className="mt-1 block break-all rounded-md bg-white/5 px-3 py-2 font-mono text-sm text-fg">
                    {setup.secret}
                  </code>
                </div>
                <p className="text-sm font-medium text-fg">{t('accountSecurity.enterCode')}</p>
                <OtpInput
                  value={code}
                  onChange={setCode}
                  label={t('auth.code')}
                  disabled={busy}
                  onComplete={(v) => void confirm(v)}
                />
                <div className="flex flex-wrap gap-2">
                  <Button
                    loading={busy}
                    disabled={code.length !== 6}
                    onClick={() => void confirm(code)}
                  >
                    {t('accountSecurity.enable')}
                  </Button>
                  <Button variant="ghost" disabled={busy} onClick={close}>
                    {t('common.cancel')}
                  </Button>
                </div>
              </div>
            </div>
          ) : on ? (
            <>
              <Button
                variant="secondary"
                className="self-start"
                loading={busy}
                onClick={() => void disable()}
              >
                <ShieldOff /> {t('accountSecurity.disable')}
              </Button>
              <RecoveryCodesCard
                load={load}
                regenerate={regenerate}
                product="Admin"
                locale={locale}
              />
            </>
          ) : (
            <Button className="self-start" loading={busy} onClick={() => void enable()}>
              <ShieldCheck /> {t('accountSecurity.enable')}
            </Button>
          )}
        </CardBody>
      </Card>
    </>
  );
}
