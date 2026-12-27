import PDFDocument from 'pdfkit';
import { existsSync } from 'node:fs';
import { brand, colors } from '@zornavo/brand';
import { zornavoMark } from '@zornavo/brand/logo-mark';
import { zornavoWordmark } from '@zornavo/brand/logo-wordmark';
import type { Locale } from '@zornavo/shared';

export interface ContractPdfInput {
  locale: Locale;
  title: string;
  version: number;
  body: string;
  textSha256: string;
  signatureId: string;
  signerName: string;
  onBehalfOf: string | null;
  method: string;
  signedAt: Date;
  ip: string;
  signerPhoneMasked: string | null;
}

const LABELS: Record<
  Locale,
  Record<
    | 'version'
    | 'signer'
    | 'onBehalf'
    | 'method'
    | 'signedAt'
    | 'ip'
    | 'phone'
    | 'hash'
    | 'id'
    | 'page',
    string
  >
> = {
  'uz-Latn': {
    version: 'Versiya',
    signer: 'Imzolovchi',
    onBehalf: 'Nomidan',
    method: 'Imzolash usuli',
    signedAt: 'Imzolangan vaqt',
    ip: 'IP manzil',
    phone: 'Tasdiqlangan telefon',
    hash: 'Matn xeshi (SHA-256)',
    id: 'Imzo identifikatori',
    page: 'Sahifa',
  },
  'uz-Cyrl': {
    version: 'Версия',
    signer: 'Имзоловчи',
    onBehalf: 'Номидан',
    method: 'Имзолаш усули',
    signedAt: 'Имзоланган вақт',
    ip: 'IP манзил',
    phone: 'Тасдиқланган телефон',
    hash: 'Матн хеши (SHA-256)',
    id: 'Имзо идентификатори',
    page: 'Саҳифа',
  },
  ru: {
    version: 'Версия',
    signer: 'Подписант',
    onBehalf: 'От имени',
    method: 'Способ подписи',
    signedAt: 'Время подписи',
    ip: 'IP-адрес',
    phone: 'Подтверждённый телефон',
    hash: 'Хеш текста (SHA-256)',
    id: 'Идентификатор подписи',
    page: 'Страница',
  },
  en: {
    version: 'Version',
    signer: 'Signer',
    onBehalf: 'On behalf of',
    method: 'Signature method',
    signedAt: 'Signed at',
    ip: 'IP address',
    phone: 'Verified phone',
    hash: 'Text hash (SHA-256)',
    id: 'Signature ID',
    page: 'Page',
  },
};

/** Telefonni niqoblash: +998901234567 → +99890***4567. */
export const maskPhone = (p: string | null | undefined) =>
  p ? (p.length > 8 ? `${p.slice(0, 6)}***${p.slice(-4)}` : '***') : null;

