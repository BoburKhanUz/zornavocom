/** I-9: web trek sahifasida "Pleylistga qo'shish" va "…" — umumiy trek menyusi orqali. */
import { describe, expect, it } from 'vitest';
import { useContextMenu } from '@/stores/context-menu';
import { initialMenuView } from './track-menu';
import uz from '@/messages/uz-Latn.json';
import cy from '@/messages/uz-Cyrl.json';
import ru from '@/messages/ru.json';
import en from '@/messages/en.json';

describe('initialMenuView', () => {
  it("playlists ko'rinishi faqat so'ralganda va kirgan foydalanuvchiga", () => {
    expect(initialMenuView({ initialView: 'playlists' }, true)).toBe('playlists');
    expect(initialMenuView({ initialView: 'playlists' }, false)).toBe('main');
    expect(initialMenuView({}, true)).toBe('main');
  });
  it('trek sahifasi tugmasi menyuni pleylistlar konteksti bilan ochadi', () => {
    const track = { id: 't1', title: 'Bahor' } as never;
    useContextMenu.getState().show(track, { x: 10, y: 20 }, { initialView: 'playlists' });
    expect(useContextMenu.getState()).toMatchObject({
      open: true,
      x: 10,
      y: 20,
      ctx: { initialView: 'playlists' },
    });
    useContextMenu.getState().close();
    expect(useContextMenu.getState().open).toBe(false);
  });
  it('tugma yorliqlari 4 tilda bor', () => {
    for (const m of [uz, cy, ru, en]) {
      expect(m.menu.addToPlaylist).toBeTruthy();
      expect(m.menu.moreFor).toContain('{title}');
    }
  });
});
