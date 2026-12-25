/** Redis kalitlari (reklama). Pleyer har trek boshlanishida hisoblagichni oshiradi, audio reklama ko'rsatilgach 0 bo'ladi. */
export const adTracksSinceKey = (userId: string) => `ads:v1:since:${userId}`;
export const adServedKey = (token: string) => `ads:v1:served:${token}`;
export const adImpressionDedupeKey = (token: string) => `ads:v1:imp:${token}`;
/** Video pre-roll (W34): oxirgi video reklama ko'rsatilgandan beri nechta (HLS) klip ijro etildi. */
export const adVideoPlaysSinceKey = (userId: string) => `ads:v1:vsince:${userId}`;
/** Yakun/o'tkazib yuborish hodisasi (bir martalik). */
export const adEventDedupeKey = (token: string) => `ads:v1:evt:${token}`;
export const adClickDedupeKey = (token: string) => `ads:v1:clk:${token}`;
export const adUserCapKey = (campaignId: string, userId: string, day: string) =>
  `ads:v1:ucap:${campaignId}:${userId}:${day}`;
export const adDailyCapKey = (campaignId: string, day: string) =>
  `ads:v1:dcap:${campaignId}:${day}`;
export const adTotalCapKey = (campaignId: string) => `ads:v1:tcap:${campaignId}`;
/** Hisoblagich TTL: bir kun faolsiz bo'lsa nolga qaytadi. */
export const AD_COUNTER_TTL_SEC = 24 * 3600;
