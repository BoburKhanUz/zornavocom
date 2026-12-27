'use client';
import { Badge } from '@zornavo/panel-ui';
import { isKnownApiErrorCode, type IntegrationStatus } from '@zornavo/shared';
import { useT } from '@/lib/i18n';

/** `sms.eskiz` → `sms_eskiz` (i18n kalitlari nuqtasiz). */
export const integrationKey = (id: string) => id.replace('.', '_');

const KNOWN_ERRORS = [
  'INTEGRATION_APPROVAL_PENDING',
  'IP_NOT_ALLOWED',
  'INTEGRATION_READ_ONLY',
  'INVALID_INTEGRATION_VALUE',
] as const;

export function errorMessage(t: ReturnType<typeof useT>['t'], code: string | null): string {
  if ((KNOWN_ERRORS as readonly string[]).includes(code ?? ''))
    return t(`integrations.errors.${code as (typeof KNOWN_ERRORS)[number]}`);
  // Boshqa ma'lum API kodlari — umumiy matnlar (@zornavo/shared, `apiErrors.*`)
  return code && isKnownApiErrorCode(code)
    ? (t as unknown as (k: string) => string)(`apiErrors.${code}`)
    : t('integrations.errors.generic');
}

/** Holat belgilari: Sozlangan / Sozlanmagan, manba (Seyf / Env), oxirgi test, to'rt ko'z, kutilayotgan tasdiq. */
export function StatusChips({
  integration: i,
  className,
}: {
  integration: IntegrationStatus;
  className?: string;
}) {
  const { t } = useT();
  return (
    <span className={`flex flex-wrap items-center gap-1.5 ${className ?? ''}`}>
      {i.configured ? (
        <Badge tone="success" dot>
          {t('integrations.chips.configured')}
        </Badge>
      ) : (
        <Badge tone="neutral" dot>
          {t('integrations.chips.notConfigured')}
        </Badge>
      )}
      {i.readOnly && <Badge tone="info">{t('integrations.chips.readOnly')}</Badge>}
      {!i.readOnly && i.source !== 'none' && (
        <Badge tone={i.source === 'db' ? 'accent' : 'info'}>
          {t(
            `integrations.chips.${i.source === 'db' ? 'db' : i.source === 'mixed' ? 'mixed' : 'env'}`,
          )}
        </Badge>
      )}
      {i.lastTest &&
        (i.lastTest.ok ? (
          <Badge tone="success">{t('integrations.chips.testOk')}</Badge>
        ) : (
          <Badge tone="danger">{t('integrations.chips.testFailed')}</Badge>
        ))}
      {i.fourEyes && <Badge tone="purple">{t('integrations.chips.fourEyes')}</Badge>}
      {i.pendingApproval && (
        <Badge tone="warning" dot>
          {t('integrations.chips.pending')}
        </Badge>
      )}
    </span>
  );
}
