import type { ClientPlaylistDetail, ClientPlaylistSummary, TrackSummary } from '@zornavo/shared';

/** Qurilmadagi pleylist. `remoteId` — serverdagi nusxa; `dirty` — oxirgi o'zgarish serverga yetmagan. */
export interface SyncPlaylist {
  id: string;
  remoteId?: string;
  title: string;
  trackIds: string[];
  createdAt: number;
  dirty?: boolean;
  /** Server maydonlari (tahrirlash ekrani uchun; sinxronlashda serverdan yangilanadi). */
  description?: string | null;
  visibility?: 'public' | 'unlisted' | 'private';
  coverUrl?: string | null;
  shareToken?: string | null;
}

/** O'chirilgan server pleylisti — bekor qilish muddatidan keyin, keyingi sinxronlashda yuboriladi. */
export interface PendingPlaylistDelete {
  remoteId: string;
}

/** Mahalliy tartibni o'zgartirish (drag & drop / "yuqoriga-pastga"). */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= items.length) return [...items];
  const a = [...items];
  const [x] = a.splice(from, 1);
  a.splice(Math.max(0, Math.min(a.length, to)), 0, x!);
  return a;
}

/** Server nusxasidan tahrirlanadigan maydonlar. */
export const remoteMeta = (
  d: Pick<ClientPlaylistSummary, 'description' | 'coverUrl' | 'visibility' | 'shareToken'>,
) => ({
  description: d.description ?? null,
  coverUrl: d.coverUrl ?? null,
  ...(d.visibility ? { visibility: d.visibility } : {}),
  ...(d.shareToken !== undefined ? { shareToken: d.shareToken } : {}),
});

export interface PlaylistSyncDeps {
  mine(): Promise<ClientPlaylistSummary[]>;
  get(id: string): Promise<ClientPlaylistDetail>;
  create(body: { title: string }): Promise<ClientPlaylistSummary>;
  addTracks(id: string, trackIds: string[]): Promise<unknown>;
  removeTrack(id: string, trackId: string): Promise<unknown>;
  reorder(id: string, trackIds: string[]): Promise<unknown>;
  now?: () => number;
  /** Server ro'yxatida bo'lsa ham qurilmaga yuklanmaydi (o'chirish kutilmoqda). */
  ignoreRemoteIds?: readonly string[];
}

export interface SyncResult {
  playlists: SyncPlaylist[];
  /** Serverdan kelgan treklar (kesh uchun). */
  tracks: TrackSummary[];
  errors: number;
}

/**
 * Ikki tomonlama sinxronlash (oxirgi yozuv qurilmada bo'lsa — qurilma ustun):
 * 1. Serverda yo'q mahalliy pleylistlar yaratiladi va treklari yuboriladi.
 * 2. `dirty` pleylistlar server nusxasi bilan farq bo'yicha tenglashtiriladi (qo'shish, olib tashlash, tartib).
 * 3. Faqat serverda bor (boshqa qurilmada yaratilgan) pleylistlar qurilmaga yuklanadi; toza mahalliy nusxalar
 *    server holati bilan yangilanadi.
 * Bitta pleylistdagi xato boshqalarini to'xtatmaydi — u `dirty` bo'lib qoladi va keyingi safar qayta uriniladi.
 */
export async function syncPlaylists(
  local: SyncPlaylist[],
  deps: PlaylistSyncDeps,
): Promise<SyncResult> {
  const now = deps.now ?? Date.now;
  const tracks: TrackSummary[] = [];
  let errors = 0;
  const ignore = new Set(deps.ignoreRemoteIds ?? []);
  const remote = (await deps.mine()).filter((p) => !p.editorial && !ignore.has(p.id));
  const out: SyncPlaylist[] = [];

  for (const p of local) {
    try {
      if (!p.remoteId) {
        const created = await deps.create({ title: p.title });
        if (p.trackIds.length) await deps.addTracks(created.id, p.trackIds);
        out.push({ ...p, remoteId: created.id, dirty: false });
        continue;
      }
      const server = remote.find((r) => r.id === p.remoteId);
      if (!server) {
        // Serverda o'chirilgan (boshqa qurilmada) — toza bo'lsa qurilmadan ham olib tashlanadi.
        if (p.dirty) out.push({ ...p, remoteId: undefined });
        continue;
      }
      const detail = await deps.get(p.remoteId);
      tracks.push(...detail.tracks);
      const serverIds = detail.tracks.map((t) => t.id);
      if (p.dirty) {
        const toAdd = p.trackIds.filter((id) => !serverIds.includes(id));
        const toRemove = serverIds.filter((id) => !p.trackIds.includes(id));
        if (toAdd.length) await deps.addTracks(p.remoteId, toAdd);
        for (const id of toRemove) await deps.removeTrack(p.remoteId, id);
        if (
          p.trackIds.length > 1 &&
          p.trackIds.join() !==
            serverIds
              .filter((id) => p.trackIds.includes(id))
              .concat(toAdd)
              .join()
        ) {
          await deps.reorder(p.remoteId, p.trackIds);
        }
        out.push({ ...p, dirty: false, ...remoteMeta(detail) });
      } else {
        out.push({ ...p, title: detail.title, trackIds: serverIds, ...remoteMeta(detail) });
      }
    } catch {
      errors += 1;
      out.push({ ...p, dirty: p.remoteId ? true : p.dirty });
    }
  }

  for (const r of remote) {
    if (out.some((p) => p.remoteId === r.id)) continue;
    try {
      const detail = await deps.get(r.id);
      tracks.push(...detail.tracks);
      out.push({
        id: `remote-${r.id}`,
        remoteId: r.id,
        title: r.title,
        trackIds: detail.tracks.map((t) => t.id),
        createdAt: now(),
        ...remoteMeta(detail),
      });
    } catch {
      errors += 1;
    }
  }
  return { playlists: out, tracks, errors };
}
