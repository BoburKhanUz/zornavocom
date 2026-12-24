import { describe, expect, it } from 'vitest';
import { presaleSalesDashboardSchema, presaleStudioViewSchema } from '@zornavo/shared';
import { fromLocalInput, listenerWebOrigin, toLocalInput, validatePresaleForm } from './presale-api';
import { mockPresaleApi } from './presale-mock';

const cfg = { priceMinUzs: 5_000, priceMaxUzs: 50_000, windowMinDays: 3, windowMaxDays: 30 };
const now = Date.parse('2026-12-24T10:00:00Z');
const day = 86_400_000;
const iso = (ms: number) => new Date(now + ms).toISOString();

describe('validatePresaleForm', () => {
  it('to\'g\'ri forma — xatosiz', () => {
    expect(validatePresaleForm({ priceUzs: 10_000, startsAt: iso(3_600_000), premiereAt: iso(7 * day), rights: true }, cfg, now)).toEqual([]);
  });
  it('narx oralig\'i, oyna va huquq kafolati', () => {
    expect(validatePresaleForm({ priceUzs: 4_000, startsAt: iso(0), premiereAt: iso(7 * day), rights: true }, cfg, now)).toEqual(['price']);
    expect(validatePresaleForm({ priceUzs: 60_000, startsAt: iso(0), premiereAt: iso(7 * day), rights: true }, cfg, now)).toEqual(['price']);
    expect(validatePresaleForm({ priceUzs: 10_000, startsAt: iso(0), premiereAt: iso(2 * day), rights: true }, cfg, now)).toEqual(['window']);
    expect(validatePresaleForm({ priceUzs: 10_000, startsAt: iso(0), premiereAt: iso(31 * day), rights: true }, cfg, now)).toEqual(['window']);
    expect(validatePresaleForm({ priceUzs: 10_000, startsAt: iso(-day), premiereAt: iso(7 * day), rights: false }, cfg, now)).toEqual(['startsAt', 'rights']);
    expect(validatePresaleForm({ priceUzs: 10_000, startsAt: '', premiereAt: '', rights: true }, cfg, now)).toEqual(['startsAt', 'premiereAt']);
  });
});

describe('datetime-local', () => {
  it('ISO ↔ mahalliy qiymat (daqiqa aniqligida)', () => {
    const v = '2026-12-31T20:30:00.000Z';
    expect(fromLocalInput(toLocalInput(v))).toBe(v);
    expect(fromLocalInput('xato')).toBe('');
  });
});

describe('listenerWebOrigin', () => {
  it('kabinet hostidan tinglovchi sayti', () => {
    expect(listenerWebOrigin('artist.zornavo.com')).toBe('https://zornavo.com');
    expect(listenerWebOrigin('leybl.zornavo.com')).toBe('https://zornavo.com');
    expect(listenerWebOrigin('artist.staging.zornavo.com')).toBe('https://staging.zornavo.com');
    expect(listenerWebOrigin('localhost:3001')).toBe('http://localhost:3000');
    expect(listenerWebOrigin('studio.example.org')).toBe('https://zornavo.com');
  });
});

describe('presale mock', () => {
  it('kontraktga mos (studio ko\'rinishi va dashboard)', async () => {
    const api = mockPresaleApi();
    const list = await api.artistList();
    expect(list.length).toBeGreaterThan(0);
    for (const p of list) expect(presaleStudioViewSchema.safeParse({ ...p, albumId: p.albumId }).success, p.id).toBe(true);
    const live = list.find((p) => p.status === 'live')!;
    expect(presaleSalesDashboardSchema.safeParse(await api.dashboard(live.id)).success).toBe(true);
  });
  it('leybl tasdig\'i va rad etish sababi', async () => {
    const api = mockPresaleApi();
    const pending = (await api.labelList()).find((p) => p.labelApproval === 'pending')!;
    expect((await api.labelDecide(pending.id, { decision: 'approve' })).labelApproval).toBe('approved');
    const other = (await api.labelList()).find((p) => p.labelApproval === 'pending')!;
    const r = await api.labelDecide(other.id, { decision: 'reject', reason: 'Shartnoma muddati tugagan' });
    expect(r).toMatchObject({ labelApproval: 'rejected', status: 'rejected', editable: true, rejectionReason: 'Shartnoma muddati tugagan' });
  });
});
