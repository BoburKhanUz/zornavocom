import { describe, expect, it } from 'vitest';
import { cabinetUrl, canonicalHostRedirect, modeFromHost, resolveMode } from './mode';

describe('host -> rejim', () => {
  it('production subdomenlari', () => {
    expect(modeFromHost('artist.zornavo.com')).toBe('artist');
    expect(modeFromHost('leybl.zornavo.com')).toBe('label');
    expect(modeFromHost('LABEL.zornavo.com')).toBe('label');
    expect(modeFromHost('zornavo.com')).toBeNull();
  });
  it('lokal hostlar va port', () => {
    expect(modeFromHost('artist.localhost:3001')).toBe('artist');
    expect(modeFromHost('leybl.localhost:3001')).toBe('label');
    expect(resolveMode('localhost:3001')).toBe('artist');
  });
  it("?mode override faqat lokal yoki noma'lum hostda", () => {
    expect(resolveMode('localhost:3001', 'label')).toBe('label');
    expect(resolveMode('artist.localhost:3001', 'label')).toBe('label');
    expect(resolveMode('artist.zornavo.com', 'label')).toBe('artist');
    expect(resolveMode('studio.internal', 'label')).toBe('label');
    expect(resolveMode('leybl.zornavo.com', 'bogus')).toBe('label');
  });
  it('label.zornavo.com -> leybl.zornavo.com', () => {
    expect(canonicalHostRedirect('label.zornavo.com')).toBe('leybl.zornavo.com');
    expect(canonicalHostRedirect('leybl.zornavo.com')).toBeNull();
  });
  it('boshqa kabinet manzili', () => {
    expect(cabinetUrl('label', 'artist.zornavo.com')).toBe('https://leybl.zornavo.com/');
    expect(cabinetUrl('artist', 'leybl.localhost:3001', 'http:')).toBe(
      'http://artist.localhost:3001/',
    );
    expect(cabinetUrl('label', 'localhost:3001', 'http:')).toBe('/?mode=label');
  });
});
