import { isrcSchema } from '@zornavo/shared';

/** RFC 4180 uslubidagi CSV parser (qo'shtirnoq, qochirilgan "" va qator ichidagi vergul/yangi qatorlar). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === ',' || c === ';') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some((f) => f.trim() !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== '')) rows.push(row);
  return rows;
}

export const IMPORT_COLUMNS = [
  'release_title',
  'artist',
  'track_title',
  'isrc',
  'genre',
  'language',
  'explicit',
  'release_date',
  'audio_file',
  'cover_file',
] as const;
const REQUIRED = [
  'release_title',
  'artist',
  'track_title',
  'genre',
  'language',
  'audio_file',
] as const;
const AUDIO_EXT = /\.(wav|flac|mp3)$/i;
const IMAGE_EXT = /\.(jpe?g|png)$/i;

export interface ImportIssue {
  row: number;
  field: string;
  level: 'error' | 'warning';
  message: string;
}
export interface ImportReport {
  total: number;
  ok: number;
  warnings: number;
  errors: number;
  issues: ImportIssue[];
  missingColumns: string[];
}

/** Har bir qatorni tekshiradi. `row` — fayldagi qator raqami (sarlavha = 1). */
export function validateImport(rows: string[][], zipNames?: Set<string>): ImportReport {
  const [header = [], ...data] = rows;
  const cols = header.map((h) => h.trim().toLowerCase());
  const missingColumns = REQUIRED.filter((c) => !cols.includes(c));
  const issues: ImportIssue[] = [];
  const seenIsrc = new Map<string, number>();
  let ok = 0,
    warnings = 0,
    errors = 0;
  data.forEach((cells, i) => {
    const n = i + 2;
    const get = (c: string) => (cells[cols.indexOf(c)] ?? '').trim();
    const rowIssues: ImportIssue[] = [];
    for (const c of REQUIRED)
      if (cols.includes(c) && !get(c))
        rowIssues.push({ row: n, field: c, level: 'error', message: 'required' });
    const isrc = get('isrc');
    if (isrc) {
      if (!isrcSchema.safeParse(isrc).success)
        rowIssues.push({ row: n, field: 'isrc', level: 'error', message: 'isrc_format' });
      else if (seenIsrc.has(isrc))
        rowIssues.push({
          row: n,
          field: 'isrc',
          level: 'error',
          message: `isrc_duplicate:${seenIsrc.get(isrc)}`,
        });
      else seenIsrc.set(isrc, n);
    } else rowIssues.push({ row: n, field: 'isrc', level: 'warning', message: 'isrc_auto' });
    const ex = get('explicit').toLowerCase();
    if (ex && !['true', 'false', '1', '0', 'yes', 'no', 'ha', "yo'q"].includes(ex))
      rowIssues.push({ row: n, field: 'explicit', level: 'error', message: 'boolean' });
    const date = get('release_date');
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date))
      rowIssues.push({ row: n, field: 'release_date', level: 'error', message: 'date_format' });
    const audio = get('audio_file');
    if (audio && !AUDIO_EXT.test(audio))
      rowIssues.push({ row: n, field: 'audio_file', level: 'error', message: 'audio_ext' });
    else if (audio && zipNames && !zipNames.has(audio))
      rowIssues.push({ row: n, field: 'audio_file', level: 'error', message: 'not_in_zip' });
    const cover = get('cover_file');
    if (cover && !IMAGE_EXT.test(cover))
      rowIssues.push({ row: n, field: 'cover_file', level: 'error', message: 'image_ext' });
    if (!cover)
      rowIssues.push({ row: n, field: 'cover_file', level: 'warning', message: 'no_cover' });
    const hasErr = rowIssues.some((x) => x.level === 'error');
    if (hasErr) errors++;
    else if (rowIssues.length) warnings++;
    else ok++;
    issues.push(...rowIssues);
  });
  return { total: data.length, ok, warnings, errors, issues, missingColumns };
}

export const SAMPLE_CSV = [
  IMPORT_COLUMNS.join(','),
  'Yangi yil,Nurafshon,Yangi yil kechasi,UZ-ZRN-26-00101,Pop,uz,false,2026-12-30,yangi-yil.wav,cover.jpg',
  'Yangi yil,Nurafshon,"Qor yog\'adi, sekin",UZ-ZRN-26-00102,Pop,uz,false,2026-12-30,qor.wav,cover.jpg',
  'Bahor,Samo Band,Bahor keldi,,Rok,uz,no,2027-03-01,bahor.flac,',
  'Bahor,Samo Band,Ketma,UZ-ZRN-26-00102,Rok,uz,maybe,2027/03/01,ketma.ogg,bahor.png',
  'Ona,Shahzoda,Ona,UZ-ZRN-26-00103,Estrada,uz,false,2027-01-15,ona.wav,ona.jpg',
].join('\n');
