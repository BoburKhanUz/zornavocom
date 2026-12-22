import type Redis from 'ioredis';

/** Qisqa muddatli Redis keshi (admin panel/analitika). Redis ishlamasa — to'g'ridan-to'g'ri hisoblaydi. */
export async function cached<T>(redis: Redis, key: string, ttlSec: number, fn: () => Promise<T>): Promise<T> {
  const k = `zv:admin-cache:${key}`;
  try {
    const hit = await redis.get(k);
    if (hit) return JSON.parse(hit) as T;
  } catch {
    // kesh ixtiyoriy
  }
  const value = await fn();
  try {
    await redis.set(k, JSON.stringify(value, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)), 'EX', ttlSec);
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
