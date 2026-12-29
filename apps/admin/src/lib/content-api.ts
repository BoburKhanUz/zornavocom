/**
 * Kontent, muharrirlik, foydalanuvchilar, hamkorlar va ishonch bo'limlari uchun haqiqiy API moslashtirgichi.
 * Admin UI umumiy `list/update/create/remove/action` chaqiruvlarini ishlatadi — bu yerda ular aniq REST
 * endpointlariga (`/admin/moderation`, `/admin/catalog`, `/admin/editorial`, `/admin/users`, ...) aylantiriladi.
 * Mock rejim bu faylni ishlatmaydi.
 */
import type { createApiClient } from '@zornavo/panel-ui';

type Client = ReturnType<typeof createApiClient>;

/** GET /admin/users/:id/view-as/:sid javobi. */
export interface ViewAsData {
  readOnly: true;
  expiresAt: string;
  profile: { displayName: string; locale: string; createdAt: string; premiumUntil: string | null };
  library: {
    likedTracks: number;
    followedArtists: number;
    playlists: { id: string; title: string; trackCount: number; visibility: string }[];
  };
  recentlyPlayed: { trackId: string; title: string; at: string }[];
}
type Obj = Record<string, unknown>;

/** Resurs kaliti → ro'yxat yo'li. Bu yerda bo'lmagan kalitlar umumiy `/admin/<key>` ga ketadi. */
export const CONTENT_PATHS: Record<string, string> = {
  users: '/admin/users',
  moderation: '/admin/moderation/items',
  catalogArtists: '/admin/catalog/artists',
  albums: '/admin/catalog/albums',
  tracks: '/admin/catalog/tracks',
  genres: '/admin/catalog/genres',
  history: '/admin/catalog/history',
  duplicates: '/admin/catalog/duplicates',
  homeSections: '/admin/editorial/home-sections',
  banners: '/admin/editorial/banners',
  playlists: '/admin/editorial/playlists',
  premieres: '/admin/editorial/premieres',
  pages: '/admin/editorial/pages',
  translations: '/admin/editorial/translations',
  applications: '/admin/partners/applications',
  claims: '/admin/partners/claims',
  labels: '/admin/partners/labels',
  contractTemplates: '/admin/contracts/templates',
  signatures: '/admin/contracts/signatures',
  tickets: '/admin/support/tickets',
  privacy: '/admin/privacy/requests',
  fraud: '/admin/trust/fraud-flags',
  takedowns: '/admin/trust/takedowns',
};

const pick = (o: Obj, keys: readonly string[]) =>
  Object.fromEntries(Object.entries(o).filter(([k, v]) => keys.includes(k) && v !== undefined));
const enc = encodeURIComponent;
const PREMIERE_FIELDS = [
  'kind',
  'targetType',
  'targetId',
  'startsAt',
  'endsAt',
  'slot',
  'locale',
] as const;

/** Qo'llab-quvvatlash UI holati → DB holati. */
const TICKET_STATUS: Record<string, string> = {
  open: 'open',
  pending: 'pending_user',
  resolved: 'resolved',
  closed: 'closed',
};
/** Admin UI rollari → API rollari (`label_owner` = leybl a'zosi, `moderator` = xodim). */
const ROLE_MAP: Record<string, string> = {
  listener: 'listener',
  artist: 'artist',
  label_owner: 'label_member',
  label_member: 'label_member',
  moderator: 'staff',
  staff: 'staff',
};

export function isContentResource(k: string): boolean {
  return k in CONTENT_PATHS;
}

