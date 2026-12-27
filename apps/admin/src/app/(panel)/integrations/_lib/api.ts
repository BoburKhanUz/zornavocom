/**
 * Integratsiyalar seyfi klienti (`/admin/integrations`). Sir qiymatlari faqat yuboriladi — API ularni hech qachon
 * qaytarmaydi. Mock rejim faqat dev/demo build'larda (`ZORNAVO_MOCKS_COMPILED`), xuddi `@/lib/api` kabi.
 */
import {
  integrationHistoryEntrySchema,
  integrationStatusSchema,
  integrationTestResultSchema,
  type ApprovalRequest,
  type IntegrationHistoryEntry,
  type IntegrationStatus,
  type IntegrationTestResult,
  type IntegrationUpdate,
} from '@zornavo/shared';
import { createApiClient, publicEnv } from '@zornavo/panel-ui';
import { z } from 'zod';

export type IntegrationUpdateResult =
  | { applied: true; integration: IntegrationStatus }
  | { approvalRequired: true; approvalRequest: ApprovalRequest };

export interface IntegrationsApi {
  list(): Promise<IntegrationStatus[]>;
  update(id: string, body: IntegrationUpdate): Promise<IntegrationUpdateResult>;
  test(id: string): Promise<IntegrationTestResult>;
  history(id: string): Promise<IntegrationHistoryEntry[]>;
}

const listSchema = z.array(integrationStatusSchema);
const historySchema = z.array(integrationHistoryEntrySchema);

function realApi(): IntegrationsApi {
  const c = createApiClient({
    baseUrl: publicEnv.apiUrl,
    onUnauthorized: () => {
      if (typeof window !== 'undefined' && !location.pathname.startsWith('/login'))
        location.href = `/login?next=${encodeURIComponent(location.pathname)}`;
    },
  });
  const path = (id: string) => `/admin/integrations/${encodeURIComponent(id)}`;
  return {
    list: () => c.get('/admin/integrations', { schema: listSchema }),
    update: (id, body) => c.put<IntegrationUpdateResult>(path(id), body),
    test: (id) => c.post(`${path(id)}/test`, undefined, { schema: integrationTestResultSchema }),
    history: (id) => c.get(`${path(id)}/history`, { schema: historySchema }),
  };
}

let instance: IntegrationsApi | null = null;
export function integrationsApi(): IntegrationsApi {
  if (!instance) {
    if (process.env.ZORNAVO_MOCKS_COMPILED === 'true' && publicEnv.useMocks) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      instance = (require('./mock') as typeof import('./mock')).mockIntegrationsApi();
    } else {
      instance = realApi();
    }
  }
  return instance;
}
