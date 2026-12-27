/**
 * Pleyer uchun loudness normallashtirish kuchaytirishi (dB), EBU R128.
 * Worker (`apps/worker/src/media/loudness.ts` → `computeGain`) bilan bir xil formula; API uni so'rov paytida
 * joriy `loudness_target_lufs` sozlamasi bo'yicha hisoblaydi (sozlama o'zgarsa qayta ishlash shart emas).
 * Kuchaytirish true peak `ceilingDb` (−1 dBTP) dan oshirmaydi; pasaytirish cheklanmaydi.
 */
export function loudnessGainDb(
  integratedLufs: number | null,
  truePeakDb: number | null,
  targetLufs: number,
  ceilingDb = -1,
): number | null {
  if (integratedLufs === null || !Number.isFinite(integratedLufs)) return null;
  if (integratedLufs <= -70) return 0; // jimjitlik — kuchaytirilmaydi
  const wanted = targetLufs - integratedLufs;
  const headroom =
    truePeakDb === null || !Number.isFinite(truePeakDb) ? wanted : ceilingDb - truePeakDb;
  const gain = Math.min(wanted, Math.max(headroom, wanted < 0 ? wanted : 0));
  // Klientda ±24 dB dan ortiq qiymat ma'nosiz (buzilgan metama'lumot) — cheklaymiz.
  return Math.round(Math.max(-24, Math.min(24, gain)) * 100) / 100;
}
