import { describe, expect, it } from 'vitest';
import { isListSettling } from './query-state';

describe('isListSettling — reliz roʻyxati skeleton', () => {
  it('birinchi yuklash — skeleton', () =>
    expect(isListSettling({ isLoading: true, isFetching: true, isFetchedAfterMount: false })).toBe(
      true,
    ));
  it('keshdagi eski roʻyxat qayta yuklanmoqda — skeleton (tartib siljimasin)', () =>
    expect(isListSettling({ isLoading: false, isFetching: true, isFetchedAfterMount: false })).toBe(
      true,
    ));
  it('sahifada yangilangan maʼlumot — jadval', () =>
    expect(isListSettling({ isLoading: false, isFetching: false, isFetchedAfterMount: true })).toBe(
      false,
    ));
  it('keyingi fon yangilanishi (masalan oyna fokusi) — jadval qoladi', () =>
    expect(isListSettling({ isLoading: false, isFetching: true, isFetchedAfterMount: true })).toBe(
      false,
    ));
});
