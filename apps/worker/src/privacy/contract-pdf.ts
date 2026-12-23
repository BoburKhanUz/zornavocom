import PDFDocument from 'pdfkit';
import { existsSync } from 'node:fs';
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

const LABELS: Record<Locale, Record<'version' | 'signer' | 'onBehalf' | 'method' | 'signedAt' | 'ip' | 'phone' | 'hash' | 'id' | 'page', string>> = {
  'uz-Latn': { version: 'Versiya', signer: 'Imzolovchi', onBehalf: 'Nomidan', method: 'Imzolash usuli', signedAt: 'Imzolangan vaqt', ip: 'IP manzil', phone: 'Tasdiqlangan telefon', hash: 'Matn xeshi (SHA-256)', id: 'Imzo identifikatori', page: 'Sahifa' },
  'uz-Cyrl': { version: 'Версия', signer: 'Имзоловчи', onBehalf: 'Номидан', method: 'Имзолаш усули', signedAt: 'Имзоланган вақт', ip: 'IP манзил', phone: 'Тасдиқланган телефон', hash: 'Матн хеши (SHA-256)', id: 'Имзо идентификатори', page: 'Саҳифа' },
  ru: { version: 'Версия', signer: 'Подписант', onBehalf: 'От имени', method: 'Способ подписи', signedAt: 'Время подписи', ip: 'IP-адрес', phone: 'Подтверждённый телефон', hash: 'Хеш текста (SHA-256)', id: 'Идентификатор подписи', page: 'Страница' },
  en: { version: 'Version', signer: 'Signer', onBehalf: 'On behalf of', method: 'Signature method', signedAt: 'Signed at', ip: 'IP address', phone: 'Verified phone', hash: 'Text hash (SHA-256)', id: 'Signature ID', page: 'Page' },
};

/** Telefonni niqoblash: +998901234567 → +99890***4567. */
export const maskPhone = (p: string | null | undefined) => (p ? (p.length > 8 ? `${p.slice(0, 6)}***${p.slice(-4)}` : '***') : null);

/** Markdown → oddiy matn bloklari (sarlavha/paragraf/ro'yxat). HTML talqin qilinmaydi. */
export function markdownBlocks(md: string): { type: 'h' | 'p' | 'li'; text: string }[] {
  const blocks: { type: 'h' | 'p' | 'li'; text: string }[] = [];
  let para: string[] = [];
  const clean = (s: string) => s.replace(/\*\*(.+?)\*\*/g, '$1').replace(/[*_`]/g, '').replace(/\[(.+?)\]\((.+?)\)/g, '$1 ($2)').trim();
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

/**
 * Imzolangan shartnoma PDF (A4). Shrift — DejaVu Sans (lotin va kirill o'zbek harflari: Oʻ, gʻ, Ў, Қ, Ғ, Ҳ).
 * Oxirgi sahifada imzo ma'lumotlari bloki. Hujjat sanasi = imzo vaqti (qayta yaratilganda bir xil metadata).
 */
export async function renderContractPdf(input: ContractPdfInput, fonts: { regular: string; bold: string }): Promise<Buffer> {
  for (const f of [fonts.regular, fonts.bold]) if (!existsSync(f)) throw new Error(`shrift topilmadi: ${f}`);
  const L = LABELS[input.locale];
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 64, bottom: 64, left: 64, right: 64 },
    bufferPages: true,
    info: { Title: `${input.title} — v${input.version}`, Author: 'ZoʻrNavo', Producer: 'ZoʻrNavo', CreationDate: input.signedAt },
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

  doc.font('B').fontSize(18).text(input.title, { align: 'left' });
  doc.moveDown(0.3).font('R').fontSize(10).fillColor('#555555').text(`${L.version} ${input.version}`);
  doc.moveDown(1).fillColor('#000000');
  for (const b of markdownBlocks(input.body)) {
    if (b.type === 'h') doc.moveDown(0.5).font('B').fontSize(12).text(b.text).moveDown(0.2);
    else if (b.type === 'li') doc.font('R').fontSize(10.5).text(`•  ${b.text}`, { indent: 12, paragraphGap: 2 });
    else doc.font('R').fontSize(10.5).text(b.text, { align: 'justify', paragraphGap: 6 });
  }

  doc.moveDown(1.5);
  if (doc.y > doc.page.height - 260) doc.addPage();
  const rows: [string, string][] = [
    [L.signer, input.signerName],
    ...(input.onBehalfOf ? [[L.onBehalf, input.onBehalfOf] as [string, string]] : []),
    [L.method, input.method],
    [L.signedAt, `${input.signedAt.toISOString().replace('T', ' ').slice(0, 19)} UTC`],
    [L.ip, input.ip],
    ...(input.signerPhoneMasked ? [[L.phone, input.signerPhoneMasked] as [string, string]] : []),
    [L.hash, input.textSha256],
    [L.id, input.signatureId],
  ];
  const x = doc.page.margins.left;
  const w = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const top = doc.y;
  doc.rect(x, top, w, rows.length * 18 + 16).lineWidth(0.8).strokeColor('#999999').stroke();
  let y = top + 8;
  for (const [k, v] of rows) {
    doc.font('B').fontSize(9).fillColor('#333333').text(k, x + 10, y, { width: 150 });
    doc.font('R').fontSize(9).fillColor('#000000').text(v, x + 165, y, { width: w - 175 });
    y += 18;
  }

  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font('R').fontSize(8).fillColor('#777777').text(`ZoʻrNavo · ${input.signatureId} · ${L.page} ${i + 1}/${range.count}`, doc.page.margins.left, doc.page.height - 40, { width: w, align: 'center' });
    doc.page.margins.bottom = bottom;
  }
  doc.end();
  return done;
}
