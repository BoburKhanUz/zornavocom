import { useEffect, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

// react-dom — RN web'ning o'z bog'liqligi (tur paketi o'rnatilmagan): faqat kerakli funksiya turi.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createPortal } = require('react-dom') as {
  createPortal(children: ReactNode, container: Element): ReactNode;
};

/**
 * Pastki panel qatlami (web): `document.body` ga portal. RN web `Modal`ining tashqi konteyneri bosishlarni doim ushlaydi,
 * shuning uchun yopilish animatsiyasi davomida (~200 ms) ostidagi tugmalar ishlamasdi (masalan, panelni yopib darhol
 * profil → "Audio sifati" bosilsa hech narsa ochilmasdi). Bu yerda `interactive=false` bo'lsa qatlam `pointer-events: none`.
 */
export function SheetPortal({
  interactive,
  onRequestClose,
  children,
}: {
  interactive: boolean;
  onRequestClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!interactive) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onRequestClose();
      }
    };
    document.addEventListener('keyup', onKey);
    return () => document.removeEventListener('keyup', onKey);
  }, [interactive, onRequestClose]);
  if (typeof document === 'undefined') return null;
  return createPortal(
    <View
      style={styles.layer}
      pointerEvents={interactive ? 'auto' : 'none'}
      aria-modal={interactive}
      role={interactive ? 'dialog' : undefined}
    >
      {children}
    </View>,
    document.body,
  );
}

const styles = StyleSheet.create({
  // `fixed` — RN web uslubi (native turlarida yo'q).
  layer: { top: 0, right: 0, bottom: 0, left: 0, position: 'fixed' as 'absolute', zIndex: 1000 },
});
