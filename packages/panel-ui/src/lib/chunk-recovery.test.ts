import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isChunkLoadError, recoverFromChunkError } from './chunk-recovery';

const chunkError = () =>
  Object.assign(new Error('Loading chunk 12 failed.'), { name: 'ChunkLoadError' });

describe('chunk-recovery', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("faqat bo'lak xatosini taniydi", () => {
    expect(isChunkLoadError(chunkError())).toBe(true);
    expect(isChunkLoadError(new Error('Failed to fetch dynamically imported module: /x.js'))).toBe(
      true,
    );
    expect(isChunkLoadError(new Error('Loading CSS chunk app/page-1a2b failed.'))).toBe(true);
    expect(isChunkLoadError(new TypeError('x is undefined'))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
  });

  it('bir marta qayta yuklaydi, ketma-ket xatoda aylanib qolmaydi', () => {
    const reload = vi.fn();
    expect(recoverFromChunkError(chunkError(), reload, 1_000_000)).toBe(true);
    expect(recoverFromChunkError(chunkError(), reload, 1_010_000)).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(recoverFromChunkError(chunkError(), reload, 1_100_000)).toBe(true);
    expect(recoverFromChunkError(new TypeError('x'), reload, 2_000_000)).toBe(false);
    expect(reload).toHaveBeenCalledTimes(2);
  });
});
