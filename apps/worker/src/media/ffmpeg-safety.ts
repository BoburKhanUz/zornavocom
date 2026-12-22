/**
 * SEC2-N05: ffmpeg/ffprobe kirish fayllari faqat mahalliy. `-protocol_whitelist file,crypto` har bir `-i` dan oldin
 * (kirish opsiyasi) qo'yiladi: fayl ichidagi havolalar (HLS/concat playlist, `http:`, `tcp:`, `subfile:` va h.k.)
 * orqali tarmoqqa chiqish yoki boshqa fayllarni o'qish bloklanadi. `crypto` — mahalliy shifrlangan segmentlar uchun.
 */
export const SAFE_INPUT_ARGS: readonly string[] = ['-protocol_whitelist', 'file,crypto'];

/** `-i <file>` o'rniga: xavfsiz kirish opsiyalari + fayl. */
export function safeInput(file: string): string[] {
  return [...SAFE_INPUT_ARGS, '-i', file];
}
