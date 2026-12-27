/** LRC tahlili: `[mm:ss.xx]matn` qatorlari → [{ t: ms, text }]. Metadata teglari ([ar:], [ti:] ...) o'tkazib yuboriladi. */
export interface LrcLine {
  t: number;
  text: string;
}

const TIME = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

export function parseLrc(src: string): LrcLine[] | null {
  const out: LrcLine[] = [];
  let bad = 0;
  for (const raw of src.replace(/\r/g, '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (/^\[[a-z]+:.*\]$/i.test(line) && !/^\[\d/.test(line)) continue; // [ar:..], [offset:..]
    const stamps: number[] = [];
    let m: RegExpExecArray | null;
    TIME.lastIndex = 0;
    let last = 0;
    while ((m = TIME.exec(line)) && m.index === last) {
      const frac = m[3] ? Number(m[3].padEnd(3, '0').slice(0, 3)) : 0;
      if (Number(m[2]) > 59) return null;
      stamps.push(Number(m[1]) * 60_000 + Number(m[2]) * 1000 + frac);
      last = TIME.lastIndex;
    }
    if (!stamps.length) {
      bad++;
      continue;
    }
    const text = line.slice(last).trim();
    for (const t of stamps) out.push({ t, text });
  }
  if (!out.length || bad > out.length) return null;
  return out.sort((a, b) => a.t - b.t);
}
