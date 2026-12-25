import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { kvStorage } from '@/lib/kvStorage';

interface RecentState {
  items: string[];
  add(q: string): void;
  remove(q: string): void;
  clear(): void;
}

export const useRecentSearches = create<RecentState>()(
  persist(
    (set) => ({
      items: [],
      add: (q) => {
        const v = q.trim();
        if (v.length < 2) return;
        set((s) => ({
          items: [v, ...s.items.filter((x) => x.toLowerCase() !== v.toLowerCase())].slice(0, 8),
        }));
      },
      remove: (q) => set((s) => ({ items: s.items.filter((x) => x !== q) })),
      clear: () => set({ items: [] }),
    }),
    { name: 'zornavo.recent-searches.v1', storage: createJSONStorage(() => kvStorage) },
  ),
);
