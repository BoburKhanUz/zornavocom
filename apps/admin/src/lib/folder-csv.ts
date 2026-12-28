import { IMPORT_COLUMNS, csvCell, type FileMap } from './bulk-import';

/** Papka tuzilishi: `Artist/Albom/01 - Trek.wav` yoki `Artist/Trek.wav` (har fayl — alohida singl). */
export type FolderLayout = 'albums' | 'singles';
export interface FolderDefaults {
  genre: string;
  language: string;
}
export interface FolderRow {
  artist: string;
  release: string;
  title: string;
  date: string;
  audio: string;
  cover: string;
}

const COVER_NAME = /^(cover|folder|front|artwork|muqova|обложка)/i;
const DISC = /^(cd|disc|disk|диск)[\s_-]*\d+$/i;
/** Papkadagi hamma fayl raqam bilan boshlansa — bu trek raqami; aks holda faqat aniq ko'rinishi (`01. `, `01 - `, disk bilan `1-01 `). */
const NUMBER_LOOSE = /^(\d{1,2}-)?\d{1,3}(\s*[-._)]\s*|\s+)(?=\S)/;
const NUMBER_STRICT = /^(\d{1,2}-\d{2}\s+|\d{1,3}(\s+-\s+|[.)]\s+))(?=\S)/;

const tidy = (s: string) => {
  const v = s.normalize('NFC').trim();
  return (v.includes(' ') ? v : v.replace(/_+/g, ' ')).replace(/\s+/g, ' ').trim();
};
const stem = (name: string) => name.replace(/\.[^.]+$/, '');

/** `2015 - Bahor`, `Bahor (2015)`, `Bahor [2015]` → nom va yil. Faqat yildan iborat nom (`1989`) o'zgarmaydi. */
export function releaseName(folder: string): { title: string; year: string } {
  const s = tidy(folder);
  const m =
    /^[([]?((?:19|20)\d{2})[)\]]?\s*[-–.]?\s+(?<t>\S.*)$/.exec(s) ??
    /^(?=.*[([]((?:19|20)\d{2})[)\]]$)(?<t>.*\S)\s*[([]\d{4}[)\]]$/.exec(s);
  return m ? { title: m.groups!.t!.replace(/^[-–.]\s*/, ''), year: m[1]! } : { title: s, year: '' };
}

interface Entry {
  /** Tanlangan papkaga nisbatan yo'l — CSV ga shu yoziladi. */
  path: string;
  dirs: string[];
  dir: string;
  name: string;
}
function entries(files: FileMap): Entry[] {
  return [...files.values()].map((f) => {
    const parts = (f.webkitRelativePath || f.name).normalize('NFC').split('/');
    const dirs = parts.slice(0, -1);
    return {
      path: parts.slice(parts.length > 1 ? 1 : 0).join('/'),
      dirs,
      dir: dirs.join('/'),
      name: parts.at(-1)!,
    };
  });
}

/** Tanlangan papkadan import qatorlari. Artisti aniqlanmagan fayl bo'sh artist bilan chiqadi — tekshiruv ko'rsatadi. */
export function rowsFromFolder(audio: FileMap, covers: FileMap, layout: FolderLayout): FolderRow[] {
  const images = new Map<string, Entry[]>();
  for (const c of entries(covers)) images.set(c.dir, [...(images.get(c.dir) ?? []), c]);
  const list = entries(audio).sort((a, b) =>
    a.path.localeCompare(b.path, undefined, { numeric: true, sensitivity: 'base' }),
  );
  const byDir = new Map<string, Entry[]>();
  for (const e of list) byDir.set(e.dir, [...(byDir.get(e.dir) ?? []), e]);

  const cover = (e: Entry, dirs: string[]): string => {
    const own = (images.get(e.dir) ?? []).find(
      (i) => stem(i.name).toLowerCase() === stem(e.name).toLowerCase(),
    );
    if (own) return own.path;
    for (const d of new Set([e.dir, dirs.join('/')])) {
      const all = images.get(d) ?? [];
      const hit = all.find((i) => COVER_NAME.test(i.name)) ?? (all.length === 1 ? all[0] : null);
      if (hit) return hit.path;
    }
    return '';
  };

  return list.map((e) => {
    const siblings = byDir.get(e.dir)!;
    const numbered =
      siblings.length > 1 && siblings.every((s) => NUMBER_LOOSE.test(stem(s.name).trim()));
    const dirs =
      layout === 'albums' && DISC.test(e.dirs.at(-1) ?? '') ? e.dirs.slice(0, -1) : e.dirs;
    const artist = tidy(dirs.at(layout === 'albums' ? -2 : -1) ?? '');
    let title = tidy(
      stem(e.name)
        .trim()
        .replace(numbered ? NUMBER_LOOSE : NUMBER_STRICT, ''),
    );
    // `Artist - Trek` → `Trek`
    const own = artist && `${artist.toLowerCase()} - `;
    if (own && title.toLowerCase().startsWith(own) && title.length > own.length)
      title = title.slice(own.length).trim();
    const rel = layout === 'albums' ? releaseName(dirs.at(-1) ?? '') : { title, year: '' };
    return {
      artist,
      release: rel.title,
      title,
      date: rel.year && `${rel.year}-01-01`,
      audio: e.path,
      cover: cover(e, dirs),
    };
  });
}

export function folderCsv(rows: FolderRow[], d: FolderDefaults): string {
  return [
    IMPORT_COLUMNS.join(','),
    ...rows.map((r) =>
      [r.release, r.artist, r.title, '', d.genre, d.language, 'false', r.date, r.audio, r.cover]
        .map(csvCell)
        .join(','),
    ),
  ].join('\n');
}
