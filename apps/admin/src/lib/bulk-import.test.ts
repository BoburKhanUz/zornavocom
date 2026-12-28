import { describe, expect, it } from 'vitest';
import type { BulkImportReport } from '@zornavo/shared';
import {
  groupReleases,
  importRows,
  importableReleases,
  mergeServerReport,
  parseCsv,
  SAMPLE_CSV,
  toServerCsv,
  validateImport,
  withCoverIssues,
} from './bulk-import';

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
  it('reports missing required columns and files that were not selected', () => {
    const r = validateImport(parseCsv('artist,track_title\nX,Y'));
    expect(r.missingColumns).toContain('audio_file');
    const z = validateImport(parseCsv(SAMPLE_CSV), {
      audio: new Set(['yangi-yil.wav']),
      cover: new Set(),
    });
    expect(z.issues.some((i) => i.row === 3 && i.message === 'not_selected')).toBe(true);
    expect(z.issues.some((i) => i.row === 2 && i.field === 'audio_file')).toBe(false);
  });
  it('a release without any cover is an error, repeated audio too', () => {
    const r = validateImport(
      parseCsv(
        'release_title,artist,track_title,genre,language,audio_file\nA,X,1,Pop,uz,a.wav\nA,X,2,Pop,xx,A.WAV',
      ),
    );
    expect(r.issues.map((i) => i.message)).toEqual(
      expect.arrayContaining(['cover_required', 'audio_duplicate:2', 'language']),
    );
  });
  it('groups rows into releases and skips a release with any bad row', () => {
    const raw = parseCsv(SAMPLE_CSV);
    const rows = importRows(raw);
    expect(groupReleases(rows).map((g) => [g.title, g.cover, g.rows.length])).toEqual([
      ['Yangi yil', 'cover.jpg', 2],
      ['Bahor', 'bahor.png', 2],
      ['Ona', 'ona.jpg', 1],
    ]);
    const rep = validateImport(raw);
    expect(importableReleases(rows, rep).map((g) => g.title)).toEqual(['Yangi yil', 'Ona']);
    // Server janrni topmasa — reliz ham qoldiriladi
    const merged = mergeServerReport(rep, {
      rows: [{ row: 6, status: 'failed', errors: ['genre: "Estrada" topilmadi'], entityId: null }],
    } as unknown as BulkImportReport);
    expect(merged.issues.find((i) => i.row === 6)?.message).toBe('genre_unknown');
    expect(importableReleases(rows, merged).map((g) => g.title)).toEqual(['Yangi yil']);
    const small = withCoverIssues(rep, rows, new Set(['cover.jpg']));
    expect(importableReleases(rows, small).map((g) => g.title)).toEqual(['Ona']);
  });
  it('server CSV keeps row numbers, quotes values and normalises booleans', () => {
    const rows = importRows(parseCsv(SAMPLE_CSV.replace(/,no,/, ',ha,')));
    const lines = toServerCsv(rows).split('\n');
    expect(lines).toHaveLength(6);
    expect(lines[2]).toContain('"Qor yog\'adi, sekin"');
    expect(lines[3]).toContain(',true,');
  });
});
