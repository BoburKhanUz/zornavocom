/**
 * RN web'da Pressable `<button>`/`<a>` bo'lib chiqadi: Pressable ichida boshqa interaktiv element (IconButton,
 * Button, HeartButton, ...) bo'lsa brauzer "<button> cannot be a descendant of <button>" ogohlantirishini beradi va
 * ekran o'quvchilar uchun ham noto'g'ri (ACCEPTANCE-REPORT: TrackRow "More options"). Bu test manbani tekshiradi.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(__dirname, '..');
const INTERACTIVE =
  /<(PressableScale|Pressable|IconButton|HeartButton|PlayPauseButton|Button|TouchableOpacity|SheetRow|TrackRow)\b/g;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return n === '__tests__' || n === 'node_modules' ? [] : files(p);
    return p.endsWith('.tsx') ? [p] : [];
  });
}

/** `<Pressable…>` / `<PressableScale…>` ochiq teglari ichidagi interaktiv elementlar (o'z-o'zini yopuvchilar hisobga olinmaydi). */
export function nestedInteractive(src: string): { line: number; inner: string[] }[] {
  const out: { line: number; inner: string[] }[] = [];
  for (const m of src.matchAll(/<(PressableScale|Pressable)\b/g)) {
    let i = m.index! + m[0].length;
    let depth = 0;
    for (; i < src.length; i++) {
      const c = src[i];
      if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (c === '>' && depth === 0) break;
    }
    if (src[i - 1] === '/') continue;
    const close = src.indexOf(`</${m[1]}>`, i);
    const inner = [...src.slice(i, close).matchAll(INTERACTIVE)].map((x) => x[1]!);
    if (inner.length) out.push({ line: src.slice(0, m.index).split('\n').length, inner });
  }
  return out;
}

describe("interaktiv ichida interaktiv yo'q (RN web)", () => {
  it('detektor ishlaydi', () => {
    expect(
      nestedInteractive(
        '<PressableScale onPress={() => {}}>\n<Text/>\n<IconButton icon="x" />\n</PressableScale>',
      ),
    ).toEqual([{ line: 1, inner: ['IconButton'] }]);
    expect(nestedInteractive('<View><PressableScale style={s} /><IconButton /></View>')).toEqual(
      [],
    );
  });
  it('src/ komponentlari va ekranlari (ui/ primitivlaridan tashqari)', () => {
    const bad = files(ROOT)
      .filter((f) => !relative(ROOT, f).startsWith(join('components', 'ui')))
      .flatMap((f) =>
        nestedInteractive(readFileSync(f, 'utf8')).map(
          (h) => `${relative(ROOT, f)}:${h.line} ${h.inner.join(',')}`,
        ),
      );
    expect(bad).toEqual([]);
  });
});
