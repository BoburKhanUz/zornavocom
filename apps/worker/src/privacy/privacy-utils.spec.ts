import { Prisma } from '@prisma/client';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateRawSync, inflateSync } from 'node:zlib';
import PDFDocument from 'pdfkit';
import {
  markdownBlocks,
  maskPhone,
  pdfLockupLayout,
  renderContractPdf,
  SIG_BOX,
  signatureBoxLayout,
  splitHash,
} from './contract-pdf';
import { sanitize, toCsv, writeZip } from './export-format';

const FONTS = {
  regular: '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
  bold: '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
};

describe('eksport formati', () => {
  it('sanitize: maxfiy maydonlar olib tashlanadi, BigInt/Decimal/Date seriyalanadi', () => {
    const out = sanitize({
      id: 'u1',
      passwordHash: 'x',
      tokenHash: 'y',
      refreshToken: 'z',
      rawPayload: { card: '8600' },
      totpSecretEnc: 'e',
      amountMinor: 1500n,
      fx: new Prisma.Decimal('1.25'),
      at: new Date('2026-01-01T00:00:00Z'),
      nested: [{ codeHash: 'h', ok: true }],
    });
    expect(out).toEqual({
      id: 'u1',
      amountMinor: '1500',
      fx: '1.25',
      at: '2026-01-01T00:00:00.000Z',
      nested: [{ ok: true }],
    });
  });
  it('CSV: BOM, ustunlar birlashmasi, qochirish', () => {
    const csv = toCsv([
      { a: 1, b: 'x,y' },
      { a: 2, c: { k: 'v' } },
    ]);
    expect(csv.startsWith('\uFEFFa,b,c\r\n')).toBe(true);
    expect(csv).toContain('1,"x,y",\r\n');
    expect(csv).toContain('2,,"{""k"":""v""}"');
    expect(toCsv([])).toBe('');
  });
  it("zip arxiv yaratiladi va o'qiladi", async () => {
    const dir = await mkdtemp(join(tmpdir(), 'zip-'));
    try {
      const file = join(dir, 'a.zip');
      await writeZip(file, [
        { name: 'data.json', content: '{"ok":true}' },
        { name: 'csv/x.csv', content: 'a\r\n1\r\n' },
      ]);
      const buf = await readFile(file);
      expect(buf.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
      // birinchi lokal sarlavha: nom + (deflate) ma'lumot
      const nameLen = buf.readUInt16LE(26);
      const extraLen = buf.readUInt16LE(28);
      const compSize = buf.readUInt32LE(18);
      const method = buf.readUInt16LE(8);
      expect(buf.subarray(30, 30 + nameLen).toString()).toBe('data.json');
      const data = buf.subarray(30 + nameLen + extraLen, 30 + nameLen + extraLen + compSize);
      const text = method === 8 ? inflateRawSync(data).toString() : data.toString();
      if (compSize > 0) expect(text).toBe('{"ok":true}');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('shartnoma PDF', () => {
  it('markdown bloklari (HTML talqin qilinmaydi)', () => {
    expect(
      markdownBlocks(
        '# Sarlavha\n\nBirinchi **qalin** qator\ndavomi.\n\n- band 1\n2. band 2\n<script>x</script>',
      ),
    ).toEqual([
      { type: 'h', text: 'Sarlavha' },
      { type: 'p', text: 'Birinchi qalin qator davomi.' },
      { type: 'li', text: 'band 1' },
      { type: 'li', text: 'band 2' },
      { type: 'p', text: '<script>x</script>' },
    ]);
  });
  it('telefon niqoblanadi', () => {
    expect(maskPhone('+998901234567')).toBe('+99890***4567');
    expect(maskPhone(null)).toBeNull();
  });
  (existsSync(FONTS.regular) ? it : it.skip)(
    "PDF: o'zbek lotin va kirill matni, imzo bloki",
    async () => {
      const pdf = await renderContractPdf(
        {
          locale: 'uz-Cyrl',
          title: 'Тарқатиш шартномаси',
          version: 3,
          body: '# 1. Умумий қоидалар\n\nОʻзбекистон, Ғ ғ Қ қ Ҳ ҳ Ў ў. Gʻalaba, oʻzbek tili.\n\n- Биринчи банд',
          textSha256: 'a'.repeat(64),
          signatureId: '0190f0f0-0000-7000-8000-000000000001',
          signerName: 'Алишер Навоий',
          onBehalfOf: 'Sado Records',
          method: 'sms_otp',
          signedAt: new Date('2026-05-01T10:00:00Z'),
          ip: '203.0.113.7',
          signerPhoneMasked: '+99890***4567',
        },
        FONTS,
      );
      expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
      expect(pdf.length).toBeGreaterThan(5000);
      // Shrift ichiga joylangan (embedded TrueType subset)
      expect(pdf.toString('latin1')).toMatch(/FontFile2/);
      try {
        const text = execFileSync('pdftotext', ['-', '-'], { input: pdf }).toString();
        expect(text).toContain('Тарқатиш шартномаси');
        expect(text).toContain('Ғ ғ Қ қ Ҳ ҳ Ў ў');
        expect(text).toContain('+99890***4567');
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; // pdftotext o'rnatilmagan bo'lsa — faqat tuzilma tekshiriladi
      }
    },
  );
  it('PDF lockup o‘lchamlari: bosh harf 0.47 × belgi, oraliq 0.22 × belgi', () => {
    const L = pdfLockupLayout(26);
    expect(L.cap).toBeCloseTo(12.22, 2);
    expect(L.gap).toBeCloseTo(5.72, 2);
    expect(L.markW).toBeGreaterThan(25);
    expect(L.markW).toBeLessThan(27);
    expect(L.width).toBeGreaterThan(110);
    expect(L.width).toBeLessThan(115);
  });
  (existsSync(FONTS.regular) ? it : it.skip)(
    'PDF sarlavhasida vektor lockup: qora belgi + harflar, oltin ʻ (rastr emas)',
    async () => {
      const pdf = await renderContractPdf(
        {
          locale: 'en',
          title: 'Distribution agreement',
          version: 1,
          body: 'Body',
          textSha256: 'a'.repeat(64),
          signatureId: 'sig-1',
          signerName: 'N',
          onBehalfOf: null,
          method: 'checkbox',
          signedAt: new Date('2026-05-01T10:00:00Z'),
          ip: '::1',
          signerPhoneMasked: null,
        },
        FONTS,
      );
      const raw = pdf.toString('latin1');
      const streams: string[] = [];
      for (const m of raw.matchAll(/stream\r?\n/g)) {
        const start = m.index + m[0].length;
        const end = raw.indexOf('endstream', start);
        try {
          streams.push(inflateSync(pdf.subarray(start, end)).toString('latin1'));
        } catch {
          /* siqilmagan yoki shrift oqimi */
        }
      }
      const page1 = streams.filter((c) => /\bscn\b/.test(c)).join('\n');
      // #FACC15 → 0.98 0.8 0.08; #09090b → 0.035 0.035 0.043 (pdfkit: `/DeviceRGB cs … scn`)
      expect(page1).toMatch(/0\.98\d* 0\.8 0\.08\d* scn/);
      expect(page1).toMatch(/0\.035\d* 0\.035\d* 0\.043\d* scn/);
      expect(page1).toMatch(/f\*/); // even-odd to'ldirish (harf teshiklari: O, R, A)
      expect(raw).not.toMatch(/\/Subtype \/Image/);
    },
  );
  it("xesh 32 belgilik ikki qatorga bo'linadi", () => {
    const h = 'ab'.repeat(32);
    expect(splitHash(h)).toBe(`${h.slice(0, 32)}\n${h.slice(32)}`);
    expect(splitHash('short')).toBe('short');
  });
  const assertNoOverlap = (box: ReturnType<typeof signatureBoxLayout>) => {
    for (let i = 1; i < box.rows.length; i++)
      expect(box.rows[i].y).toBeGreaterThanOrEqual(box.rows[i - 1].y + box.rows[i - 1].height);
    const last = box.rows[box.rows.length - 1];
    expect(box.height).toBeGreaterThanOrEqual(last.y + last.height + SIG_BOX.padY);
  };
  it("imzo bloki: ko'p qatorli qiymat keyingi qatorni pastga suradi, blok o'sadi", () => {
    // Soxta o'lchagich: har qator 11 pt, matndagi `\n` soni bo'yicha.
    const measure = (t: string) => t.split('\n').length * 11;
    const one = signatureBoxLayout(
      [
        ['Signer', 'N'],
        ['Signature ID', 'sig'],
      ],
      467,
      measure,
    );
    const two = signatureBoxLayout(
      [
        ['Signer', 'N'],
        ['Text hash (SHA-256)', splitHash('a'.repeat(64))],
        ['Signature ID', 'sig'],
      ],
      467,
      measure,
    );
    assertNoOverlap(one);
    assertNoOverlap(two);
    expect(two.rows[1].height).toBe(22);
    expect(two.rows[2].y).toBe(two.rows[1].y + 22 + SIG_BOX.rowGap);
    expect(two.height - one.height).toBe(22 + SIG_BOX.rowGap);
  });
  (existsSync(FONTS.regular) ? it : it.skip)(
    'imzo bloki: haqiqiy shrift bilan 64 belgilik xesh "Imzo ID" qatoriga tushmaydi (barcha tillar)',
    () => {
      const doc = new PDFDocument({
        size: 'A4',
        margins: { top: 64, bottom: 64, left: 64, right: 64 },
      });
      doc.registerFont('R', FONTS.regular);
      doc.registerFont('B', FONTS.bold);
      const measure = (t: string, bold: boolean, width: number) =>
        doc
          .font(bold ? 'B' : 'R')
          .fontSize(SIG_BOX.fontSize)
          .heightOfString(t, { width });
      const w = doc.page.width - 128;
      const hex = '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08'; // sha256('test')
      for (const hash of [splitHash(hex), hex]) {
        const box = signatureBoxLayout(
          [
            ['Подтверждённый телефон', '+99890***4567'],
            ['Хеш текста (SHA-256)', hash],
            ['Идентификатор подписи', '0190f0f0-0000-7000-8000-000000000001'],
          ],
          w,
          measure,
        );
        assertNoOverlap(box);
        if (hash.includes('\n')) expect(box.rows[1].height).toBeGreaterThan(SIG_BOX.fontSize * 1.5); // ikki qator
      }
    },
  );
  it('shrift topilmasa — xato', async () => {
    await expect(
      renderContractPdf(
        {
          locale: 'en',
          title: 't',
          version: 1,
          body: 'b',
          textSha256: 'x',
          signatureId: 's',
          signerName: 'n',
          onBehalfOf: null,
          method: 'checkbox',
          signedAt: new Date(),
          ip: '::1',
          signerPhoneMasked: null,
        },
        { regular: '/nope.ttf', bold: '/nope.ttf' },
      ),
    ).rejects.toThrow(/shrift/);
  });
});
