import type { ReactNode } from 'react';
import { Modal } from 'react-native';

/**
 * Pastki panel qatlami (iOS/Android): tizim `Modal`i. `interactive=false` — panel yopilmoqda (animatsiya davom etmoqda).
 * Native'da Modal oynasi yopilish animatsiyasi (~200 ms) davomida bosishlarni o'zi ushlaydi — tizim xatti-harakati.
 */
export function SheetPortal({
  onRequestClose,
  children,
}: {
  interactive: boolean;
  onRequestClose: () => void;
  children: ReactNode;
}) {
  return (
    <Modal
      transparent
      visible
      animationType="none"
      onRequestClose={onRequestClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      {children}
    </Modal>
  );
}
