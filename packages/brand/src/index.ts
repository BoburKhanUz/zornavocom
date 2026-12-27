/**
 * Zornavo brend tokenlari. Web (CSS o'zgaruvchilari: tokens.css) va mobil (shu obyekt)
 * bir xil qiymatlardan foydalanadi. Ranglar SADO shablonidan olingan: qora fon, oltin aksent.
 */
export const colors = {
  bg: {
    primary: '#09090b',
    secondary: '#121214',
    tertiary: '#1e1e24',
    hover: 'rgba(255,255,255,0.05)',
  },
  accent: {
    DEFAULT: '#facc15',
    hover: '#fbbf24',
    deep: '#f59e0b',
    glow: 'rgba(250,204,21,0.3)',
    onAccent: '#09090b',
  },
  text: { primary: '#ffffff', secondary: '#94a3b8', muted: '#8291a7' },
  border: { DEFAULT: 'rgba(255,255,255,0.06)', hover: 'rgba(255,255,255,0.12)' },
  status: {
    success: '#22c55e',
    warning: '#f59e0b',
    error: '#ef4444',
    errorStrong: '#dc2626',
    info: '#3b82f6',
  },
} as const;

export const gradients = {
  gold: ['#facc15', '#f59e0b'],
  pink: ['#ec4899', '#be185d'],
  blue: ['#3b82f6', '#1e40af'],
  purple: ['#8b5cf6', '#6d28d9'],
} as const;

export const radius = { sm: 8, md: 12, lg: 16, xl: 24, full: 9999 } as const;
export const spacing = { 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32, 10: 40, 12: 48 } as const;

export const typography = {
  fontFamily: 'Inter',
  weights: { regular: '400', medium: '500', semibold: '600', bold: '700', black: '900' },
  sizes: { xs: 12, sm: 14, base: 16, lg: 18, xl: 20, '2xl': 24, '3xl': 30, '4xl': 36, '5xl': 48 },
} as const;

export const layout = {
  headerHeight: 64,
  playerHeight: 90,
  mobileNavHeight: 64,
  sidebarWidth: 260,
} as const;

export const brand = {
  name: 'ZoʻrNavo',
  domain: 'zornavo.com',
  tagline: "Siz sevgan musiqiy javon",
} as const;
export * from './oqim-sky';
