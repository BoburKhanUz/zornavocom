import { describe, expect, it, vi } from 'vitest';
import { contentApi } from './content-api';

/** Formada ko'rinadigan maydon serverga albatta yetib borsin (avval moslashtirgich ba'zilarini jimgina tashlardi). */
describe('content-api: tahrir maydonlari', () => {
  const setup = () => {
    const c = { patch: vi.fn(async () => ({})), post: vi.fn(async () => ({})) };
    return { c, api: contentApi(c as never) };
  };
  it.each([
    ['banners', { targetUrl: 'u', targetType: 'album', targetId: 'x', endsAt: null }],
    ['premieres', { targetType: 'video', targetId: 'x', locale: null, slot: 2 }],
    ['homeSections', { visible: false, config: { limit: 5 } }],
    ['labels', { name: 'A', inn: '305123456', status: 'active', verified: true }],
    ['genres', { slug: 'pop' }],
    ['pages', { slug: 'faq', status: 'draft' }],
  ])('%s', async (k, patch) => {
    const { c, api } = setup();
    await api.update(k, 'id1', patch);
    expect(c.patch).toHaveBeenCalledWith(expect.stringContaining('/id1'), patch);
  });
  it('premyera yaratishda roʻyxat ustunlari yuborilmaydi', async () => {
    const { c, api } = setup();
    await api.create('premieres', {
      id: '',
      title: 'T',
      artist: 'A',
      status: 'x',
      kind: 'premiere',
    });
    expect(c.post).toHaveBeenCalledWith('/admin/editorial/premieres', { kind: 'premiere' });
  });
});
