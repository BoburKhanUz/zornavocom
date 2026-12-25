/**
 * "Erta tinglash" studio mock qatlami (faqat dev/demo build). Holat xotirada; sahifa yangilanganda tiklanadi.
 */
import type {
  PresaleLabelDecision,
  PresalePublicConfig,
  PresaleSalesDashboard,
  PresaleStudioView,
  PresaleUpdate,
  PresaleUpsert,
} from '@zornavo/shared';
import { mockDelay, mockError } from '@zornavo/panel-ui';
import { CATALOG, LABEL, LABEL_SHARQ, mid } from './mock-data';
import type { StudioPresaleApi } from './presale-api';

const CONFIG: PresalePublicConfig = {
  enabled: true,
  priceMinUzs: 5_000,
  priceMaxUzs: 50_000,
  priceDefaultUzs: 10_000,
  previewSeconds: 30,
  windowMinDays: 1,
  windowMaxDays: 30,
  commissionPercent: 15,
  premiumDiscountPercent: 0,
  channels: { ios: 'apple_iap', android_play: 'google_play', android_apk: 'local' },
};

const pid = (n: number) => `00000000-0000-4000-9100-${String(n).padStart(12, '0')}`;
const day = 86_400_000;
const at = (ms: number) => new Date(Date.now() + ms).toISOString();

function view(n: number, albumN: number, patch: Partial<PresaleStudioView>): PresaleStudioView {
  const r = CATALOG.find((x) => x.id === mid(albumN))!;
  return {
    id: pid(n),
    albumId: r.id,
    albumTitle: r.title,
    artistName: r.artistName,
    coverUrl: null,
    previewTrackId: null,
    priceUzs: 15_000,
    allowPayMore: true,
    startsAt: at(-2 * day),
    premiereAt: at(5 * day),
    status: 'draft',
    rightsWarrantyAccepted: true,
    labelApproval: r.labelId ? 'approved' : 'not_required',
    labelName:
      r.labelId === LABEL.id ? LABEL.name : r.labelId === LABEL_SHARQ.id ? LABEL_SHARQ.name : null,
    rejectionReason: null,
    cancelReason: null,
    previewReady: true,
    editable: false,
    submittedAt: at(-4 * day),
    decidedAt: at(-3 * day),
    createdAt: at(-5 * day),
    updatedAt: at(-3 * day),
    ...patch,
  };
}

let presales: PresaleStudioView[] | null = null;
function store(): PresaleStudioView[] {
  presales ??= [
    view(1, 3, { status: 'live', priceUzs: 15_000, premiereAt: at(7 * day + 5 * 3_600_000) }),
    view(2, 4, {
      status: 'pending_review',
      labelApproval: 'pending',
      priceUzs: 12_000,
      startsAt: at(day),
      premiereAt: at(10 * day),
      previewReady: false,
      decidedAt: null,
    }),
    view(3, 10, {
      status: 'pending_review',
      labelApproval: 'pending',
      priceUzs: 20_000,
      startsAt: at(2 * day),
      premiereAt: at(14 * day),
      decidedAt: null,
    }),
  ];
  return presales;
}

const DASHBOARD = (p: PresaleStudioView): PresaleSalesDashboard => {
  const sales = p.status === 'live' || p.status === 'ended' ? 1287 : 0;
  const gross = sales * p.priceUzs + 318 * p.priceUzs;
  const commission = Math.round(gross * 0.15);
  const storeFee = Math.round(gross * 0.06);
  return {
    presaleId: p.id,
    salesCount: sales,
    grossUzs: gross,
    commissionUzs: commission,
    storeFeeUzs: storeFee,
    netUzs: gross - commission - storeFee,
    refundedCount: sales ? 9 : 0,
    refundedUzs: sales ? 9 * p.priceUzs : 0,
    payMoreCount: sales ? 214 : 0,
    payMoreShare: sales ? 214 / sales : 0,
    avgCheckUzs: sales ? Math.round(gross / sales) : 0,
    previewListeners: sales ? 9_840 : 0,
    conversion: sales ? sales / 9_840 : null,
    reminderSubscribers: sales ? 2_310 : 0,
    payout: {
      heldUzs: gross - commission - storeFee,
      availableUzs: 0,
      paidUzs: 0,
      holdDays: 14,
      holdDaysApple: 76,
      holdDaysGoogle: 46,
      nextReleaseAt: sales ? at(21 * day) : null,
    },
    byProvider: sales
      ? [
          { provider: 'click', count: 512, grossUzs: 512 * p.priceUzs },
          { provider: 'payme', count: 401, grossUzs: 401 * p.priceUzs },
          { provider: 'app_store', count: 198, grossUzs: 198 * p.priceUzs },
          { provider: 'uzum', count: 104, grossUzs: 104 * p.priceUzs },
          { provider: 'google_play', count: 72, grossUzs: 72 * p.priceUzs },
        ]
      : [],
    topSupporters: sales
      ? [
          { supporterNumber: 1, displayName: 'D.', amountUzs: 45_000 },
          { supporterNumber: 7, displayName: 'J.', amountUzs: 45_000 },
          { supporterNumber: 23, displayName: 'M.', amountUzs: 30_000 },
        ]
      : [],
    daily: Array.from({ length: sales ? 6 : 0 }, (_, i) => ({
      date: new Date(Date.now() - (5 - i) * day).toISOString().slice(0, 10),
      count: [412, 268, 191, 143, 156, 117][i]!,
      grossUzs: [412, 268, 191, 143, 156, 117][i]! * p.priceUzs,
    })),
  };
};

