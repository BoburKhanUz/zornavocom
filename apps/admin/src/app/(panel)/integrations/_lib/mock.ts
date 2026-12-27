/** Namuna rejim (API'siz) — faqat dev/demo build'larda yuklanadi. Haqiqiy qiymatlar hech qayerda saqlanmaydi. */
import {
  integrationDef,
  integrationFieldSchema,
  INTEGRATION_IDS,
  type IntegrationHistoryEntry,
  type IntegrationId,
  type IntegrationStatus,
} from '@zornavo/shared';
import { mockDelay, mockError } from '@zornavo/panel-ui';
import type { IntegrationsApi } from './api';

const ME = 'usr_super_1';
const ENV_SET: Partial<Record<IntegrationId, string[]>> = {
  'sms.eskiz': ['email', 'password'],
  'messaging.telegram': ['botName', 'botToken'],
  'security.turnstile': ['siteKey', 'secretKey'],
  'storage.media': ['endpoint', 'bucket', 'accessKeyId', 'secretAccessKey'],
  'storage.backups': ['bucket'],
  'infra.database': ['databaseUrl', 'redisUrl'],
  'infra.keys': [
    'jwtAccessSecret',
    'jwtRefreshSecret',
    'otpSecret',
    'fieldEncryptionKeys',
    'cdnSigningSecret',
  ],
};
const PUBLIC_ENV: Record<string, string> = {
  'sms.eskiz.email': 'ops@zornavo.com',
  'messaging.telegram.botName': 'zornavo_bot',
  'security.turnstile.siteKey': '0x4AAAAAAAZornavoDemo',
};

