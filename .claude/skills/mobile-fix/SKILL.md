---
name: mobile-fix
description: Mobil maket xatolarini (toshish, kesilgan matn, klaviatura, kichik bosish maydoni) loyiha naqshlari bilan tuzatadi va qayta tekshiradi. Ishlating — mobil UI xatosi topilganda yoki /mobile-audit dan keyin.
---

# Mobil tuzatish

1. Xatoni avval takrorlang: `npm run mobile:qa:audit -- --screens=<id> --profiles=android-320x640`, suratini oching.
2. Mavjud yechimdan foydalaning:
   - matn maydonli ekran → `components/FormScrollView` (yoki `AccountScreen`, `BillingScreen`, `AuthScaffold`);
   - detal ekran amallari → `DetailLayout` + `ActionsEnd`; tugma → `ui/Button` (2 qatorga o'raladi);
   - o'lcham → `useWindowDimensions` va `lib/responsive.ts`; pastki joy → `useChromeInset`; planshet → `contentColumn`;
   - bosish maydoni < 44 → `hitSlop`; balandlik → `minHeight` (`height` emas); uzun matn → `flexWrap` / `flexShrink`.
3. Qilmang: `overflow: 'hidden'` bilan yashirish, ekran kengligiga ko'paytiruvchi formulalar, brend/dizaynni o'zgartirish.
4. Umumiy komponent o'zgarsa — `tests/components/` ga test. So'ng `/mobile-test` va o'sha ekranlar auditi.
5. Suratni oldingi holat bilan solishtirib ko'rsating. Baseline'ni o'zingizcha tasdiqlamang (`/mobile-screenshots`).
