import { RELEASE_LANGUAGES, isrcSchema, type BulkImportReport } from '@zornavo/shared';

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
  /** Allaqachon yuklangan relizlarning qatorlari: tekshirilmaydi va qayta yuborilmaydi. */
  skipped: Set<number>;
}

const TRUE = ['true', '1', 'yes', 'ha'];
const FALSE = ['false', '0', 'no', "yo'q", 'yoʻq'];

/** Bitta qator (`row` — sarlavha = 1 deb hisoblangan raqam). */
export interface ImportRow {
  row: number;
  release: string;
  artist: string;
  title: string;
  isrc: string;
  genre: string;
  language: string;
  explicit: string;
  date: string;
  audio: string;
  cover: string;
}

export function importRows(rows: string[][]): ImportRow[] {
  const [header = [], ...data] = rows;
  const cols = header.map((h) => h.trim().toLowerCase());
  return data.map((cells, i) => {
    const get = (c: string) => (cells[cols.indexOf(c)] ?? '').trim();
    return {
      row: i + 2,
      release: get('release_title'),
      artist: get('artist'),
      title: get('track_title'),
      isrc: get('isrc'),
      genre: get('genre'),
      language: get('language').toLowerCase(),
      explicit: get('explicit').toLowerCase(),
      date: get('release_date'),
      audio: get('audio_file'),
      cover: get('cover_file'),
    };
  });
}

export interface ImportRelease {
  key: string;
  title: string;
  artist: string;
  cover: string;
  rows: ImportRow[];
}

/** Bir artistning bir xil nomli relizidagi qatorlar — bitta reliz. Muqova — birinchi to'ldirilgan `cover_file`. */
export function groupReleases(rows: ImportRow[]): ImportRelease[] {
  const map = new Map<string, ImportRelease>();
  for (const r of rows) {
    const key = `${r.artist.toLowerCase()}\u0000${r.release.toLowerCase()}`;
    const g = map.get(key) ?? { key, title: r.release, artist: r.artist, cover: '', rows: [] };
    g.cover ||= r.cover;
    g.rows.push(r);
    map.set(key, g);
  }
  return [...map.values()];
}

/** Fayl yo'li bir xil ko'rinishda: macOS harflari (NFC), `\\` → `/`, kichik harf, boshidagi `./` siz. */
export const fileKey = (path: string): string =>
  path
    .normalize('NFC')
    .replace(/\\/g, '/')
    .replace(/^(\.?\/)+/, '')
    .trim()
    .toLowerCase();

/** Tanlangan fayllar: kalit — papka ichidagi yo'l (yoki faqat nom). */
export type FileMap = Map<string, File>;
const pathOf = (f: File) => fileKey(f.webkitRelativePath || f.name);
/** Yangi fayllarni qo'shadi. Bir xil nomli boshqa fayl eskisini bosib ketmaydi: ikkalasi ham qoladi (`ambiguous_file`). */
export function addFiles(prev: FileMap, list: File[]): FileMap {
  const next = new Map(prev);
  for (const f of list) {
    const path = pathOf(f);
    let key = path;
    for (let n = 2; next.has(key); n++) {
      const old = next.get(key)!;
      if (old.size === f.size && old.lastModified === f.lastModified) break;
      key = `#${n}/${path}`;
    }
    next.set(key, f);
  }
  return next;
}

