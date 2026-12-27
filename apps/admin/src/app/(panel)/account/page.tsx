'use client';
import { useCallback } from 'react';
import { ShieldCheck } from 'lucide-react';
import {
  Badge,
  Card,
  CardBody,
  CardHeader,
  PageHeader,
  RecoveryCodesCard,
  useStepUp,
} from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import { getApi } from '@/lib/api';
import { useSession } from '@/components/session';

/**
 * O'z hisobim xavfsizligi (W35): xodim 2FA holati va zaxira kodlar — qolgan soni (kam qolsa ogohlantirish),
 * qayta yaratish (step-up; API `@StepUp`, audit, email xabar), yangi kodlar bir marta ko'rsatiladi.
 */
export default function AccountSecurityPage() {
  const { t, locale } = useT();
  const { me } = useSession();
  const api = getApi();
  const stepUp = useStepUp();
  const load = useCallback(() => api.recoveryStatus(), [api]);
  const regenerate = useCallback(
    async () => ((await stepUp('mfa.recovery_codes')) ? api.regenerateRecoveryCodes() : null),
    [api, stepUp],
  );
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
            <Badge tone="success" dot>
              {t('accountSecurity.twofaOn')}
            </Badge>
          }
        />
        <CardBody>
          <RecoveryCodesCard load={load} regenerate={regenerate} product="Admin" locale={locale} />
        </CardBody>
      </Card>
    </>
  );
}
