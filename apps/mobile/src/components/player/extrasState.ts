/** To'liq pleyer qo'shimchalari holatlari — sof funksiyalar (komponentlarsiz testlanadi). */

export type DownloadButtonState = 'hidden' | 'idle' | 'downloading' | 'downloaded' | 'locked';

/**
 * Holat (sof funksiya — testlanadi). Offline faqat ilova ichida (web preview'da ombor yo'q — yashirin); bayroq
 * o'chirilsa yangi yuklash yashiriladi, yuklanganini o'chirish doim mumkin (trek menyusi bilan bir xil qoida);
 * tarifda offline yo'q (`entitlements.offline.allowed = false`) — qulf, bosilganda Premium taklifi.
 */
export function downloadButtonState(i: {
  supported: boolean;
  authed: boolean;
  flagOn: boolean;
  downloaded: boolean;
  busy: boolean;
  allowed: boolean | undefined;
}): DownloadButtonState {
  if (i.downloaded) return 'downloaded';
  if (!i.supported || !i.authed || !i.flagOn) return 'hidden';
  if (i.busy) return 'downloading';
  if (i.allowed === false) return 'locked';
  return 'idle';
}

export type WaveCardState = 'hidden' | 'idle' | 'starting' | 'active';

/**
 * Holat (sof funksiya — testlanadi). Mehmon ham ko'radi (bosilganda kirish); bepul foydalanuvchi ham — bepul dvigatel
 * (radio) bilan, qulf yo'q ("To'lqin" yagona funksiya, docs/OQIM.md).
 */
export function waveCardState(i: {
  flagOn: boolean;
  starting: boolean;
  activeForTrack: boolean;
}): WaveCardState {
  if (!i.flagOn) return 'hidden';
  if (i.activeForTrack) return 'active';
  return i.starting ? 'starting' : 'idle';
}