export function contentApi(c: Client) {
  const path = (k: string) => CONTENT_PATHS[k]!;

  async function update(k: string, id: string, patch: Obj): Promise<unknown> {
    const base = `${path(k)}/${enc(id)}`;
    switch (k) {
      case 'users':
        // Ban/rol amallari alohida endpointlarda (action/requestApproval); bu yerda faqat yangi holat o'qiladi.
        return c.get(base);
      case 'catalogArtists':
        return c.patch(
          base,
          pick(patch, [
            'name',
            'slug',
            'bio',
            'verified',
            'ai',
            'autoApprove',
            'isClaimable',
            'status',
          ]),
        );
      case 'albums':
        return c.patch(
          base,
          pick(patch, [
            'title',
            'slug',
            'type',
            'explicit',
            'upc',
            'releaseAt',
            'genreId',
            'status',
            'takedownReason',
          ]),
        );
      case 'tracks':
        return c.patch(
          base,
          pick(patch, [
            'title',
            'slug',
            'version',
            'isrc',
            'explicit',
            'ai',
            'genreId',
            'commentsEnabled',
            'status',
            'takedownReason',
          ]),
        );
      case 'genres':
        return c.patch(base, pick(patch, ['slug', 'names', 'active']));
      case 'homeSections':
        return c.patch(
          base,
          pick(patch, ['type', 'title', 'locales', 'visible', 'startsAt', 'endsAt', 'config']),
        );
      case 'banners':
        return c.patch(
          base,
          pick(patch, [
            'title',
            'imageAssetId',
            'targetUrl',
            'targetType',
            'targetId',
            'startsAt',
            'endsAt',
            'locales',
            'active',
          ]),
        );
      case 'playlists':
        return c.patch(
          base,
          pick(patch, ['name', 'description', 'trackIds', 'status', 'publishAt']),
        );
      case 'premieres':
        return c.patch(base, pick(patch, PREMIERE_FIELDS));
      case 'pages':
        return c.patch(base, pick(patch, ['slug', 'title', 'body', 'status']));
      case 'translations':
        return c.patch(base, pick(patch, ['uz-Latn', 'uz-Cyrl', 'ru', 'en']));
      case 'tickets': {
        // UI butun `messages` massivini yuboradi: oxirgi agent xabari — yangi javob.
        const msgs = Array.isArray(patch.messages) ? (patch.messages as Obj[]) : null;
        const last = msgs?.[msgs.length - 1];
        if (last && last.from === 'agent' && typeof last.body === 'string')
          return c.post(`${base}/replies`, { body: last.body });
        const body = pick(
          { ...patch, status: patch.status ? TICKET_STATUS[String(patch.status)] : undefined },
          ['status', 'priority'],
        );
        return Object.keys(body).length ? c.patch(base, body) : c.get(base);
      }
      case 'applications':
      case 'claims': {
        const s = String(patch.status ?? '');
        const decision =
          s === 'approved'
            ? 'approve'
            : s === 'rejected'
              ? 'reject'
              : s === 'needs_changes'
                ? 'needs_changes'
                : null;
        if (!decision) throw new Error('UNSUPPORTED_STATUS');
        return c.post(`${base}/decision`, {
          decision,
          ...(patch.note
            ? { note: patch.note }
            : decision !== 'approve'
              ? { note: 'Admin panel' }
              : {}),
        });
      }
      case 'labels':
        return c.patch(base, pick(patch, ['name', 'inn', 'status', 'verified', 'autoApprove']));
      case 'fraud': {
        const s = String(patch.status ?? '');
        const decision =
          s === 'excluded'
            ? 'exclude'
            : s === 'dismissed'
              ? 'dismiss'
              : s === 'open'
                ? 'reopen'
                : null;
        if (!decision) throw new Error('UNSUPPORTED_STATUS');
        return c.post(`${base}/decision`, { decision });
      }
      case 'privacy': {
        const s = String(patch.status ?? '');
        const decision =
          s === 'in_progress'
            ? 'start'
            : s === 'completed'
              ? 'complete'
              : s === 'rejected'
                ? 'reject'
                : null;
        if (!decision) throw new Error('UNSUPPORTED_STATUS');
        return c.post(`${base}/decision`, {
          decision,
          ...(patch.note
            ? { note: patch.note }
            : decision === 'reject'
              ? { note: 'Admin panel' }
              : {}),
        });
      }
      case 'takedowns': {
        const s = String(patch.status ?? '');
        const action =
          s === 'content_hidden'
            ? 'hide'
            : s === 'upheld'
              ? 'uphold'
              : s === 'rejected'
                ? 'reject'
                : s === 'disputed'
                  ? 'counter_notice'
                  : null;
        if (!action) throw new Error('UNSUPPORTED_STATUS');
        // Yashirilgan kontentni qaytarish 202 + to'rt ko'z so'rovi qaytaradi (boshqa xodim tasdiqlaydi).
        return c.post(`/admin/trust/takedowns/${enc(id)}/actions`, {
          action,
          ...(patch.note ? { note: patch.note } : {}),
          ...(patch.statement ? { statement: patch.statement } : {}),
        });
      }
      case 'contractTemplates': {
        // Yangi versiya: qoralama saqlanadi va darhol chop etiladi (chop etilgan versiya o'zgarmaydi).
        const draft = await c.post<{ id: string }>(`/admin/contracts/templates/${enc(id)}/draft`, {
          // Barcha tillar yuboriladi (avval faqat uz-Latn ketardi — ru/en/uz-Cyrl matnlari yangi versiyada yo'qolardi).
          texts: contractTexts(patch),
          changelog: String(patch.changes ?? ''),
        });
        await c.post(`/admin/contracts/versions/${enc(draft.id)}/publish`, {});
        const all = await c.get<Obj[]>(path(k));
        return all.find((t) => t.id === id);
      }
      default:
        return c.patch(base, patch);
    }
  }

  async function create(k: string, row: Obj): Promise<unknown> {
    switch (k) {
      case 'genres':
        return c.post(path(k), pick(row, ['slug', 'names', 'active']));
      case 'playlists':
        return c.post(
          path(k),
          pick(row, ['name', 'description', 'trackIds', 'status', 'publishAt']),
        );
      case 'homeSections':
        return c.post(
          path(k),
          pick(row, ['type', 'title', 'locales', 'visible', 'startsAt', 'endsAt', 'config']),
        );
      case 'banners':
        return c.post(
          path(k),
          pick(row, [
            'title',
            'imageAssetId',
            'targetUrl',
            'targetType',
            'targetId',
            'startsAt',
            'endsAt',
            'locales',
            'active',
          ]),
        );
      case 'premieres':
        // Ro'yxat uchungi maydonlar (title, artist, status) serverda hisoblanadi — yuborilmaydi.
        return c.post(path(k), pick(row, PREMIERE_FIELDS));
      case 'pages':
        return c.post(path(k), pick(row, ['slug', 'title', 'body', 'status']));
      default: {
        const { id: _id, ...rest } = row;
        return c.post(path(k), rest);
      }
    }
  }

  /** Domen amallari → aniq endpointlar. Qaytarilgan `null` — bu modul amalni tanimaydi. */
  async function action(name: string, p: Obj): Promise<{ ok: true } | null> {
    const target = typeof p.target === 'string' ? enc(p.target) : '';
    switch (name) {
      case 'moderation.decide':
        await c.post(
          '/admin/moderation/decisions',
          pick(p, ['itemIds', 'decision', 'reason', 'note', 'isrcResolution']),
        );
        break;
      case 'catalog.revert':
        await c.post(`/admin/catalog/history/${target}/revert`, {});
        break;
      case 'duplicates.dismiss':
        await c.post(`/admin/catalog/duplicates/${target}/dismiss`, {});
        break;
      case 'duplicates.merge':
        await c.post(`/admin/catalog/duplicates/${target}/merge`, {
          primary: p.primary === 'b' ? 'b' : 'a',
        });
        break;
      case 'users.ban':
        await c.post(`/admin/users/${target}/ban`, {
          reason: String(p.reason ?? 'other'),
          days: Number(p.days ?? 0),
          ...(p.note ? { note: p.note } : {}),
        });
        break;
      case 'users.unban':
        await c.post(`/admin/users/${target}/unban`, { reason: String(p.reason ?? 'admin panel') });
        break;
      case 'users.revokeSessions':
        await c.post(`/admin/users/${target}/revoke-sessions`, {});
        break;
      case 'users.impersonate':
        // View-as sessiyasi ko'rish sahifasida ochiladi (viewAs) — u yerda audit va muddat API'da.
        break;
      case 'home.publish':
        await c.post('/admin/editorial/home/publish', { locale: p.target, order: p.order });
        break;
      default:
        return null;
    }
    return { ok: true };
  }

  /** To'rt ko'z so'rovi: UI to'lovchi ma'lumotlari API sxemasiga moslashtiriladi. */
  function approvalPayload(action: string, payload: unknown): unknown {
    if (action !== 'roles.grant' || !payload || typeof payload !== 'object') return payload;
    const p = payload as Obj;
    const roles = Array.isArray(p.roles)
      ? [...new Set((p.roles as string[]).map((r) => ROLE_MAP[r]).filter(Boolean))]
      : undefined;
    return { ...p, ...(roles ? { roles } : {}) };
  }

  /** Moderatsiya tinglovi uchun yangi qisqa muddatli imzolangan havola. */
  async function previewUrl(itemId: string): Promise<string | null> {
    try {
      return (await c.get<{ url: string }>(`/admin/moderation/items/${enc(itemId)}/preview`)).url;
    } catch {
      return null;
    }
  }

  /** Faqat o'qish uchun "foydalanuvchi ko'zi bilan": sessiya ochiladi (audit), ma'lumot olinadi; `end` sessiyani yopadi. */
  async function viewAs(
    userId: string,
    reason: string,
  ): Promise<{ data: ViewAsData; end: () => Promise<void> }> {
    const s = await c.post<{ impersonationId: string }>(`/admin/users/${enc(userId)}/view-as`, {
      reason,
    });
    const data = await c.get<ViewAsData>(
      `/admin/users/${enc(userId)}/view-as/${enc(s.impersonationId)}`,
    );
    return {
      data,
      end: async () => {
        await c
          .delete(`/admin/users/${enc(userId)}/view-as/${enc(s.impersonationId)}`)
          .catch(() => undefined);
      },
    };
  }

  return {
    viewAs,
    list: (k: string) => c.get(path(k)),
    update,
    create,
    remove: (k: string, id: string) => c.delete(`${path(k)}/${enc(id)}`),
    action,
    approvalPayload,
    previewUrl,
  };
}

/** Shartnoma versiyasi matnlari: `texts` (har til) + eski `body` (uz-Latn) — bo'sh tillar yuborilmaydi. */
export function contractTexts(
  patch: Record<string, unknown>,
): Partial<Record<'uz-Latn' | 'uz-Cyrl' | 'ru' | 'en', string>> {
  const out: Partial<Record<'uz-Latn' | 'uz-Cyrl' | 'ru' | 'en', string>> = {};
  const texts = (patch.texts && typeof patch.texts === 'object' ? patch.texts : {}) as Record<
    string,
    unknown
  >;
  for (const l of ['uz-Latn', 'uz-Cyrl', 'ru', 'en'] as const) {
    const v = texts[l];
    if (typeof v === 'string' && v.trim()) out[l] = v;
  }
  if (!out['uz-Latn'] && typeof patch.body === 'string' && patch.body.trim())
    out['uz-Latn'] = patch.body;
  return out;
}
