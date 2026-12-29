import type { ConfigContext } from 'expo/config';
import appConfig from '../../app.config';

/**
 * React Native `OnBackPressedCallback`ni faqat Android 16+ da ro'yxatdan o'tkazadi. `true` bo'lsa Android 13-15 da
 * "orqaga" ilovaga yetib kelmaydi va har qanday ekrandan ilova yopiladi.
 */
it('Android: "orqaga" bosish ilovaga yetib keladi (predictive back o\'chiq)', () => {
  const cfg = appConfig({ config: {} } as ConfigContext);
  expect(cfg.android?.predictiveBackGestureEnabled).toBe(false);
});
