/* Unit testlar uchun yengil soxta (in-memory) Redis va sozlamalar. */
import { SETTINGS, type SettingKey } from '../settings/settings.registry';

export class FakeRedis {
  store = new Map<string, { v: string; exp?: number }>();
  private alive(k: string) {
    const e = this.store.get(k);
    if (e?.exp && e.exp <= Date.now()) {
      this.store.delete(k);
      return undefined;
    }
    return e;
  }
  async get(k: string) {
    return this.alive(k)?.v ?? null;
  }
  /** Haqiqiy Redis xatosini sinash uchun: true bo'lsa yozish buyruqlari xato beradi. */
  failWrites = false;
  async set(k: string, v: string, mode?: string, sec?: number, flag?: string) {
    if (this.failWrites) throw new Error('fake redis: write failed');
    if (flag === 'NX' && this.alive(k)) return null;
    this.store.set(k, { v, exp: mode === 'EX' && sec ? Date.now() + sec * 1000 : undefined });
    return 'OK';
  }
  async incr(k: string) {
    const e = this.alive(k);
    const n = Number(e?.v ?? 0) + 1;
    this.store.set(k, { v: String(n), exp: e?.exp });
    return n;
  }
  async expire(k: string, sec: number) {
    const e = this.alive(k);
    if (e) e.exp = Date.now() + sec * 1000;
    return 1;
  }
  async ttl(k: string) {
    const e = this.alive(k);
    if (!e) return -2;
    if (!e.exp) return -1;
    return Math.ceil((e.exp - Date.now()) / 1000);
  }
  async del(k: string) {
    return this.store.delete(k) ? 1 : 0;
  }
  async exists(k: string) {
    return this.alive(k) ? 1 : 0;
  }
  multi() {
    const ops: (() => Promise<unknown>)[] = [];
    const chain = {
      incr: (k: string) => (ops.push(() => this.incr(k)), chain),
      ttl: (k: string) => (ops.push(() => this.ttl(k)), chain),
      exec: async () => {
        const out: [null, unknown][] = [];
        for (const op of ops) out.push([null, await op()]);
        return out;
      },
    };
    return chain;
  }
  pipeline() {
    const ops: (() => Promise<unknown>)[] = [];
    const chain = {
      set: (k: string, v: string, m?: string, s?: number) => (
        ops.push(() => this.set(k, v, m, s)),
        chain
      ),
      // ioredis kabi: [[err, natija], ...]
      exec: async () =>
        Promise.all(
          ops.map((o) =>
            o().then(
              (r) => [null, r] as [Error | null, unknown],
              (e: Error) => [e, null] as [Error | null, unknown],
            ),
          ),
        ),
    };
    return chain;
  }
}

export function fakeSettings(overrides: Partial<Record<SettingKey, unknown>> = {}) {
  return {
    get: async (key: SettingKey) => (key in overrides ? overrides[key] : SETTINGS[key].default),
  };
}

export function fakeConfig(values: Record<string, unknown>) {
  return { get: (k: string) => values[k], isProduction: false, isTest: true };
}
