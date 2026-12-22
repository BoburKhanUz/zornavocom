import { readFileSync } from 'node:fs';
import { chartWindow } from './charts';
import { csvCell, ensurePartitionsSqlPath, parseEnsureStatements, partitionMonth } from './partitions';
import { folderOf } from './retention';
import { utcDay } from './stats';

describe('stats/charts davrlari', () => {
  it('utcDay', () => {
    expect(utcDay('2026-03-05')).toEqual({ day: '2026-03-05', start: new Date('2026-03-05T00:00:00Z'), end: new Date('2026-03-06T00:00:00Z') });
    expect(() => utcDay('nope')).toThrow();
    const y = utcDay();
    expect(y.end.getTime() - y.start.getTime()).toBe(86400_000);
    expect(y.end.getTime()).toBeLessThanOrEqual(Date.now());
  });
  it('kunlik / haftalik (dushanba–yakshanba, tugallangan hafta) / oylik', () => {
    expect(chartWindow('daily', '2026-03-05')).toEqual({ start: '2026-03-05', end: '2026-03-05', prevStart: '2026-03-04' });
    // 2026-03-08 — yakshanba: shu hafta tugagan
    expect(chartWindow('weekly', '2026-03-08')).toEqual({ start: '2026-03-02', end: '2026-03-08', prevStart: '2026-02-23' });
    // 2026-03-04 — chorshanba: oldingi to'liq hafta
    expect(chartWindow('weekly', '2026-03-04')).toEqual({ start: '2026-02-23', end: '2026-03-01', prevStart: '2026-02-16' });
    expect(chartWindow('monthly', '2026-02-28')).toEqual({ start: '2026-02-01', end: '2026-02-28', prevStart: '2026-01-01' });
  });
});

describe('partitsiyalar', () => {
  it('ensure-partitions.sql — yagona manba, oldinga oylar soni almashtiriladi', () => {
    const sql = readFileSync(ensurePartitionsSqlPath(), 'utf8');
    const stmts = parseEnsureStatements(sql, 12);
    expect(stmts.length).toBeGreaterThanOrEqual(1);
    const ensure = stmts.filter((s) => /zv_ensure_monthly_partitions/.test(s));
    expect(ensure.length).toBeGreaterThanOrEqual(1);
    for (const s of ensure) expect(s).toMatch(/,\s*12\s*\)$/);
  });
  it('parseEnsureStatements izohlarni tashlaydi', () => {
    expect(parseEnsureStatements("-- izoh\nSELECT zv_ensure_monthly_partitions('play_events', 1, 3);\n", 12)).toEqual(["SELECT zv_ensure_monthly_partitions('play_events', 1, 12)"]);
  });
  it('partitionMonth', () => {
    expect(partitionMonth('play_events_2025_11', 'play_events')).toEqual(new Date('2025-11-01T00:00:00Z'));
    expect(partitionMonth('play_events_default', 'play_events')).toBeNull();
    expect(partitionMonth('ad_clicks_2025_11', 'play_events')).toBeNull();
  });
  it('csvCell', () => {
    expect(csvCell(null)).toBe('');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell(new Date('2026-01-01T00:00:00Z'))).toBe('2026-01-01T00:00:00.000Z');
    expect(csvCell({ a: 1 })).toBe('"{""a"":1}"');
  });
});

describe('retention', () => {
  it('HLS papkasi', () => expect(folderOf('hls/a/x/1/high/index.m3u8')).toBe('hls/a/x/1/high/'));
});
