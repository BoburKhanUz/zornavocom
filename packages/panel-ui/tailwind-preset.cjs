/**
 * Panellar uchun Tailwind preset: ranglar @zornavo/brand tokenlaridan olinadi.
 * Dashboard/jadval uchun qo'shimcha "fg-subtle" — WCAG AA (4.5:1) kontrastni ta'minlash uchun
 * brend "muted" rangidan biroz ochroq.
 */
const { colors, radius, typography } = require('@zornavo/brand');

/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        bg: {
          DEFAULT: colors.bg.primary,
          raised: colors.bg.secondary,
          overlay: colors.bg.tertiary,
          hover: colors.bg.hover,
        },
        accent: {
          DEFAULT: colors.accent.DEFAULT,
          hover: colors.accent.hover,
          deep: colors.accent.deep,
          fg: colors.accent.onAccent,
        },
        fg: {
          DEFAULT: colors.text.primary,
          muted: colors.text.secondary,
          subtle: '#8b98ab',
        },
        line: { DEFAULT: 'rgba(255,255,255,0.08)', strong: 'rgba(255,255,255,0.14)' },
        success: colors.status.success,
        warning: colors.status.warning,
        danger: { DEFAULT: colors.status.error, strong: colors.status.errorStrong },
        info: colors.status.info,
      },
      borderRadius: {
        sm: `${radius.sm - 2}px`,
        DEFAULT: `${radius.sm}px`,
        md: `${radius.sm}px`,
        lg: `${radius.md}px`,
        xl: `${radius.lg}px`,
        '2xl': `${radius.xl}px`,
      },
      fontFamily: {
        sans: [
          `'${typography.fontFamily} Variable'`,
          typography.fontFamily,
          'system-ui',
          'sans-serif',
        ],
      },
      boxShadow: {
        glow: `0 0 0 1px ${colors.accent.glow}, 0 8px 32px -8px ${colors.accent.glow}`,
        pop: '0 16px 48px -12px rgba(0,0,0,0.6)',
      },
      keyframes: {
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'slide-in-right': {
          from: { transform: 'translateX(100%)' },
          to: { transform: 'translateX(0)' },
        },
        'slide-in-left': {
          from: { transform: 'translateX(-100%)' },
          to: { transform: 'translateX(0)' },
        },
        'zoom-in': {
          from: { opacity: '0', transform: 'scale(.97)' },
          to: { opacity: '1', transform: 'scale(1)' },
        },
        shimmer: { '100%': { transform: 'translateX(100%)' } },
      },
      animation: {
        'fade-in': 'fade-in 150ms ease-out',
        'slide-in-right': 'slide-in-right 200ms cubic-bezier(.2,.8,.2,1)',
        'slide-in-left': 'slide-in-left 200ms cubic-bezier(.2,.8,.2,1)',
        'zoom-in': 'zoom-in 150ms ease-out',
      },
    },
  },
  plugins: [],
};
