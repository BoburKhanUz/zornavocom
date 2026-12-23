// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { isTypingTarget, resolveShortcut } from './keyboard-shortcuts';

/** `make('input', {type:'text'})` yoki ota element ichida: `make('button', {}, { role: 'list' })`. */
const make = (tag: string, attrs: Record<string, string> = {}, parent?: Record<string, string>) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (parent) {
    const wrap = document.createElement('div');
    for (const [k, v] of Object.entries(parent)) wrap.setAttribute(k, v);
    wrap.appendChild(node);
    document.body.appendChild(wrap);
  } else document.body.appendChild(node);
  return node;
};
const k = (key: string, target: EventTarget | null = document.body, extra = {}) =>
  resolveShortcut({ key, target, hasTrack: true, ...extra });

describe('klaviatura yorliqlari', () => {
  it('asosiy amallar', () => {
    expect(k(' ')).toBe('toggle-play');
    expect(k('ArrowRight')).toBe('seek-forward');
    expect(k('ArrowLeft')).toBe('seek-back');
    expect(k('ArrowRight', document.body, { shiftKey: true })).toBe('next');
    expect(k('ArrowLeft', document.body, { shiftKey: true })).toBe('prev');
    expect(k('ArrowUp')).toBe('volume-up');
    expect(k('ArrowDown')).toBe('volume-down');
    expect(k('m')).toBe('mute');
    expect(k('l')).toBe('like');
    expect(k('/')).toBe('search');
    expect(k('?', document.body, { shiftKey: true })).toBe('help');
    expect(k('k', document.body, { ctrlKey: true })).toBe('palette-toggle');
    expect(k('x')).toBeNull();
  });

  it("trek bo'lmasa ↑/↓ sahifani aylantiradi", () => {
    expect(resolveShortcut({ key: 'ArrowUp', target: document.body, hasTrack: false })).toBeNull();
  });

  it('matn kiritishda, modifikatorlar bilan ishlamaydi', () => {
    const input = make('input', { type: 'text' });
    expect(isTypingTarget(input)).toBe(true);
    expect(k(' ', input)).toBeNull();
    expect(k('/', input)).toBeNull();
    expect(k('m', make('textarea'))).toBeNull();
    expect(k('m', make('div', { contenteditable: 'true' }))).toBe('mute'); // jsdom isContentEditable'ni qo'llamaydi
    expect(k('m', document.body, { altKey: true })).toBeNull();
    expect(k('m', document.body, { defaultPrevented: true })).toBeNull();
  });

  it("fokusdagi tugmada Space — tugmaning o'zi; ro'yxat/slayder/menyu — strelkalar o'ziga", () => {
    expect(k(' ', make('button'))).toBeNull();
    expect(k('m', make('button'))).toBe('mute');
    expect(k('ArrowUp', make('div', { tabindex: '0' }, { role: 'list' }))).toBeNull();
    expect(k('ArrowLeft', make('input', { type: 'range' }))).toBeNull();
    expect(k('ArrowDown', make('button', {}, { role: 'radiogroup' }))).toBeNull();
    expect(k('m', make('button', {}, { role: 'menu' }))).toBeNull();
    expect(k('m', make('button', {}, { role: 'dialog', 'data-player-dialog': '' }))).toBe('mute');
  });
});
