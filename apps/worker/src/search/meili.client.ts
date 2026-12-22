import { Injectable } from '@nestjs/common';
import { WorkerConfig } from '../config/worker-config.service';

export interface MeiliTask {
  taskUid: number;
}

export type FetchFn = typeof fetch;

/**
 * Meilisearch REST mijozi (yengil, bog'liqliksiz). Yozish amallari asinxron (task) — `waitTask` bilan kutiladi.
 * 5xx/429/tarmoq xatosi — vaqtinchalik (vazifa qayta uriniladi).
 */
@Injectable()
export class MeiliClient {
  fetchFn: FetchFn = (...a) => fetch(...a);

  constructor(private readonly config: WorkerConfig) {}

  private async req<T>(method: string, path: string, body?: unknown, allow404 = false): Promise<T | null> {
    const key = this.config.get('MEILI_MASTER_KEY');
    const res = await this.fetchFn(`${this.config.get('MEILI_URL').replace(/\/$/, '')}${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    if (allow404 && res.status === 404) return null;
    if (!res.ok) {
      const text = (await res.text().catch(() => '')).slice(0, 300);
      throw new Error(`meilisearch ${method} ${path}: HTTP ${res.status} ${text}`);
    }
    return (await res.json().catch(() => null)) as T;
  }

  addDocuments(index: string, docs: Record<string, unknown>[]): Promise<MeiliTask | null> {
    return this.req<MeiliTask>('POST', `/indexes/${index}/documents?primaryKey=id`, docs);
  }

  deleteDocuments(index: string, ids: string[]): Promise<MeiliTask | null> {
    return this.req<MeiliTask>('POST', `/indexes/${index}/documents/delete-batch`, ids);
  }

  createIndex(index: string): Promise<MeiliTask | null> {
    return this.req<MeiliTask>('POST', '/indexes', { uid: index, primaryKey: 'id' });
  }

  async getIndex(index: string): Promise<{ uid: string } | null> {
    return this.req<{ uid: string }>('GET', `/indexes/${index}`, undefined, true);
  }

  deleteIndex(index: string): Promise<MeiliTask | null> {
    return this.req<MeiliTask>('DELETE', `/indexes/${index}`, undefined, true);
  }

  updateSettings(index: string, settings: Record<string, unknown>): Promise<MeiliTask | null> {
    return this.req<MeiliTask>('PATCH', `/indexes/${index}/settings`, settings);
  }

  swapIndexes(a: string, b: string): Promise<MeiliTask | null> {
    return this.req<MeiliTask>('POST', '/swap-indexes', [{ indexes: [a, b] }]);
  }

  async waitTask(task: MeiliTask | null, timeoutMs = 120_000): Promise<void> {
    if (!task) return;
    const deadline = Date.now() + timeoutMs;
    for (let delay = 100; Date.now() < deadline; delay = Math.min(delay * 2, 2000)) {
      const t = await this.req<{ status: string; error?: { message?: string } }>('GET', `/tasks/${task.taskUid}`);
      if (t?.status === 'succeeded') return;
      if (t?.status === 'failed' || t?.status === 'canceled') throw new Error(`meilisearch task ${task.taskUid}: ${t.status} ${t.error?.message ?? ''}`);
      await new Promise((r) => setTimeout(r, delay));
    }
    throw new Error(`meilisearch task ${task.taskUid}: vaqt tugadi`);
  }
}
