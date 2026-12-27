import { describe, expect, it, vi } from 'vitest';
import { openSignedUrl, type OpenDeps } from './open-signed-url';

function fakeWindow() {
  return { opener: {} as unknown, location: { href: 'about:blank' }, close: vi.fn() };
}

describe('openSignedUrl (I-7)', () => {
  it("inline (PDF/rasm): oldindan ochilgan oyna hujjatga yo'naltiriladi, opener uziladi", async () => {
    const w = fakeWindow();
    const deps: OpenDeps = { open: vi.fn(() => w as unknown as Window), download: vi.fn() };
    await openSignedUrl(
      async () => ({ url: 'https://s3/doc.pdf?sig', expiresAt: '', disposition: 'inline' }),
      deps,
    );
    expect(w.location.href).toBe('https://s3/doc.pdf?sig');
    expect(w.opener).toBeNull();
    expect(w.close).not.toHaveBeenCalled();
    expect(deps.download).not.toHaveBeenCalled();
  });
  it("attachment: bo'sh oyna qolmaydi — yopiladi va fayl yuklab olinadi", async () => {
    const w = fakeWindow();
    const deps: OpenDeps = { open: vi.fn(() => w as unknown as Window), download: vi.fn() };
    await openSignedUrl(
      async () => ({ url: 'https://s3/a.docx?sig', expiresAt: '', disposition: 'attachment' }),
      deps,
    );
    expect(w.close).toHaveBeenCalledOnce();
    expect(deps.download).toHaveBeenCalledWith('https://s3/a.docx?sig');
    expect(w.location.href).toBe('about:blank');
  });
  it("xato: oyna yopiladi va xato qaytariladi; popup bloklangan bo'lsa to'g'ridan-to'g'ri ochiladi", async () => {
    const w = fakeWindow();
    await expect(
      openSignedUrl(async () => Promise.reject(new Error('x')), {
        open: () => w as unknown as Window,
        download: vi.fn(),
      }),
    ).rejects.toThrow('x');
    expect(w.close).toHaveBeenCalled();
    const open = vi.fn<OpenDeps['open']>(() => null);
    await openSignedUrl(async () => ({ url: 'https://s3/d.pdf', expiresAt: '' }), {
      open,
      download: vi.fn(),
    });
    expect(open).toHaveBeenLastCalledWith('https://s3/d.pdf', '_blank', 'noopener,noreferrer');
  });
});
