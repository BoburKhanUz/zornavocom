import { Logger } from '@nestjs/common';
import { MetricsService } from '../metrics/metrics.service';
import { FakeRedis, fakeConfig } from '../test-utils/fakes';
import {
  mapOnlineGroupStatus,
  normalizeErrorCode,
  SmsDeliveryService,
} from './sms-delivery.service';
import { SmsMetrics } from './sms-metrics';

type Row = {
  id: string;
  provider: string;
  providerMessageId: string | null;
  status: string;
  phone: string;
  responsePayload: unknown;
  errorMessage?: string;
  createdAt: Date;
};

function fakePrisma(rows: Row[]) {
  const match = (r: Row, where: Record<string, unknown>) =>
    (where.id === undefined || r.id === where.id) &&
    (where.provider === undefined || r.provider === where.provider) &&
    (where.providerMessageId === undefined || r.providerMessageId === where.providerMessageId) &&
    (where.status === undefined ||
      (typeof where.status === 'string'
        ? r.status === where.status
        : (where.status as { in: string[] }).in.includes(r.status)));
  return {
    smsLog: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) =>
        rows.find((r) => match(r, where)) ?? null,
      findMany: async ({ where, take }: { where: Record<string, unknown>; take: number }) =>
        rows
          .filter(
            (r) =>
              r.provider === where.provider && r.status === where.status && r.providerMessageId,
          )
          .slice(0, take),
      updateMany: async ({
        where,
        data,
      }: {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      }) => {
        const hits = rows.filter((r) => match(r, where));
        hits.forEach((r) => Object.assign(r, data));
        return { count: hits.length };
      },
    },
  };
}

function setup(
  rows: Row[],
  {
    production = false,
    getMessage,
  }: { production?: boolean; getMessage?: (id: string) => unknown } = {},
) {
  const metricsSvc = new MetricsService();
  const metrics = new SmsMetrics(metricsSvc);
  const config = { ...fakeConfig({}), isProduction: production };
  const og = {
    isConfigured: () => true,
    getMessage: jest.fn(async (id: string) => getMessage?.(id) ?? null),
  };
  const svc = new SmsDeliveryService(
    fakePrisma(rows) as never,
    new FakeRedis() as never,
    config as never,
    metrics,
    og as never,
  );
  return { svc, metricsSvc, og };
}

const row = (over: Partial<Row> = {}): Row => ({
  id: 'log-1',
  provider: 'onlinegroup',
  providerMessageId: 'msg-1',
  status: 'sent',
  phone: '+998901234567',
  responsePayload: { segments: 1, encoding: 'GSM-7' },
  createdAt: new Date(),
  ...over,
});
const ev = (over: Record<string, unknown> = {}) => ({
  event: 'message.status',
  message_id: 'msg-1',
  status: 'delivered' as const,
  error_code: null,
  ...over,
});