export function mockPresaleApi(): StudioPresaleApi {
  const find = (id: string) => store().find((p) => p.id === id);
  const patch = (id: string, v: Partial<PresaleStudioView>) => {
    const p = find(id)!;
    Object.assign(p, v, { updatedAt: new Date().toISOString() });
    return mockDelay({ ...p });
  };
  return {
    config: () => mockDelay(CONFIG),
    byAlbum: (albumId) => mockDelay(store().find((p) => p.albumId === albumId) ?? null),
    create: (body: PresaleUpsert) => {
      if (store().some((p) => p.albumId === body.albumId))
        return mockError(409, 'PRESALE_EXISTS', 'exists');
      const r = CATALOG.find((x) => x.id === body.albumId);
      if (!r) return mockError(404, 'NOT_FOUND', 'not found');
      const p = view(store().length + 1, Number(r.id.slice(-3)), {
        status: 'draft',
        priceUzs: body.priceUzs,
        allowPayMore: body.allowPayMore,
        startsAt: body.startsAt,
        premiereAt: body.premiereAt,
        previewTrackId: body.previewTrackId ?? null,
        rightsWarrantyAccepted: body.rightsWarrantyAccepted,
        labelApproval: r.labelId ? 'pending' : 'not_required',
        previewReady: false,
        editable: true,
        submittedAt: null,
        decidedAt: null,
      });
      store().push(p);
      return mockDelay({ ...p });
    },
    update: (id, body: PresaleUpdate) => {
      const p = find(id);
      if (!p) return mockError(404, 'PRESALE_NOT_FOUND', 'not found');
      if (!p.editable) return mockError(409, 'PRESALE_NOT_EDITABLE', 'not editable');
      return patch(id, {
        ...body,
        previewTrackId: body.previewTrackId ?? p.previewTrackId,
        rightsWarrantyAccepted: body.rightsWarrantyAccepted ?? p.rightsWarrantyAccepted,
      });
    },
    submit: (id) => {
      const p = find(id);
      if (!p) return mockError(404, 'PRESALE_NOT_FOUND', 'not found');
      if (!p.rightsWarrantyAccepted) return mockError(400, 'PRESALE_RIGHTS_REQUIRED', 'rights');
      return patch(id, {
        status: 'pending_review',
        editable: false,
        submittedAt: new Date().toISOString(),
        rejectionReason: null,
      });
    },
    cancel: (id, reason) =>
      patch(id, { status: 'cancelled', cancelReason: reason, editable: false }),
    dashboard: (id) => {
      const p = find(id);
      return p ? mockDelay(DASHBOARD(p)) : mockError(404, 'PRESALE_NOT_FOUND', 'not found');
    },
    // Artist kabineti: faqat o'z relizlari (mock — Nurafshon); leybl navbati — leybl relizlari.
    artistList: () =>
      mockDelay(
        store()
          .filter((p) => p.artistName === 'Nurafshon')
          .map((p) => ({ ...p })),
      ),
    labelList: () =>
      mockDelay(
        store()
          .filter((p) => p.labelName)
          .map((p) => ({ ...p })),
      ),
    labelDecide: (id, body: PresaleLabelDecision) =>
      patch(
        id,
        body.decision === 'approve'
          ? { labelApproval: 'approved' }
          : {
              labelApproval: 'rejected',
              status: 'rejected',
              editable: true,
              rejectionReason: body.reason ?? null,
            },
      ),
  };
}
