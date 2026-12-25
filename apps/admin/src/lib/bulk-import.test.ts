import { describe, expect, it } from 'vitest';
import { parseCsv, SAMPLE_CSV, validateImport } from './bulk-import';

describe('bulk import', () => {
  it('parses quoted fields with commas, escaped quotes and CRLF', () => {
    expect(parseCsv('a,b\r\n"x, y","he said ""hi"""\n\n')).toEqual([
      ['a', 'b'],
      ['x, y', 'he said "hi"'],
    ]);
  });
  it('validates the sample: ok rows, warnings and errors', () => {
    const r = validateImport(parseCsv(SAMPLE_CSV));
    expect(r.total).toBe(5);
    expect(r.missingColumns).toEqual([]);
    expect(r.ok).toBe(3);
    expect(r.warnings).toBe(1);
    expect(r.errors).toBe(1);
    const bad = r.issues.filter((i) => i.row === 5).map((i) => i.message);
    expect(bad).toEqual(
      expect.arrayContaining(['isrc_duplicate:3', 'boolean', 'date_format', 'audio_ext']),
    );
  });
  it('reports missing required columns and files absent from the ZIP', () => {
    const r = validateImport(parseCsv('artist,track_title\nX,Y'));
    expect(r.missingColumns).toContain('audio_file');
    const z = validateImport(parseCsv(SAMPLE_CSV), new Set(['yangi-yil.wav']));
    expect(z.issues.some((i) => i.row === 3 && i.message === 'not_in_zip')).toBe(true);
  });
});
