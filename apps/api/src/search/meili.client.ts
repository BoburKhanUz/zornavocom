import { Injectable, Logger } from '@nestjs/common';
import { AppConfig } from '../config/app-config.service';

export interface MeiliSearchParams {
  q: string;
  limit?: number;
  offset?: number;
  filter?: string | (string | string[])[];
  sort?: string[];
  attributesToRetrieve?: string[];
  showRankingScore?: boolean;
}

export interface MeiliHit {
  id: string;
  _rankingScore?: number;
  [k: string]: unknown;
}

export interface MeiliSearchResponse {
  hits: MeiliHit[];
  estimatedTotalHits?: number;
  processingTimeMs?: number;
}

export interface MeiliIndexSettings {
  searchableAttributes?: string[];
  filterableAttributes?: string[];
  sortableAttributes?: string[];
  rankingRules?: string[];
  displayedAttributes?: string[];
  synonyms?: Record<string, string[]>;
  typoTolerance?: {
    enabled?: boolean;
    minWordSizeForTypos?: { oneTypo?: number; twoTypos?: number };
  };
  pagination?: { maxTotalHits?: number };
}

export class MeiliError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

/**
 * Meilisearch HTTP API uchun yupqa klient (SDK'siz — bog'liqlik kam, vaqt chegarasi aniq).
 * Faqat kerakli endpointlar: indeks yaratish/sozlash, hujjat yozish/o'chirish, multi-search, vazifani kutish.
 */
@Injectable()
export class MeiliClient {
  private readonly logger = new Logger(MeiliClient.name);
  private readonly base: string;
  private readonly key: string;
  readonly prefix: string;
  private readonly timeoutMs: number;

  constructor(config: AppConfig) {
    this.base = config.get('MEILI_URL').replace(/\/$/, '');
    this.key = config.get('MEILI_MASTER_KEY');
    this.prefix = config.get('MEILI_INDEX_PREFIX');
    this.timeoutMs = config.get('MEILI_TIMEOUT_MS');
  }

  get enabled(): boolean {
    return Boolean(this.base);
  }

  index(name: string): string {
    return `${this.prefix}${name}`;
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    timeoutMs = this.timeoutMs,
  ): Promise<T> {
    if (!this.enabled) throw new MeiliError('Meilisearch sozlanmagan');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(`${this.base}${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(this.key ? { Authorization: `Bearer ${this.key}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: ctrl.signal,
      });
      const text = await res.text();
      if (!res.ok)
        throw new MeiliError(
          `Meilisearch ${method} ${path}: ${res.status} ${text.slice(0, 300)}`,
          res.status,
        );
      return (text ? JSON.parse(text) : {}) as T;
    } catch (err) {
      if (err instanceof MeiliError) throw err;
      throw new MeiliError(`Meilisearch ${method} ${path}: ${(err as Error).message}`);
    } finally {
      clearTimeout(timer);
    }
  }

  async health(): Promise<boolean> {
    if (!this.enabled) return false;
    try {
      const r = await this.request<{ status: string }>(
        'GET',
        '/health',
        undefined,
        Math.min(this.timeoutMs, 1000),
      );
      return r.status === 'available';
    } catch {
      return false;
    }
  }

  /** Vazifa tugashini kutadi (indeks sozlash, to'liq reindeks — CLI/testlar uchun). */
  async waitForTask(taskUid: number, timeoutMs = 60_000): Promise<void> {
    const until = Date.now() + timeoutMs;
    for (;;) {
      const t = await this.request<{ status: string; error?: { message?: string } }>(
        'GET',
        `/tasks/${taskUid}`,
        undefined,
        10_000,
      );
      if (t.status === 'succeeded') return;
      if (t.status === 'failed' || t.status === 'canceled')
        throw new MeiliError(
          `Meilisearch vazifa ${taskUid}: ${t.status} ${t.error?.message ?? ''}`,
        );
      if (Date.now() > until) throw new MeiliError(`Meilisearch vazifa ${taskUid}: vaqt tugadi`);
      await new Promise((r) => setTimeout(r, 100));
    }
  }

  async ensureIndex(uid: string): Promise<void> {
    try {
      await this.request('GET', `/indexes/${uid}`, undefined, 10_000);
    } catch (err) {
      if (err instanceof MeiliError && err.status === 404) {
        const t = await this.request<{ taskUid: number }>(
          'POST',
          '/indexes',
          { uid, primaryKey: 'id' },
          10_000,
        );
        await this.waitForTask(t.taskUid);
        return;
      }
      throw err;
    }
  }

  async updateSettings(uid: string, settings: MeiliIndexSettings): Promise<number> {
    const t = await this.request<{ taskUid: number }>(
      'PATCH',
      `/indexes/${uid}/settings`,
      settings,
      10_000,
    );
    return t.taskUid;
  }

  async addDocuments(uid: string, docs: object[]): Promise<number> {
    const t = await this.request<{ taskUid: number }>(
      'POST',
      `/indexes/${uid}/documents?primaryKey=id`,
      docs,
      30_000,
    );
    return t.taskUid;
  }

  async deleteDocuments(uid: string, ids: string[]): Promise<number> {
    const t = await this.request<{ taskUid: number }>(
      'POST',
      `/indexes/${uid}/documents/delete-batch`,
      ids,
      10_000,
    );
    return t.taskUid;
  }

  async deleteAllDocuments(uid: string): Promise<number> {
    const t = await this.request<{ taskUid: number }>(
      'DELETE',
      `/indexes/${uid}/documents`,
      undefined,
      10_000,
    );
    return t.taskUid;
  }

  /** Indeks almashtirish (to'liq reindeks: vaqtinchalik indeksga yozib, atomik almashtirish). */
  async swapIndexes(a: string, b: string): Promise<number> {
    const t = await this.request<{ taskUid: number }>(
      'POST',
      '/swap-indexes',
      [{ indexes: [a, b] }],
      10_000,
    );
    return t.taskUid;
  }

  /** Indeksni o'chiradi va kutadi; indeks bo'lmasa — xato emas. */
  async deleteIndex(uid: string): Promise<void> {
    let task: number;
    try {
      task = (
        await this.request<{ taskUid: number }>('DELETE', `/indexes/${uid}`, undefined, 10_000)
      ).taskUid;
    } catch (err) {
      if (err instanceof MeiliError && err.status === 404) return;
      throw err;
    }
    try {
      await this.waitForTask(task);
    } catch (err) {
      if (!(err instanceof MeiliError) || !/not found/i.test(err.message)) throw err;
    }
  }

  async multiSearch(
    queries: (MeiliSearchParams & { indexUid: string })[],
  ): Promise<MeiliSearchResponse[]> {
    const r = await this.request<{ results: MeiliSearchResponse[] }>('POST', '/multi-search', {
      queries,
    });
    return r.results;
  }

  logFailure(err: unknown, what: string): void {
    this.logger.warn(
      { err: (err as Error).message },
      `Meilisearch xatosi (${what}) — pg_trgm zaxirasi ishlatiladi`,
    );
  }
}
