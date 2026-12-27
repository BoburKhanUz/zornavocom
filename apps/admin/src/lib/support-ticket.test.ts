import { describe, expect, it } from 'vitest';
import { attachmentError, ticketLabel } from './support-ticket';

describe('support-ticket', () => {
  it('ilova turi va hajmini tekshiradi', () => {
    expect(attachmentError({ type: 'image/png', size: 1000 })).toBeNull();
    expect(attachmentError({ type: 'application/pdf', size: 10 * 1024 * 1024 })).toBeNull();
    expect(attachmentError({ type: 'text/html', size: 10 })).toBe('fileType');
    expect(attachmentError({ type: 'image/png', size: 10 * 1024 * 1024 + 1 })).toBe('fileSize');
    expect(attachmentError({ type: 'image/png', size: 0 })).toBe('fileSize');
  });
  it('raqam bo‘lsa raqamni, aks holda ID oxirini ko‘rsatadi', () => {
    expect(ticketLabel({ id: 'abc', number: 1024 })).toBe('#1024');
    expect(ticketLabel({ id: '0193-aaaa-bbbbcc', number: null })).toBe('#bbbbcc');
  });
});
