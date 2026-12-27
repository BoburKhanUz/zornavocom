'use client';
import Link from 'next/link';
import { Button, Callout } from '@zornavo/panel-ui';
import { useT } from '@/lib/i18n';
import type { PayoutBlock } from '@/lib/api-gaps';

/** To'lov so'rovi bloklangan bo'lsa — rekvizitlar sahifasiga olib boruvchi tugma matni (minimal summa/ruxsat uchun — yo'q). */
const BLOCK_CTA: Partial<
  Record<Exclude<PayoutBlock, null>, 'noAccount' | 'accountPending' | 'accountRejected'>
> = {
  noAccount: 'noAccount',
  accountPending: 'accountPending',
  accountRejected: 'accountRejected',
};

/** Nega so'rov yuborib bo'lmasligi (api-gaps `payoutBlock`) + rekvizitlar sahifasiga havola. */
export function PayoutBlockNotice({
  block,
  rejectionReason,
  min,
}: {
  block: Exclude<PayoutBlock, null>;
  rejectionReason?: string | null;
  min: string;
}) {
  const { t } = useT();
  const cta = BLOCK_CTA[block];
  return (
    <div data-testid="payout-block" data-reason={block}>
      <Callout
        tone={
          block === 'accountRejected' ? 'danger' : block === 'accountPending' ? 'warning' : 'info'
        }
      >
        <div className="flex flex-col gap-2">
          <p>{t(`payoutX.block.${block}`)}</p>
          {block === 'belowMinimum' && <p className="text-xs">{t('revenue.minAmount', { min })}</p>}
          {block === 'accountRejected' && rejectionReason && (
            <p className="text-xs">{t('payoutX.blockReason', { reason: rejectionReason })}</p>
          )}
          {cta && (
            <div>
              <Button size="sm" variant="secondary" asChild>
                <Link href="/settings?tab=payout" data-testid="payout-block-cta">
                  {t(`payoutX.blockCta.${cta}`)}
                </Link>
              </Button>
            </div>
          )}
        </div>
      </Callout>
    </div>
  );
}
