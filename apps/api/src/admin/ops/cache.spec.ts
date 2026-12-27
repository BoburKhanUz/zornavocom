import type Redis from 'ioredis';
import { FakeRedis } from '../../test-utils/fakes';
import { cachedSwr } from './cache';

describe('cachedSwr (stale-while-revalidate)', () => {
  const tick = () => new Promise((r) => setImmediate(r));

  it("sovuq: bir vaqtdagi so'rovlar bitta hisoblashni kutadi; yangi oynada keshdan", async () => {
    const redis = new FakeRedis() as unknown as Redis;
    let calls = 0;
    const fn = async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 20));
      return { n: calls };
    };
    const [a, b] = await Promise.all([
      cachedSwr(redis, 'k1', 60, 600, fn),
      cachedSwr(redis, 'k1', 60, 600, fn),
    ]);
    expect(a).toEqual({ n: 1 });
    expect(b).toEqual({ n: 1 });
    expect(await cachedSwr(redis, 'k1', 60, 600, fn)).toEqual({ n: 1 });
    expect(calls).toBe(1);
  });

  it('eskirgan: eski qiymat darhol qaytadi, fonda bir marta yangilanadi', async () => {
    const redis = new FakeRedis() as unknown as Redis;
    let calls = 0;
    const fn = async () => ({ n: ++calls });
    await cachedSwr(redis, 'k2', 60, 600, fn);
    // Kesh yozuvini 2 daqiqa eski qilib qo'yamiz.
    const key = 'zv:admin-cache:swr:k2';
    const raw = JSON.parse((await redis.get(key))!);
    await redis.set(key, JSON.stringify({ ...raw, at: Date.now() - 120_000 }), 'EX', 600);
    const [x, y] = await Promise.all([
      cachedSwr(redis, 'k2', 60, 600, fn),
      cachedSwr(redis, 'k2', 60, 600, fn),
    ]);
    expect(x).toEqual({ n: 1 });
    expect(y).toEqual({ n: 1 });
    await tick();
    await tick();
    expect(calls).toBe(2); // faqat bitta fon yangilanishi (Redis qulfi)
    expect(await cachedSwr(redis, 'k2', 60, 600, fn)).toEqual({ n: 2 });
    expect(await redis.get(`${key}:lock`)).toBeNull();
  });

  it("fon yangilanishi xato bersa eski qiymat qoladi va qulf bo'shaydi", async () => {
    const redis = new FakeRedis() as unknown as Redis;
    await cachedSwr(redis, 'k3', 60, 600, async () => ({ ok: 1 }));
    const key = 'zv:admin-cache:swr:k3';
    const raw = JSON.parse((await redis.get(key))!);
    await redis.set(key, JSON.stringify({ ...raw, at: Date.now() - 120_000 }), 'EX', 600);
    const v = await cachedSwr(redis, 'k3', 60, 600, async () => {
      throw new Error('db down');
    });
    expect(v).toEqual({ ok: 1 });
    await tick();
    await tick();
    expect(await redis.get(`${key}:lock`)).toBeNull();
  });
});
