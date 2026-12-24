import { describe, expect, it } from 'vitest';
import { createPlayingTitleSync } from './playing-title';

describe('createPlayingTitleSync', () => {
  it('ijro bo\'lmasa sarlavhaga tegmaydi', () => {
    const doc = { title: 'Albom — ZoʻrNavo' };
    const sync = createPlayingTitleSync(doc);
    sync(null);
    expect(doc.title).toBe('Albom — ZoʻrNavo');
  });

  it('to\'xtaganda joriy (navigatsiyadan keyingi) sahifa sarlavhasini qaytaradi', () => {
    const doc = { title: 'Bosh sahifa' };
    const sync = createPlayingTitleSync(doc);
    sync('Yomgʻir • Rayhon — ZoʻrNavo');
    expect(doc.title).toBe('Yomgʻir • Rayhon — ZoʻrNavo');
    doc.title = 'Qidiruv — ZoʻrNavo'; // Next.js navigatsiyasi
    sync('Yomgʻir • Rayhon — ZoʻrNavo');
    expect(doc.title).toBe('Yomgʻir • Rayhon — ZoʻrNavo');
    sync(null);
    expect(doc.title).toBe('Qidiruv — ZoʻrNavo');
  });

  it('pauza paytida navigatsiya qilingan sahifa sarlavhasini bosib ketmaydi', () => {
    const doc = { title: 'Bosh sahifa' };
    const sync = createPlayingTitleSync(doc);
    sync('T • A — ZoʻrNavo');
    sync(null);
    doc.title = 'Chartlar — ZoʻrNavo';
    sync(null);
    expect(doc.title).toBe('Chartlar — ZoʻrNavo');
  });
});