/** Markdown → oddiy matn bloklari (sarlavha/paragraf/ro'yxat). HTML talqin qilinmaydi. */
export function markdownBlocks(md: string): { type: 'h' | 'p' | 'li'; text: string }[] {
  const blocks: { type: 'h' | 'p' | 'li'; text: string }[] = [];
  let para: string[] = [];
  const clean = (s: string) =>
    s
      .replace(/\*\*(.+?)\*\*/g, '$1')
      .replace(/[*_`]/g, '')
      .replace(/\[(.+?)\]\((.+?)\)/g, '$1 ($2)')
      .trim();
  const flush = () => {
    if (para.length) blocks.push({ type: 'p', text: clean(para.join(' ')) });
    para = [];
  };
  for (const raw of md.replace(/\r\n/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line) {
      flush();
      continue;
    }
    const h = /^#{1,6}\s+(.*)$/.exec(line);
    const li = /^(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (h) {
      flush();
      blocks.push({ type: 'h', text: clean(h[1]) });
    } else if (li) {
      flush();
      blocks.push({ type: 'li', text: clean(li[1]) });
    } else para.push(line);
  }
  flush();
  return blocks;
}

/** Gorizontal lockup qoidalari (`build-logo-assets.py`: H_CAP, H_GAP) — bosh harf 0.47 × belgi, oraliq 0.22 × belgi. */
const LOCKUP_CAP = 0.47;
const LOCKUP_GAP = 0.22;

/** Belgi siluetining chegarasi (kadr birligida; yo'l faqat absolyut M/L/C/Z koordinatalaridan iborat). */
const MARK_BBOX = (() => {
  const v = (zornavoMark.flat.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  const xs = v.filter((_, i) => i % 2 === 0);
  const ys = v.filter((_, i) => i % 2 === 1);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
})();

/** Lockup o'lchamlari (pt): belgi (ko'rinadigan qismi) balandligi `markH`. */
export function pdfLockupLayout(markH: number) {
  const k = markH / (MARK_BBOX.y1 - MARK_BBOX.y0);
  const cap = LOCKUP_CAP * markH;
  const s = cap / (zornavoWordmark.baseline - zornavoWordmark.capTop);
  const gap = LOCKUP_GAP * markH;
  const markW = (MARK_BBOX.x1 - MARK_BBOX.x0) * k;
  return { k, s, gap, markW, cap, width: markW + gap + zornavoWordmark.width * s, height: markH };
}

/**
 * Sarlavhadagi brend lockupi — vektor (`@zornavo/brand/logo-mark` + `logo-wordmark`), oq qog'oz uchun:
 * belgi — bir rangli qora siluet (`flat`, oq lenta yorug' fonda ko'rinmaydi), harflar `#09090b`, `ʻ` — doim oltin.
 * Shakllar o'zgartirilmaydi. (x, y) — chap yuqori burchak; qaytaradi — lockup balandligi.
 */
export function drawPdfLockup(doc: PDFKit.PDFDocument, x: number, y: number, markH = 26): number {
  const L = pdfLockupLayout(markH);
  const ink = colors.bg.primary; // #09090b
  doc
    .save()
    .translate(x - MARK_BBOX.x0 * L.k, y - MARK_BBOX.y0 * L.k)
    .scale(L.k)
    .path(zornavoMark.flat)
    .fill(ink, 'even-odd')
    .restore();
  const wx = x + L.markW + L.gap;
  const wy = y + markH / 2 - L.cap / 2 - zornavoWordmark.capTop * L.s;
  doc.save().translate(wx, wy).scale(L.s);
  doc.path(zornavoWordmark.letters).fill(ink, 'even-odd');
  doc.path(zornavoWordmark.bar).fill(zornavoWordmark.barColor);
  doc.restore();
  return markH;
}

/** Imzo bloki o'lchamlari (pt). */
export const SIG_BOX = {
  fontSize: 9,
  padX: 10,
  padY: 8,
  labelWidth: 150,
  gapX: 5,
  rowGap: 6,
  minRowHeight: 12,
} as const;

/** Uzun xesh (SHA-256 = 64 belgi) — 32 belgilik qatorlarga bo'linadi: o'rash pdfkit'ning tasodifiy joyida emas, doim bir xil. */
export function splitHash(hash: string, chunk = 32): string {
  return hash.length <= chunk
    ? hash
    : (hash.match(new RegExp(`.{1,${chunk}}`, 'g')) ?? [hash]).join('\n');
}

export interface SignatureBoxLayout {
  /** Blok ichidagi qatorlar: `y` — blok yuqorisidan masofa, `height` — o'lchangan balandlik. */
  rows: { label: string; value: string; y: number; height: number }[];
  height: number;
  labelWidth: number;
  valueX: number;
  valueWidth: number;
}

/**
 * Imzo bloki joylashuvi (sof funksiya). Har qator balandligi = max(yorliq, qiymat) o'lchangan balandligi, keyingi qator
 * shundan keyin boshlanadi — uzun qiymat o'ralsa qatorlar ustma-ust tushmaydi, blok balandligi tarkibga qarab o'sadi.
 * `measure(text, bold, width)` — pdfkit `heightOfString` (testda soxta o'lchagich).
 */
export function signatureBoxLayout(
  rows: [string, string][],
  boxWidth: number,
  measure: (text: string, bold: boolean, width: number) => number,
): SignatureBoxLayout {
  const labelWidth = SIG_BOX.labelWidth;
  const valueX = SIG_BOX.padX + labelWidth + SIG_BOX.gapX;
  const valueWidth = boxWidth - valueX - SIG_BOX.padX;
  let y = SIG_BOX.padY;
  const out: SignatureBoxLayout['rows'] = [];
  rows.forEach(([label, value], i) => {
    const height = Math.max(
      SIG_BOX.minRowHeight,
      measure(label, true, labelWidth),
      measure(value, false, valueWidth),
    );
    out.push({ label, value, y, height });
    y += height + (i < rows.length - 1 ? SIG_BOX.rowGap : 0);
  });
  return { rows: out, height: y + SIG_BOX.padY, labelWidth, valueX, valueWidth };
}

/**
 * Imzolangan shartnoma PDF (A4). Shrift — DejaVu Sans (lotin va kirill o'zbek harflari: Oʻ, gʻ, Ў, Қ, Ғ, Ҳ).
 * Oxirgi sahifada imzo ma'lumotlari bloki. Hujjat sanasi = imzo vaqti (qayta yaratilganda bir xil metadata).
 */
export async function renderContractPdf(
  input: ContractPdfInput,
  fonts: { regular: string; bold: string },
): Promise<Buffer> {
  for (const f of [fonts.regular, fonts.bold])
    if (!existsSync(f)) throw new Error(`shrift topilmadi: ${f}`);
  const L = LABELS[input.locale];
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 64, bottom: 64, left: 64, right: 64 },
    bufferPages: true,
    info: {
      Title: `${input.title} — v${input.version}`,
      Author: brand.name,
      Producer: brand.name,
      CreationDate: input.signedAt,
    },
    lang: input.locale,
  });
  doc.registerFont('R', fonts.regular);
  doc.registerFont('B', fonts.bold);
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((res, rej) => {
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => res(Buffer.concat(chunks)));
    doc.on('error', rej);
  });

  // Sarlavha: brend lockupi + ingichka chiziq, so'ng hujjat nomi.
  const left = doc.page.margins.left;
  const right = doc.page.width - doc.page.margins.right;
  const headTop = doc.page.margins.top;
  const lockH = drawPdfLockup(doc, left, headTop);
  doc
    .moveTo(left, headTop + lockH + 14)
    .lineTo(right, headTop + lockH + 14)
    .lineWidth(0.6)
    .strokeColor('#dddddd')
    .stroke();
  doc.x = left;
  doc.y = headTop + lockH + 30;
  doc.font('B').fontSize(18).fillColor('#000000').text(input.title, { align: 'left' });
  doc
    .moveDown(0.3)
    .font('R')
    .fontSize(10)
    .fillColor('#555555')
    .text(`${L.version} ${input.version}`);
  doc.moveDown(1).fillColor('#000000');
  for (const b of markdownBlocks(input.body)) {
    if (b.type === 'h') doc.moveDown(0.5).font('B').fontSize(12).text(b.text).moveDown(0.2);
    else if (b.type === 'li')
      doc.font('R').fontSize(10.5).text(`•  ${b.text}`, { indent: 12, paragraphGap: 2 });
    else doc.font('R').fontSize(10.5).text(b.text, { align: 'justify', paragraphGap: 6 });
  }

  doc.moveDown(1.5);
  const rows: [string, string][] = [
    [L.signer, input.signerName],
    ...(input.onBehalfOf ? [[L.onBehalf, input.onBehalfOf] as [string, string]] : []),
    [L.method, input.method],
    [L.signedAt, `${input.signedAt.toISOString().replace('T', ' ').slice(0, 19)} UTC`],
    [L.ip, input.ip],
    ...(input.signerPhoneMasked ? [[L.phone, input.signerPhoneMasked] as [string, string]] : []),
    [L.hash, splitHash(input.textSha256)],
    [L.id, input.signatureId],
  ];
  const x = doc.page.margins.left;
  const w = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  // Har qator balandligi o'lchanadi (uzun qiymat — xesh, uzun ism — o'ralsa keyingi qator pastga suriladi).
  const measure = (text: string, bold: boolean, width: number) =>
    doc
      .font(bold ? 'B' : 'R')
      .fontSize(SIG_BOX.fontSize)
      .heightOfString(text, { width });
  const box = signatureBoxLayout(rows, w, measure);
  if (doc.y + box.height > doc.page.height - doc.page.margins.bottom) doc.addPage();
  const top = doc.y;
  doc.rect(x, top, w, box.height).lineWidth(0.8).strokeColor('#999999').stroke();
  for (const r of box.rows) {
    doc
      .font('B')
      .fontSize(SIG_BOX.fontSize)
      .fillColor('#333333')
      .text(r.label, x + SIG_BOX.padX, top + r.y, { width: box.labelWidth });
    doc
      .font('R')
      .fontSize(SIG_BOX.fontSize)
      .fillColor('#000000')
      .text(r.value, x + box.valueX, top + r.y, { width: box.valueWidth });
  }
  doc.x = x;
  doc.y = top + box.height;

  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc
      .font('R')
      .fontSize(8)
      .fillColor('#777777')
      .text(
        `${brand.name} · ${input.signatureId} · ${L.page} ${i + 1}/${range.count}`,
        doc.page.margins.left,
        doc.page.height - 40,
        { width: w, align: 'center' },
      );
    doc.page.margins.bottom = bottom;
  }
  doc.end();
  return done;
}
