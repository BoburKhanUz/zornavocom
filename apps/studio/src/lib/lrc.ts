/**
 * LRC (sinxron qo'shiq matni) eksport va import.
 * Format: [mm:ss.xx]Qator matni. Metama'lumot teglari: [ti:], [ar:], [al:], [length:], [offset:].
 */
export interface LrcLine {
  /** Soniyalarda; null — hali vaqt belgilanmagan. */
  time: number | null;
  text: string;
}

export interface LrcMeta {
  title?: string;
  artist?: string;
  album?: string;
  lengthSec?: number;
  offsetMs?: number;
}

export function formatLrcTime(sec: number): string {
  const cs = Math.max(0, Math.round(sec * 100));
  const m = Math.floor(cs / 6000);
  const s = Math.floor((cs % 6000) / 100);
  const c = cs % 100;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}`;
}

function sanitize(text: string) {
  // Qator ichida [ ] teg sifatida talqin qilinmasligi uchun; boshqaruv belgilari olib tashlanadi
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u001f]/g, ' ').trim();
}

export function exportLrc(lines: LrcLine[], meta: LrcMeta = {}): string {
  const out: string[] = [];
  if (meta.title) out.push(`[ti:${sanitize(meta.title)}]`);
  if (meta.artist) out.push(`[ar:${sanitize(meta.artist)}]`);
  if (meta.album) out.push(`[al:${sanitize(meta.album)}]`);
  if (meta.lengthSec) out.push(`[length:${formatLrcTime(meta.lengthSec).slice(0, 5)}]`);
  if (meta.offsetMs) out.push(`[offset:${Math.round(meta.offsetMs)}]`);
  for (const l of lines) {
    if (l.time === null) continue;
    out.push(`[${formatLrcTime(l.time)}]${sanitize(l.text)}`);
  }
  return out.join('\n') + '\n';
}

const TIME_TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const META_TAG = /^\[(ti|ar|al|length|offset|by|re|ve):(.*)\]$/i;

export interface ParsedLrc {
  meta: LrcMeta;
  lines: { time: number; text: string }[];
  /** Tanilmagan qatorlar soni (xato haqida ogohlantirish uchun). */
  invalid: number;
}

export function parseLrc(input: string): ParsedLrc {
  const meta: LrcMeta = {};
  const lines: { time: number; text: string }[] = [];
  let invalid = 0;
  for (const raw of input.replace(/^\ufeff/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(META_TAG);
    if (m) {
      const [, key, value] = m;
      const v = value.trim();
      const k = key.toLowerCase();
      if (k === 'ti') meta.title = v;
      else if (k === 'ar') meta.artist = v;
      else if (k === 'al') meta.album = v;
      else if (k === 'offset') meta.offsetMs = Number(v) || 0;
      else if (k === 'length') {
        const [mm, ss] = v.split(':').map(Number);
        if (Number.isFinite(mm) && Number.isFinite(ss)) meta.lengthSec = mm * 60 + ss;
      }
      continue;
    }
    const times: number[] = [];
    let last = 0;
    TIME_TAG.lastIndex = 0;
    let tm: RegExpExecArray | null;
    while ((tm = TIME_TAG.exec(line)) && tm.index === last) {
      const frac = tm[3] ? Number(tm[3].padEnd(3, '0')) / 1000 : 0;
      times.push(Number(tm[1]) * 60 + Number(tm[2]) + frac);
      last = TIME_TAG.lastIndex;
    }
    if (!times.length) {
      invalid++;
      continue;
    }
    const text = line.slice(last).trim();
    const offset = (meta.offsetMs ?? 0) / 1000;
    for (const t of times) lines.push({ time: Math.max(0, +(t - offset).toFixed(3)), text });
  }
  lines.sort((a, b) => a.time - b.time);
  return { meta, lines, invalid };
}

/** Joriy vaqt uchun faol qator indeksi (-1 — hali boshlanmagan). */
export function activeLineIndex(lines: LrcLine[], time: number): number {
  let idx = -1;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].time;
    if (t !== null && t <= time) idx = i;
  }
  return idx;
}
