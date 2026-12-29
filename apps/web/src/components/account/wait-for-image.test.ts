import { describe, expect, it, vi } from 'vitest';
import { waitForImage } from './wait-for-image';

type Me = { avatarUrl: string | null };
const user = (avatarUrl: string | null): Me => ({ avatarUrl });
const urlOf = (u: Me) => u.avatarUrl;

describe('waitForImage', () => {
  it("rasm tayyor bo'lguncha kutadi, tarmoq xatosida to'xtamaydi", async () => {
    const load = vi
      .fn<() => Promise<Me>>()
      .mockResolvedValueOnce(user(null))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(user('https://cdn/a.jpg'));
    expect(await waitForImage(load, urlOf, { delayMs: 0 })).toEqual(user('https://cdn/a.jpg'));
    expect(load).toHaveBeenCalledTimes(3);
  });
  it('vaqt tugasa null', async () => {
    expect(await waitForImage(async () => user(null), urlOf, { tries: 2, delayMs: 0 })).toBeNull();
  });
});
