/**
 * Web pleyer klaviatura yorliqlari (sof funksiya — testlanadi). Matn kiritish maydonlarida, menyu va
 * dialoglar ichida (pleyer dialogidan tashqari), ro'yxat/tab navigatsiyasida strelkalar o'sha elementga tegishli.
 */
export type ShortcutAction =
  | 'palette-toggle'
  | 'toggle-play'
  | 'seek-forward'
  | 'seek-back'
  | 'next'
  | 'prev'
  | 'volume-up'
  | 'volume-down'
  | 'mute'
  | 'like'
  | 'search'
  | 'help';

export interface KeyInput {
  key: string;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  defaultPrevented?: boolean;
  target: EventTarget | null;
  /** Navbatda trek bormi (yo'q bo'lsa ↑/↓ sahifani aylantiradi). */
  hasTrack: boolean;
}

export const isTypingTarget = (el: EventTarget | null) => {
  if (typeof HTMLElement === 'undefined' || !(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT')
    return !['range', 'checkbox', 'radio', 'button'].includes((el as HTMLInputElement).type);
  return false;
};

const ARROWS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

export function resolveShortcut(e: KeyInput): ShortcutAction | null {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') return 'palette-toggle';
  if (e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey) return null;
  if (isTypingTarget(e.target)) return null;
  const target = e.target instanceof HTMLElement ? e.target : null;
  if (target) {
    // Tugma/havola fokusda bo'lsa Space uning o'zini bosadi
    if (
      e.key === ' ' &&
      target.closest(
        'button, a, [role="listitem"], [role="tab"], [role="menuitem"], [role="menuitemradio"], [role="slider"], input',
      )
    )
      return null;
    if (target.closest('[role="menu"], [role="dialog"]:not([data-player-dialog])') && e.key !== ' ')
      return null;
    // range inputda strelkalar slayderning o'ziga tegishli
    if (target instanceof HTMLInputElement && target.type === 'range' && ARROWS.has(e.key))
      return null;
    if (target.closest('[role="list"], [role="tablist"], [role="radiogroup"]') && ARROWS.has(e.key))
      return null;
  }
  switch (e.key) {
    case ' ':
    case 'k':
      return 'toggle-play';
    case 'ArrowRight':
      return e.shiftKey ? 'next' : 'seek-forward';
    case 'ArrowLeft':
      return e.shiftKey ? 'prev' : 'seek-back';
    case 'ArrowUp':
      return e.hasTrack ? 'volume-up' : null;
    case 'ArrowDown':
      return e.hasTrack ? 'volume-down' : null;
    case 'm':
    case 'M':
      return 'mute';
    case 'l':
    case 'L':
      return 'like';
    case '/':
      return 'search';
    case '?':
      return 'help';
    default:
      return null;
  }
}
