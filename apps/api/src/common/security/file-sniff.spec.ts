import { declaredMatchesContent, sniffDocumentMime } from './file-sniff';

const bytes = (...b: number[]) => Uint8Array.from([...b, ...new Array(16).fill(0)]).slice(0, 16);
const ascii = (s: string) => Uint8Array.from(Buffer.from(s.padEnd(16, '\0'), 'latin1'));

describe('file-sniff (magic bytes)', () => {
  it('PDF, PNG, JPEG, WebP aniqlanadi', () => {
    expect(sniffDocumentMime(ascii('%PDF-1.7\n'))).toBe('application/pdf');
    expect(sniffDocumentMime(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe(
      'image/png',
    );
    expect(sniffDocumentMime(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('image/jpeg');
    expect(sniffDocumentMime(ascii('RIFF\x10\0\0\0WEBPVP8 '))).toBe('image/webp');
  });

  it("noma'lum yoki soxta tarkib — null / mos emas", () => {
    expect(sniffDocumentMime(ascii('MZ\x90\0'))).toBeNull(); // exe
    expect(sniffDocumentMime(ascii('<html><script>'))).toBeNull();
    expect(sniffDocumentMime(ascii('RIFF\0\0\0\0WAVEfmt '))).toBeNull();
    expect(declaredMatchesContent('application/pdf', ascii('MZ\x90\0'))).toBe(false);
    expect(declaredMatchesContent('image/png', ascii('%PDF-1.4'))).toBe(false);
    expect(declaredMatchesContent('APPLICATION/PDF', ascii('%PDF-1.4'))).toBe(true);
    expect(declaredMatchesContent(null, ascii('%PDF-1.4'))).toBe(false);
  });
});
