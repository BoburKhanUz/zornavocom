import { abPattern, matchPattern, NoopWatermarker } from './forensic-watermark';

describe('forensik suv belgisi (seam)', () => {
  it('A/B ketma-ketligi deterministik va foydalanuvchiga xos', () => {
    const a = abPattern('s3cret', 'user-a', 64);
    expect(a).toHaveLength(64);
    expect(abPattern('s3cret', 'user-a', 64)).toEqual(a);
    expect(abPattern('s3cret', 'user-b', 64)).not.toEqual(a);
    expect(abPattern('other', 'user-a', 64)).not.toEqual(a);
  });

  it("shovqinli (qisman yo'qolgan) yozuvdan foydalanuvchini topadi", () => {
    const users = Array.from({ length: 200 }, (_, i) => `user-${i}`);
    const observed: ('A' | 'B' | null)[] = abPattern('s3cret', 'user-137', 48).map((v, i) =>
      i % 7 === 0 ? null : v,
    );
    observed[3] = observed[3] === 'A' ? 'B' : 'A'; // bitta xato
    expect(matchPattern('s3cret', observed, users)).toEqual({ userId: 'user-137', mismatches: 1 });
  });

  it('V1: Noop — umumiy playlist', () => {
    const w = new NoopWatermarker();
    expect(w.enabled).toBe(false);
    expect(w.playlistKeyFor('u', 'hls/a/x/normal/index.m3u8')).toBe('hls/a/x/normal/index.m3u8');
  });
});