/** CSV dagi nom bo'yicha qidiruv: to'liq yo'l yoki yo'lning oxiri (`01.wav`, `Albom/01.wav`). */
export class FileIndex {
  private readonly byName = new Map<string, string[]>();
  constructor(private readonly keys: ReadonlySet<string>) {
    for (const k of keys) {
      const name = k.slice(k.lastIndexOf('/') + 1);
      this.byName.set(name, [...(this.byName.get(name) ?? []), k]);
    }
  }
  /** Topilgan kalit; bir nechtasi mos kelsa — `ambiguous`; yo'q bo'lsa — null. */
  find(name: string): { key: string } | 'ambiguous' | null {
    const want = fileKey(name);
    const all = (this.byName.get(want.slice(want.lastIndexOf('/') + 1)) ?? []).filter(
      (k) => k === want || k.endsWith(`/${want}`),
    );
    if (!all.length) return null;
    // Aniq yo'l ustun, lekin shu yo'lda ikki xil fayl (`#2/…`) bo'lsa — noaniq
    const rivals = this.keys.has(want) ? all.filter((k) => k === want || /^#\d+\//.test(k)) : all;
    return rivals.length === 1 ? { key: rivals[0]! } : 'ambiguous';
  }
}

/** Berilmasa — fayl borligi tekshirilmaydi. */
export interface ImportFiles {
  audio: FileIndex;
  cover: FileIndex;
}

/** CSV dagi fayl nomlarini topilgan faylning kalitiga almashtiradi (topilmagani o'zgarmaydi). */
export function resolveFiles(rows: ImportRow[], files: ImportFiles): ImportRow[] {
  const one = (ix: FileIndex, name: string) => {
    const hit = name ? ix.find(name) : null;
    return hit && hit !== 'ambiguous' ? hit.key : name;
  };
  return rows.map((r) => ({
    ...r,
    audio: one(files.audio, r.audio),
    cover: one(files.cover, r.cover),
  }));
}

/** Har bir qatorni tekshiradi. `row` — fayldagi qator raqami (sarlavha = 1). */
export function validateImport(rows: string[][], files?: ImportFiles): ImportReport {
  const cols = (rows[0] ?? []).map((h) => h.trim().toLowerCase());
  const missingColumns = REQUIRED.filter((c) => !cols.includes(c));
  const data = importRows(rows);
  const issues: ImportIssue[] = [];
  const seenIsrc = new Map<string, number>();
  const seenAudio = new Map<string, number>();
  for (const r of data) {
    const add = (field: string, message: string, level: ImportIssue['level'] = 'error') =>
      issues.push({ row: r.row, field, level, message });
    const value = {
      release_title: r.release,
      artist: r.artist,
      track_title: r.title,
      genre: r.genre,
      language: r.language,
      audio_file: r.audio,
    };
    for (const c of REQUIRED) if (cols.includes(c) && !value[c]) add(c, 'required');
    if (r.isrc) {
      const norm = r.isrc.replace(/[^a-z0-9]/gi, '').toUpperCase();
      if (!isrcSchema.safeParse(r.isrc).success) add('isrc', 'isrc_format');
      else if (seenIsrc.has(norm)) add('isrc', `isrc_duplicate:${seenIsrc.get(norm)}`);
      else seenIsrc.set(norm, r.row);
    } else add('isrc', 'isrc_auto', 'warning');
    if (r.language && !(RELEASE_LANGUAGES as readonly string[]).includes(r.language))
      add('language', 'language');
    if (r.explicit && ![...TRUE, ...FALSE].includes(r.explicit)) add('explicit', 'boolean');
    if (r.date && (!/^\d{4}-\d{2}-\d{2}$/.test(r.date) || Number.isNaN(Date.parse(r.date))))
      add('release_date', 'date_format');
    if (r.audio) {
      const hit = files?.audio.find(r.audio);
      const name = hit && hit !== 'ambiguous' ? hit.key : fileKey(r.audio);
      if (!AUDIO_EXT.test(name)) add('audio_file', 'audio_ext');
      else if (seenAudio.has(name)) add('audio_file', `audio_duplicate:${seenAudio.get(name)}`);
      else if (hit === 'ambiguous') add('audio_file', 'ambiguous_file');
      else if (files && !hit) add('audio_file', 'not_selected');
      if (!seenAudio.has(name)) seenAudio.set(name, r.row);
    }
    if (r.cover && !IMAGE_EXT.test(r.cover)) add('cover_file', 'image_ext');
    else if (r.cover && files) {
      const hit = files.cover.find(r.cover);
      if (hit === 'ambiguous') add('cover_file', 'ambiguous_file');
      else if (!hit) add('cover_file', 'not_selected');
    }
  }
  for (const g of groupReleases(data)) {
    // Muqovasiz reliz qabul qilinmaydi; bitta qatorda bo'lsa — butun relizga ishlatiladi.
    if (!g.cover)
      issues.push({
        row: g.rows[0]!.row,
        field: 'cover_file',
        level: 'error',
        message: 'cover_required',
      });
    else
      for (const r of g.rows)
        if (!r.cover)
          issues.push({ row: r.row, field: 'cover_file', level: 'warning', message: 'no_cover' });
  }
  return summarize(data.length, issues, missingColumns);
}

function summarize(
  total: number,
  all: ImportIssue[],
  missingColumns: string[],
  skipped: Set<number> = new Set(),
): ImportReport {
  const issues = all.filter((i) => !skipped.has(i.row));
  const bad = new Set(issues.filter((i) => i.level === 'error').map((i) => i.row));
  const warn = new Set(issues.map((i) => i.row).filter((r) => !bad.has(r)));
  return {
    total,
    ok: total - bad.size - warn.size - skipped.size,
    warnings: warn.size,
    errors: bad.size,
    issues: [...issues].sort((a, b) => a.row - b.row),
    missingColumns,
    skipped,
  };
}

/** Server tekshiruvi topgan, klient bilmaydigan xatolar: janr katalogda yo'q, ISRC band, bir nomli bir nechta artist. */
const SERVER_ISSUE: Record<string, string> = {
  genre: 'genre_unknown',
  isrc: 'isrc_taken',
  artist: 'artist_ambiguous',
};
export function mergeServerReport(local: ImportReport, server: BulkImportReport): ImportReport {
  const known = new Set(
    local.issues.filter((i) => i.level === 'error').map((i) => `${i.row}:${i.field}`),
  );
  const extra: ImportIssue[] = [];
  for (const r of server.rows)
    for (const e of r.errors) {
      const f = e.split(':')[0]!.trim();
      const field = f === 'title' ? 'track_title' : f === 'album' ? 'release_title' : f;
      const id = `${r.row}:${field}`;
      if (known.has(id)) continue;
      known.add(id);
      extra.push({
        row: r.row,
        field,
        level: 'error',
        message: SERVER_ISSUE[field] ?? 'server_rejected',
      });
    }
  const skipped = new Set(server.rows.filter((r) => r.existingReleaseId).map((r) => r.row));
  return summarize(local.total, [...local.issues, ...extra], local.missingColumns, skipped);
}

/** O'lchami mos kelmagan muqovalar (`bad` — fayl nomlari, kichik harfda) shu relizga xato bo'lib yoziladi. */
export function withCoverIssues(
  rep: ImportReport,
  rows: ImportRow[],
  bad: Set<string>,
): ImportReport {
  const extra = rows
    .filter((r) => bad.has(r.cover.toLowerCase()))
    .map((r) => ({
      row: r.row,
      field: 'cover_file',
      level: 'error' as const,
      message: 'cover_size',
    }));
  return summarize(rep.total, [...rep.issues, ...extra], rep.missingColumns, rep.skipped);
}

/** Import qilinadigan relizlar: bitta qatorida xato bo'lsa ham reliz butunlay qoldiriladi (yarim albom chiqmaydi). */
export function importableReleases(rows: ImportRow[], report: ImportReport): ImportRelease[] {
  const bad = new Set(report.issues.filter((i) => i.level === 'error').map((i) => i.row));
  return groupReleases(rows).filter(
    (g) => !g.rows.some((r) => bad.has(r.row) || report.skipped.has(r.row)),
  );
}

export const isExplicit = (r: ImportRow): boolean => TRUE.includes(r.explicit);

export const csvCell = (v: string) => (/[",;\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
/** Serverga yuboriladigan CSV: ajratgich va true/false bir xil ko'rinishda, qator raqamlari o'zgarmaydi. */
export function toServerCsv(rows: ImportRow[]): string {
  return [
    IMPORT_CSV_HEADER,
    ...rows.map((r) =>
      [
        r.title,
        r.artist,
        r.release,
        r.isrc,
        r.genre,
        r.language,
        TRUE.includes(r.explicit) ? 'true' : FALSE.includes(r.explicit) ? 'false' : r.explicit,
        r.date,
        r.audio,
        r.cover,
      ]
        .map(csvCell)
        .join(','),
    ),
  ].join('\n');
}
const IMPORT_CSV_HEADER =
  'title,artist,album,isrc,genre,language,explicit,release_date,audio_file,cover_file';

export const SAMPLE_CSV = [
  IMPORT_COLUMNS.join(','),
  'Yangi yil,Nurafshon,Yangi yil kechasi,UZ-ZRN-26-00101,Pop,uz,false,2026-12-30,yangi-yil.wav,cover.jpg',
  'Yangi yil,Nurafshon,"Qor yog\'adi, sekin",UZ-ZRN-26-00102,Pop,uz,false,2026-12-30,qor.wav,cover.jpg',
  'Bahor,Samo Band,Bahor keldi,,Rok,uz,no,2027-03-01,bahor.flac,',
  'Bahor,Samo Band,Ketma,UZ-ZRN-26-00102,Rok,uz,maybe,2027/03/01,ketma.ogg,bahor.png',
  'Ona,Shahzoda,Ona,UZ-ZRN-26-00103,Estrada,uz,false,2027-01-15,ona.wav,ona.jpg',
].join('\n');
