import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(path.join(__dirname, 'globals.css'), 'utf8');

describe('globals.css — ikonka maslahatlari (zn-tip)', () => {
  it("hover yo'q qurilmalarda yashirin maslahat layoutdan chiqariladi (390px da gorizontal skroll bo'lmasin)", () => {
    const block = css.match(/@media \(hover: none\)\s*\{([\s\S]*?)\n\}/);
    expect(block).not.toBeNull();
    expect(block![1]).toMatch(/\.zn-tip-label\s*\{\s*display:\s*none;?\s*\}/);
    expect(block![1]).toMatch(
      /\.zn-tip:focus-visible > \.zn-tip-label\s*\{\s*display:\s*block;?\s*\}/,
    );
  });
});

describe('globals.css — yashirin maslahat desktopda ham layoutdan tashqarida', () => {
  it("asosiy .zn-tip-label `display: none`, ko'rsatilganda `display: block`", () => {
    const base = css.match(/\n\.zn-tip-label\s*\{([\s\S]*?)\n\}/);
    expect(base![1]).toMatch(/\n\s*display:\s*none;/);
    expect(css).toMatch(
      /\.zn-tip:hover:not\(:disabled\) > \.zn-tip-label\s*\{\s*display:\s*block;/,
    );
    expect(css).toMatch(/\n\.zn-tip:focus-visible > \.zn-tip-label\s*\{\s*display:\s*block;/);
  });
});
