import { useState } from 'react';

/**
 * Oxirgi null bo'lmagan qiymat: panel yopilayotganda (holat allaqachon `null`, lekin animatsiya davom etmoqda) ichidagi
 * kontent almashib qolmasligi uchun — masalan, skip limiti oynasi yopilishda umumiy "Premium" oynasiga aylanmasin.
 */
export function useRetained<T>(value: T | null | undefined): T | null {
  const [kept, setKept] = useState<T | null>(value ?? null);
  // Render vaqtida holatni moslash (effektsiz): yangi qiymat kelsa — eslab qolamiz.
  if (value != null && value !== kept) setKept(value);
  return value ?? kept;
}
