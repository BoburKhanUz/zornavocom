/** Studio fayl yuklash: `ticketUpload` (`/studio/uploads`). Mock rejimda panel-ui taqlidi. */
import type { UploadKind } from '@zornavo/shared';
import { createApiClient, publicEnv, ticketUpload, type ApiClient } from '@zornavo/panel-ui';

export interface StudioUploadParams {
  file: File;
  kind: UploadKind;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

let client: ApiClient | null = null;
function api(): ApiClient | null {
  if (publicEnv.useMocks) return null;
  client ??= createApiClient({ baseUrl: publicEnv.apiUrl });
  return client;
}

export function studioUpload(p: StudioUploadParams): Promise<{ uploadId: string }> {
  return ticketUpload({ ...p, api: api(), basePath: '/studio/uploads' });
}
