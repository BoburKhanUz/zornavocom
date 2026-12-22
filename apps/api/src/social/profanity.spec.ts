import { checkProfanity } from './profanity';

describe('checkProfanity', () => {
  it('butun so\'z, registrsiz, kirill ham', () => {
    expect(checkProfanity('Bu YOMON gap', ['yomon']).matched).toEqual(['yomon']);
    expect(checkProfanity('yomonlik emas', ['yomon']).matched).toEqual([]);
    expect(checkProfanity('Ёмон гап', ['ёмон']).matched).toEqual(['ёмон']);
    expect(checkProfanity('salom', []).score).toBe(0);
  });
});