export function mockIntegrationsApi(): IntegrationsApi {
  const vault = new Map<string, { value: string; at: string }>();
  vault.set('payments.click.serviceId', {
    value: '41235',
    at: new Date(Date.now() - 86_400_000 * 3).toISOString(),
  });
  vault.set('payments.click.merchantId', {
    value: '23011',
    at: new Date(Date.now() - 86_400_000 * 3).toISOString(),
  });
  vault.set('payments.click.merchantUserId', {
    value: '50122',
    at: new Date(Date.now() - 86_400_000 * 3).toISOString(),
  });
  vault.set('payments.click.secretKey', {
    value: 'demo-click-secret-AB12',
    at: new Date(Date.now() - 86_400_000 * 3).toISOString(),
  });
  const tests = new Map<string, IntegrationStatus['lastTest']>([
    [
      'payments.click',
      {
        ok: true,
        code: 'OK',
        detail: 'format',
        latencyMs: null,
        at: new Date(Date.now() - 3600_000).toISOString(),
      },
    ],
    [
      'messaging.telegram',
      {
        ok: false,
        code: 'AUTH_FAILED',
        detail: 'HTTP 401',
        latencyMs: 212,
        at: new Date(Date.now() - 7200_000).toISOString(),
      },
    ],
  ]);
  const pending = new Map<string, NonNullable<IntegrationStatus['pendingApproval']>>();
  const history = new Map<string, IntegrationHistoryEntry[]>([
    [
      'payments.click',
      [
        {
          id: 'h1',
          action: 'integrations.update',
          actorUserId: 'usr_super_2',
          at: new Date(Date.now() - 86_400_000 * 3).toISOString(),
          changedFields: ['merchantId', 'merchantUserId', 'secretKey', 'serviceId'],
          clearedFields: [],
          approvalRequestId: 'apr_1',
          testCode: null,
        },
      ],
    ],
  ]);

  const status = (id: IntegrationId): IntegrationStatus => {
    const def = integrationDef(id);
    const fields = def.fields.map((f) => {
      const v = def.readOnly ? undefined : vault.get(`${id}.${f.key}`);
      const inEnv = ENV_SET[id]?.includes(f.key) ?? false;
      const source = v ? 'db' : inEnv ? 'env' : f.default !== undefined ? 'default' : 'none';
      const value =
        f.kind === 'public' && !def.readOnly
          ? (v?.value ?? PUBLIC_ENV[`${id}.${f.key}`] ?? (source === 'default' ? f.default! : null))
          : null;
      return {
        key: f.key,
        kind: f.kind,
        format: f.format,
        required: f.required,
        ...(f.options ? { options: [...f.options] } : {}),
        configured: source === 'db' || source === 'env',
        source: source as 'db' | 'env' | 'default' | 'none',
        value,
        last4:
          v && f.kind === 'secret' && f.showLast4 && v.value.length >= 12
            ? v.value.slice(-4)
            : null,
        updatedAt: v?.at ?? null,
        updatedBy: v ? ME : null,
      };
    });
    const srcs = new Set(fields.filter((f) => f.configured).map((f) => f.source));
    const configured = def.fields.every(
      (f, i) => !f.required || fields[i]!.configured || fields[i]!.source === 'default',
    );
    const times = fields
      .map((f) => f.updatedAt)
      .filter(Boolean)
      .sort() as string[];
    return {
      id,
      category: def.category,
      readOnly: !!def.readOnly,
      fourEyes: !!def.fourEyes,
      test: def.test,
      configured,
      source: srcs.size === 0 ? 'none' : srcs.size > 1 ? 'mixed' : srcs.has('db') ? 'db' : 'env',
      fields,
      lastTest: tests.get(id) ?? null,
      updatedAt: times.at(-1) ?? null,
      updatedBy: times.length ? ME : null,
      pendingApproval: pending.get(id) ?? null,
    };
  };
  const log = (id: string, e: Omit<IntegrationHistoryEntry, 'id' | 'at' | 'actorUserId'>) =>
    history.set(id, [
      { id: `h_${Date.now()}`, at: new Date().toISOString(), actorUserId: ME, ...e },
      ...(history.get(id) ?? []),
    ]);

  return {
    list: async () => mockDelay(INTEGRATION_IDS.map(status), 300),
    update: async (id, body) => {
      const def = integrationDef(id as IntegrationId);
      if (def.readOnly) return mockError(403, 'INTEGRATION_READ_ONLY', 'read only');
      if (pending.has(id)) return mockError(409, 'INTEGRATION_APPROVAL_PENDING', 'pending');
      for (const [k, v] of Object.entries(body.values ?? {})) {
        const f = def.fields.find((x) => x.key === k);
        if (!f || !integrationFieldSchema(f).safeParse(v).success)
          return mockError(400, 'INVALID_INTEGRATION_VALUE', 'invalid');
      }
      const changedFields = Object.keys(body.values ?? {}).sort();
      const clearedFields = [...(body.clear ?? [])].sort();
      if (def.fourEyes) {
        const at = new Date().toISOString();
        pending.set(id, { id: `apr_${Date.now()}`, requestedAt: at, requestedBy: ME });
        log(id, {
          action: 'integrations.update.requested',
          changedFields,
          clearedFields,
          approvalRequestId: pending.get(id)!.id,
          testCode: null,
        });
        return mockDelay(
          {
            approvalRequired: true as const,
            approvalRequest: {
              id: pending.get(id)!.id,
              action: 'integrations.update',
              summary: `Integratsiya: ${id}`,
              requestedBy: ME,
              requestedAt: at,
              status: 'pending' as const,
              decidedBy: null,
            },
          },
          400,
        );
      }
      for (const [k, v] of Object.entries(body.values ?? {}))
        vault.set(`${id}.${k}`, { value: v, at: new Date().toISOString() });
      for (const k of body.clear ?? []) vault.delete(`${id}.${k}`);
      tests.delete(id);
      log(id, {
        action: 'integrations.update',
        changedFields,
        clearedFields,
        approvalRequestId: null,
        testCode: null,
      });
      return mockDelay({ applied: true as const, integration: status(id as IntegrationId) }, 400);
    },
    test: async (id) => {
      const s = status(id as IntegrationId);
      const code = s.test === 'none' ? 'NOT_SUPPORTED' : !s.configured ? 'NOT_CONFIGURED' : 'OK';
      const r = {
        ok: code === 'OK',
        code,
        detail: code === 'OK' && s.test === 'local' ? 'format' : null,
        latencyMs: s.test === 'remote' ? 180 : null,
        at: new Date().toISOString(),
      } as const;
      if (code !== 'NOT_SUPPORTED') tests.set(id, r);
      log(id, {
        action: 'integrations.test',
        changedFields: [],
        clearedFields: [],
        approvalRequestId: null,
        testCode: code,
      });
      return mockDelay(r, 700);
    },
    history: async (id) => mockDelay(history.get(id) ?? [], 200),
  };
}
