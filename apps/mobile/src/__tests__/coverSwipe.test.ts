import { coverSlots, swipeTarget } from '@/components/player/coverSwipe';

describe("muqovani surish: qo'shni treklar", () => {
  it("navbat o'rtasida ikkala qo'shni, chetlarida bittasi", () => {
    expect(coverSlots(5, 2, false)).toEqual({ prev: 1, next: 3 });
    expect(coverSlots(5, 0, false)).toEqual({ prev: null, next: 1 });
    expect(coverSlots(5, 4, false)).toEqual({ prev: 3, next: null });
    expect(coverSlots(1, 0, false)).toEqual({ prev: null, next: null });
    expect(coverSlots(0, -1, true)).toEqual({ prev: null, next: null });
  });
  it('hammasini takrorlashda navbat aylanadi', () => {
    expect(coverSlots(5, 0, true)).toEqual({ prev: 4, next: 1 });
    expect(coverSlots(5, 4, true)).toEqual({ prev: 3, next: 0 });
  });
});

describe("muqovani surish: qo'yib yuborilganda", () => {
  const S = 320;
  it("chapga — keyingi, o'ngga — oldingi", () => {
    expect(swipeTarget(-120, 0, S, true, true)).toBe(1);
    expect(swipeTarget(120, 0, S, true, true)).toBe(-1);
  });
  it('qisqa sekin surish qaytadi, tez siltash yetarli', () => {
    expect(swipeTarget(-40, -100, S, true, true)).toBe(0);
    expect(swipeTarget(-40, -900, S, true, true)).toBe(1);
  });
  it("orqaga siltab qo'yilsa (fikridan qaytdi) o'tilmaydi", () => {
    expect(swipeTarget(-150, 900, S, true, true)).toBe(0);
  });
  it("yon tomonda trek bo'lmasa o'tilmaydi", () => {
    expect(swipeTarget(-200, -900, S, true, false)).toBe(0);
    expect(swipeTarget(200, 900, S, false, true)).toBe(0);
  });
});
