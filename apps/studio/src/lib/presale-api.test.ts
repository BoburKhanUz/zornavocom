import { describe, expect, it } from 'vitest';
import { presaleSalesDashboardSchema, presaleStudioViewSchema } from '@zornavo/shared';
import { zonedParts, zonedToIso } from '@zornavo/panel-ui';
import { listenerWebOrigin, validatePresaleForm } from './presale-api';
import { mockPresaleApi } from './presale-mock';

const cfg = { priceMinUzs: 5_000, priceMaxUzs: 50_000, windowMinDays: 3, windowMaxDays: 30 };
const now = Date.parse('2026-12-24T10:00:00Z');
const day = 86_400_000;
const iso = (ms: number) => new Date(now + ms).toISOString();

describe('validatePresaleForm', () => {
  it("to'g'ri forma — xatosiz", () => {
    expect(
      validatePresaleForm(
        { priceUzs: 10_000, startsAt: iso(3_600_000), premiereAt: iso(7 * day), rights: true },
        cfg,
        now,
      ),
    ).toEqual([]);
  });
  it("narx oralig'i, oyna va huquq kafolati", () => {
    expect(
      validatePresaleForm(
        { priceUzs: 4_000, startsAt: iso(0), premiereAt: iso(7 * day), rights: true },
        cfg,
        now,
      ),
    ).toEqual(['price']);
    expect(
      validatePresaleForm(
        { priceUzs: 60_000, startsAt: iso(0), premiereAt: iso(7 * day), rights: true },
        cfg,
        now,
      ),
    ).toEqual(['price']);
    expect(
      validatePresaleForm(
        { priceUzs: 10_000, startsAt: iso(0), premiereAt: iso(2 * day), rights: true },
        cfg,
        now,
      ),
    ).toEqual(['window']);
    expect(
      validatePresaleForm(
        { priceUzs: 10_000, startsAt: iso(0), premiereAt: iso(31 * day), rights: true },
        cfg,
        now,
      ),
    ).toEqual(['window']);
    expect(
      validatePresaleForm(
        { priceUzs: 10_000, startsAt: iso(-day), premiereAt: iso(7 * day), rights: false },
        cfg,
        now,
      ),
    ).toEqual(['startsAt', 'rights']);
    expect(
      validatePresaleForm(
        { priceUzs: 10_000, startsAt: '', premiereAt: '', rights: true },
        cfg,
        now,
      ),
    ).toEqual(['startsAt', 'premiereAt']);
  });
});

describe('presale sanalari — platforma vaqti (Asia/Tashkent), brauzer mintaqasidan qatʼi nazar', () => {
  it('kiritilgan 19:00 saqlangach ham 19:00 koʻrinadi (00:00 emas)', () => {
    const v = zonedToIso('2026-12-31', '19:00');
    expect(v).toBe('2026-12-31T14:00:00.000Z');
    expect(zonedParts(v)).toEqual({ date: '2026-12-31', time: '19:00' });
    expect(zonedToIso('xato', '19:00')).toBe('');
  });
});

describe('listenerWebOrigin', () => {
  it('kabinet hostidan tinglovchi sayti', () => {
    expect(listenerWebOrigin('artist.zornavo.com')).toBe('https://zornavo.com');
    expect(listenerWebOrigin('leybl.zornavo.com')).toBe('https://zornavo.com');
    expect(listenerWebOrigin('artist.staging.zornavo.com')).toBe('https://staging.zornavo.com');
    expect(listenerWebOrigin('localhost:3001')).toBe('http://localhost:3000');
    expect(listenerWebOrigin('studio.example.org')).toBe('https://zornavo.com');
    // Boshqa domen 'zornavo.com' bilan tugasa ham bizniki emas.
    expect(listenerWebOrigin('evilzornavo.com')).toBe('https://zornavo.com');
  });
});

describe('presale mock', () => {
  it("kontraktga mos (studio ko'rinishi va dashboard)", async () => {
    const api = mockPresaleApi();
    const list = await api.artistList();
    expect(list.length).toBeGreaterThan(0);
    for (const p of list)
      expect(presaleStudioViewSchema.safeParse({ ...p, albumId: p.albumId }).success, p.id).toBe(
        true,
      );
    const live = list.find((p) => p.status === 'live')!;
    expect(presaleSalesDashboardSchema.safeParse(await api.dashboard(live.id)).success).toBe(true);
  });
  it("leybl tasdig'i va rad etish sababi", async () => {
    const api = mockPresaleApi();
    const pending = (await api.labelList()).find((p) => p.labelApproval === 'pending')!;
    expect((await api.labelDecide(pending.id, { decision: 'approve' })).labelApproval).toBe(
      'approved',
    );
    const other = (await api.labelList()).find((p) => p.labelApproval === 'pending')!;
    const r = await api.labelDecide(other.id, {
      decision: 'reject',
      reason: 'Shartnoma muddati tugagan',
    });
    expect(r).toMatchObject({
      labelApproval: 'rejected',
      status: 'rejected',
      editable: true,
      rejectionReason: 'Shartnoma muddati tugagan',
    });
  });
});

describe('presale narxi — inline xato va bloklash', async () => {
  const { presaleFormState, validatePresaleForm } = await import('./presale-api');
  const cfg = { priceMinUzs: 5000, priceMaxUzs: 50000, windowMinDays: 1, windowMaxDays: 30 };
  const now = Date.parse('2026-12-24T10:00:00Z');
  const form = (priceUzs: number) => ({
    priceUzs,
    startsAt: '2026-12-25T10:00:00Z',
    premiereAt: '2027-01-05T10:00:00Z',
    rights: true,
  });
  it.each([100, 60000])('narx %i — darhol koʻrinadi, saqlash/yuborish bloklanadi', (p) => {
    const st = presaleFormState(validatePresaleForm(form(p), cfg, now), {
      submitted: false,
      priceTouched: false,
      priceText: String(p),
    });
    expect(st.visible('price')).toBe(true);
    expect(st.blocked).toBe(true);
  });
  it('chegarada (5000 va 50000) — xato yoʻq', () => {
    for (const p of [5000, 50000])
      expect(
        presaleFormState(validatePresaleForm(form(p), cfg, now), {
          submitted: false,
          priceTouched: true,
          priceText: String(p),
        }).blocked,
      ).toBe(false);
  });
  it('boshqa xatolar (huquq belgisi) yuborishgacha koʻrinmaydi', () => {
    const errs = validatePresaleForm({ ...form(10000), rights: false }, cfg, now);
    expect(
      presaleFormState(errs, { submitted: false, priceTouched: true, priceText: '10000' }).visible(
        'rights',
      ),
    ).toBe(false);
    expect(
      presaleFormState(errs, { submitted: true, priceTouched: true, priceText: '10000' }).visible(
        'rights',
      ),
    ).toBe(true);
  });
});
