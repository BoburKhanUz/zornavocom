import { publicMediaUrl } from './media-url';

describe('publicMediaUrl', () => {
  it('tayyor rasm CDN havolasiga aylanadi', () => {
    expect(publicMediaUrl('https://cdn.x/', 'img/a/1/display.jpg')).toBe(
      'https://cdn.x/img/a/1/display.jpg',
    );
  });
  it("hali qayta ishlanmagan yuklama uchun havola yo'q (CDN'da 404 bo'lardi)", () => {
    expect(publicMediaUrl('https://cdn.x', 'u/user/asset/avatar.jpg')).toBeNull();
    expect(publicMediaUrl('https://cdn.x', 'studio/avatar/user/asset/a.jpg')).toBeNull();
    expect(publicMediaUrl('https://cdn.x', null)).toBeNull();
  });
});
