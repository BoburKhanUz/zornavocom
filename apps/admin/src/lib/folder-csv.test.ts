import { describe, expect, it } from 'vitest';
import {
  FileIndex,
  addFiles,
  importRows,
  importableReleases,
  parseCsv,
  validateImport,
} from './bulk-import';
import { folderCsv, releaseName, rowsFromFolder } from './folder-csv';

const files = (...paths: string[]) =>
  addFiles(
    new Map(),
    paths.map((p) => {
      const f = new File([p], p.split('/').pop()!);
      Object.defineProperty(f, 'webkitRelativePath', { value: p });
      return f;
    }),
  );
const brief = (r: ReturnType<typeof rowsFromFolder>) =>
  r.map((x) => [x.artist, x.release, x.title, x.date, x.cover]);

describe('papkadan jadval', () => {
  it("Artist/Albom/trek: raqamlar olinadi, tartib raqam bo'yicha, muqova va yil topiladi", () => {
    const audio = files(
      'Arxiv/Samo/2015 - Bahor/10 Oxiri.wav',
      'Arxiv/Samo/2015 - Bahor/2. Samo - Ketma.wav',
      'Arxiv/Samo/2015 - Bahor/01-Kel.flac',
      'Arxiv/Nur/Ikki (2020)/CD1/1-01 Bir.mp3',
      'Arxiv/Nur/Ikki (2020)/CD2/1-01 Uch.mp3',
    );
    const covers = files(
      'Arxiv/Samo/2015 - Bahor/orqa.jpg',
      'Arxiv/Samo/2015 - Bahor/Cover.jpg',
      'Arxiv/Nur/Ikki (2020)/rasm.png',
    );
    const rows = rowsFromFolder(audio, covers, 'albums');
    expect(brief(rows)).toEqual([
      ['Nur', 'Ikki', 'Bir', '2020-01-01', 'Nur/Ikki (2020)/rasm.png'],
      ['Nur', 'Ikki', 'Uch', '2020-01-01', 'Nur/Ikki (2020)/rasm.png'],
      ['Samo', 'Bahor', 'Kel', '2015-01-01', 'Samo/2015 - Bahor/Cover.jpg'],
      ['Samo', 'Bahor', 'Ketma', '2015-01-01', 'Samo/2015 - Bahor/Cover.jpg'],
      ['Samo', 'Bahor', 'Oxiri', '2015-01-01', 'Samo/2015 - Bahor/Cover.jpg'],
    ]);
  });
  it("raqam bilan boshlanadigan qo'shiq nomi buzilmaydi", () => {
    const rows = rowsFromFolder(
      files('X/A/B/7 qavat.wav', 'X/A/B/Yurak.wav', 'X/A/C/03. 12 oy.wav'),
      new Map(),
      'albums',
    );
    expect(rows.map((r) => r.title)).toEqual(['7 qavat', 'Yurak', '12 oy']);
    expect(releaseName('1989')).toEqual({ title: '1989', year: '' });
  });
  it("Artist/trek: har fayl alohida singl, muqova — o'z nomidagi rasm", () => {
    const rows = rowsFromFolder(
      files('X/Samo/Samo - Bahor.wav', 'X/Samo/Yoz_keldi.wav', 'yakka.wav'),
      files('X/Samo/Samo - Bahor.jpg', 'X/Samo/cover.png'),
      'singles',
    );
    expect(brief(rows)).toEqual([
      ['Samo', 'Bahor', 'Bahor', '', 'Samo/Samo - Bahor.jpg'],
      ['Samo', 'Yoz keldi', 'Yoz keldi', '', 'Samo/cover.png'],
      ['', 'yakka', 'yakka', '', ''],
    ]);
  });
  it("tuzilgan CSV shu fayllar bilan tekshiruvdan o'tadi (vergul, qo'shtirnoq, bir xil nom)", () => {
    const audio = files('X/A, B/Bir "1"/01 - Kel; ket.wav', 'X/A, B/Ikki/01 - Kel; ket.wav');
    const covers = files('X/A, B/Bir "1"/c.jpg', 'X/A, B/Ikki/c.jpg');
    const raw = parseCsv(
      folderCsv(rowsFromFolder(audio, covers, 'albums'), { genre: 'Pop', language: 'uz' }),
    );
    const rep = validateImport(raw, {
      audio: new FileIndex(new Set(audio.keys())),
      cover: new FileIndex(new Set(covers.keys())),
    });
    expect(rep.issues.filter((i) => i.level === 'error')).toEqual([]);
    expect(importableReleases(importRows(raw), rep).map((g) => [g.artist, g.title])).toEqual([
      ['A, B', 'Bir "1"'],
      ['A, B', 'Ikki'],
    ]);
  });
});
