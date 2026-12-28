import { describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '@zornavo/panel-ui';
import { saveWhenCoverReady } from './catalog-edit';

const err = (code: string) => new ApiRequestError(409, code, code);

describe('saveWhenCoverReady', () => {
  it('muqova tayyor bo‘lguncha qayta uriniladi', async () => {
    const save = vi
      .fn()
      .mockRejectedValueOnce(err('COVER_NOT_READY'))
      .mockRejectedValueOnce(err('COVER_NOT_READY'))
      .mockResolvedValue('ok');
    const onWait = vi.fn();
    await expect(saveWhenCoverReady(save, { delayMs: 0, onWait })).resolves.toBe('ok');
    expect(save).toHaveBeenCalledTimes(3);
    expect(onWait).toHaveBeenCalledTimes(2);
  });
  it('boshqa xato darhol chiqadi, kutish cheklangan', async () => {
    const bad = vi.fn().mockRejectedValue(err('INVALID_COVER_ASSET'));
    await expect(saveWhenCoverReady(bad, { delayMs: 0 })).rejects.toMatchObject({
      code: 'INVALID_COVER_ASSET',
    });
    expect(bad).toHaveBeenCalledTimes(1);
    const never = vi.fn().mockRejectedValue(err('COVER_NOT_READY'));
    await expect(saveWhenCoverReady(never, { delayMs: 0, attempts: 4 })).rejects.toMatchObject({
      code: 'COVER_NOT_READY',
    });
    expect(never).toHaveBeenCalledTimes(4);
  });
});