describe('SmsDeliveryService', () => {
  it('holat moslash va xato kodi normallash', () => {
    expect(
      ['queued', 'claimed', 'dispatched', 'sent'].map((s) => mapOnlineGroupStatus(s as never)),
    ).toEqual(['sent', 'sent', 'sent', 'sent']);
    expect(mapOnlineGroupStatus('delivered')).toBe('delivered');
    expect(mapOnlineGroupStatus('failed')).toBe('failed');
    expect(mapOnlineGroupStatus('expired')).toBe('failed');
    expect(normalizeErrorCode('NO_ACK')).toBe('NO_ACK');
    expect(normalizeErrorCode('ERROR_133')).toBe('ERROR_N');
    expect(normalizeErrorCode('HTTP_502')).toBe('HTTP_N');
    expect(normalizeErrorCode('weird')).toBe('OTHER');
    expect(normalizeErrorCode(null)).toBe('none');
  });

  it("delivered qo'llanadi, payload birlashtiriladi; takror → duplicate (idempotent)", async () => {
    const rows = [row()];
    const { svc, metricsSvc } = setup(rows);
    await expect(
      svc.applyOnlineGroupEvent(ev({ delivered_at: '2026-08-06T18:20:49Z' })),
    ).resolves.toBe('applied');
    expect(rows[0].status).toBe('delivered');
    expect(rows[0].responsePayload).toMatchObject({
      segments: 1,
      delivery: { status: 'delivered', deliveredAt: '2026-08-06T18:20:49Z' },
    });
    await expect(svc.applyOnlineGroupEvent(ev())).resolves.toBe('duplicate');
    const text = await metricsSvc.registry.metrics();
    expect(text).toMatch(
      /zornavo_sms_delivery_events_total\{provider="onlinegroup",status="delivered",error_code="none".*\} 1/,
    );
  });

  it('yakuniy holat orqaga qaytmaydi: delivered dan keyin kelgan sent/failed → stale', async () => {
    const rows = [row({ status: 'delivered' })];
    const { svc } = setup(rows);
    await expect(
      svc.applyOnlineGroupEvent(ev({ status: 'failed', error_code: 'NOT_DELIVERED' })),
    ).resolves.toBe('stale');
    await expect(svc.applyOnlineGroupEvent(ev({ status: 'dispatched' }))).resolves.toBe('stale');
    expect(rows[0].status).toBe('delivered');
  });

  it("failed/expired: errorMessage = holat + error_code; metrika error_code bo'yicha", async () => {
    const rows = [row(), row({ id: 'log-2', providerMessageId: 'msg-2' })];
    const { svc, metricsSvc } = setup(rows);
    await svc.applyOnlineGroupEvent(ev({ status: 'failed', error_code: 'NO_SERVICE' }));
    await svc.applyOnlineGroupEvent(
      ev({ message_id: 'msg-2', status: 'expired', error_code: 'TTL_EXPIRED' }),
    );
    expect(rows.map((r) => [r.status, r.errorMessage])).toEqual([
      ['failed', 'failed: NO_SERVICE'],
      ['failed', 'expired: TTL_EXPIRED'],
    ]);
    const text = await metricsSvc.registry.metrics();
    expect(text).toContain('error_code="TTL_EXPIRED"');
    expect(text).toContain('error_code="NO_SERVICE"');
  });

  it('oraliq holatlar faqat payloadni yangilaydi', async () => {
    const rows = [row()];
    const { svc } = setup(rows);
    await expect(svc.applyOnlineGroupEvent(ev({ status: 'claimed' }))).resolves.toBe('applied');
    expect(rows[0].status).toBe('sent');
    expect(rows[0].responsePayload).toMatchObject({ delivery: { status: 'claimed' } });
  });

  it("noma'lum message_id → unknown_message (dedup belgilanmaydi — keyingi urinishda qo'llanadi)", async () => {
    const rows: Row[] = [];
    const { svc } = setup(rows);
    await expect(svc.applyOnlineGroupEvent(ev())).resolves.toBe('unknown_message');
    rows.push(row());
    await expect(svc.applyOnlineGroupEvent(ev())).resolves.toBe('applied');
  });

  it('BLOCKED_NOT_ALLOWED productionda ALERT (error) logi', async () => {
    const spy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { svc } = setup([row()], { production: true });
    await svc.applyOnlineGroupEvent(ev({ status: 'failed', error_code: 'BLOCKED_NOT_ALLOWED' }));
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({ alert: 'sms_blocked_not_allowed', phone: '+99890***4567' }),
      expect.stringContaining('ALERT'),
    );
    spy.mockRestore();
  });

  it('reconcile: GET /v1/sms/{id} orqali yetkazish holati olinadi', async () => {
    const rows = [row(), row({ id: 'log-2', providerMessageId: 'msg-2' })];
    const { svc, og } = setup(rows, {
      getMessage: (id) => (id === 'msg-1' ? { id, status: 'delivered', error_code: null } : null),
    });
    await expect(svc.reconcileOnlineGroup()).resolves.toEqual({ checked: 2, applied: 1 });
    expect(og.getMessage).toHaveBeenCalledTimes(2);
    expect(rows[0].status).toBe('delivered');
    expect(rows[1].status).toBe('sent');
  });
});
