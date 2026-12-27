import type Redis from 'ioredis';

/** Qisqa muddatli Redis keshi (admin panel/analitika). Redis ishlamasa — to'g'ridan-to'g'ri hisoblaydi. */
export async function cached<T>(
  redis: Redis,
  key: string,
  ttlSec: number,
  fn: () => Promise<T>,
): Promise<T> {
  const k = `zv:admin-cache:${key}`;
  try {
    const hit = await redis.get(k);
    if (hit) return JSON.parse(hit) as T;
  } catch {
    // kesh ixtiyoriy
  }
  const value = await fn();
  try {
    await redis.set(
      k,
      JSON.stringify(value, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)),
      'EX',
      ttlSec,
    );
  } catch {
    // kesh ixtiyoriy
  }
  return value;
}

export async function invalidateCache(redis: Redis, prefix: string): Promise<void> {
  try {
    const keys = await redis.keys(`zv:admin-cache:${prefix}*`);
    if (keys.length) await redis.del(...keys);
  } catch {
    // ixtiyoriy
  }
}

const inflight = new Map<string, Promise<unknown>>();

/** Bir jarayonda bitta kalit uchun bitta hisoblash (og'ir analitika so'rovlari bir vaqtda takrorlanmasin). */
function singleFlight<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const pending = inflight.get(key);
  if (pending) return pending as Promise<T>;
  const run = fn().finally(() => inflight.delete(key));
  inflight.set(key, run);
  return run;
}

/**
 * Stale-while-revalidate kesh (og'ir analitika uchun): `freshSec` ichida — keshdan; `freshSec`..`maxStaleSec`
 * oralig'ida — eski qiymat DARHOL qaytadi va fonda yangilanadi (Redis qulfi `SET NX` — bir vaqtda faqat bitta
 * instansiya hisoblaydi); kesh umuman bo'lmasa — hisoblab kutadi (jarayon ichida single-flight). Shunday qilib
 * admin paneli sovuq hisoblashni (katta bazada o'nlab soniya) faqat birinchi marta kutadi.
 */
export async function cachedSwr<T>(
  redis: Redis,
  key: string,
  freshSec: number,
  maxStaleSec: number,
  fn: () => Promise<T>,
): Promise<T> {
  const k = `zv:admin-cache:swr:${key}`;
  const store = async (value: T) => {
    const body = JSON.stringify({ at: Date.now(), v: value }, (_k, v) =>
      typeof v === 'bigint' ? v.toString() : v,
    );
    await redis.set(k, body, 'EX', maxStaleSec).catch(() => undefined);
  };
  let hit: { at: number; v: T } | null = null;
  try {
    const raw = await redis.get(k);
    if (raw) hit = JSON.parse(raw) as { at: number; v: T };
  } catch {
    // kesh ixtiyoriy
  }
  if (hit && Date.now() - hit.at < freshSec * 1000) return hit.v;
  if (hit) {
    const lock = await redis.set(`${k}:lock`, '1', 'EX', 120, 'NX').catch(() => null);
    if (lock === 'OK') {
      void singleFlight(k, async () => {
        try {
          await store(await fn());
        } finally {
          await redis.del(`${k}:lock`).catch(() => undefined);
        }
      }).catch(() => undefined); // keyingi so'rov yana urinadi; eski qiymat maxStaleSec gacha xizmat qiladi
    }
    return hit.v;
  }
  return singleFlight(k, async () => {
    const value = await fn();
    await store(value);
    return value;
  });
}
