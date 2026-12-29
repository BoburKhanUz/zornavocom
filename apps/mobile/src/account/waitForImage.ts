/**
 * Rasm (avatar, pleylist muqovasi) yuklangach server uni qayta ishlaydi; havolasi shungacha null. `load` tayyor
 * havolali javob qaytarguncha so'raladi, vaqt tugasa — null. Bitta so'rov xatosi (tarmoq uzilishi) to'xtatmaydi.
 */
export async function waitForImage<T>(
  load: () => Promise<T>,
  urlOf: (v: T) => string | null | undefined,
  { tries = 20, delayMs = 2000 }: { tries?: number; delayMs?: number } = {},
): Promise<T | null> {
  for (let i = 0; i < tries; i++) {
    await new Promise<void>((r) => setTimeout(r, delayMs));
    const v = await load().catch(() => null);
    if (v && urlOf(v)) return v;
  }
  return null;
}
