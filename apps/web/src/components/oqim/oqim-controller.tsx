'use client';

import { useEffect } from 'react';
import { getPlayerStore } from '@/stores/player-instance';
import { observeTransition, topUpOqim } from './oqim-store';

/** Ilova qobig'ida bir marta: oqim navbatini to'ldiradi va passiv signallarni yuboradi. */
export function OqimController() {
  useEffect(
    () =>
      getPlayerStore().subscribe((state, prev) => {
        observeTransition(state, prev);
        void topUpOqim();
      }),
    [],
  );
  return null;
}
