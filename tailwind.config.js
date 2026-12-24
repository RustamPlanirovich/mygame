/** @type {import('tailwindcss').Config} */

/*
 * DESIGN SYSTEM — Industry Idle dark
 * ----------------------------------
 * Modelled on https://play.industryidle.com (Dracula/Monokai themes): a soft
 * charcoal base rather than near-black, panels that sit *lighter* than the map,
 * hairline borders at ~10% of the foreground, 5px radii, and no glow anywhere.
 * Depth is read from the surface step alone — that is what keeps a dense idle-game
 * UI legible instead of noisy.
 *
 * The codebase mixes two palettes: ~1500 uses of `cyber-*` tokens and ~2450 uses of
 * stock Tailwind families (730 gray, 346 slate, plus 14 more). Rather than rewrite
 * every component by hand, the stock families are retuned to one harmonised ramp so
 * existing markup lands inside the design system automatically.
 *
 * Rules:
 *  - `gray`/`slate`/`zinc`/`neutral`/`stone` all alias one neutral ramp (`ink`).
 *  - accent families keep their Tailwind names but are retuned to Dracula hues plus
 *    the flat red/green/orange Industry Idle uses for its own states.
 *  - every `cyber-*` name that appears anywhere in src/ is defined here.
 */

/*
 * ЦВЕТА — ЧЕРЕЗ CSS-ПЕРЕМЕННЫЕ, А НЕ HEX.
 *
 * Палитру правит администратор из редактора (src/core/tuning/colorParams.ts), и правка должна
 * перекрасить открытую вкладку без пересборки и перезагрузки. Hex, вшитый сюда, попадает в
 * собранный CSS навсегда; переменная — нет: features/themeTuning.ts меняет `--c-ink-50` на
 * <html>, и все классы, которые на неё ссылаются, перекрашиваются сами.
 *
 * Значения по умолчанию — в src/core/tuning/palette.defaults.js (оттуда же их берёт редактор),
 * в `:root` их выписывает плагин внизу этого файла. Форма `rgb(var(--c-…) / <alpha-value>)`
 * нужна, чтобы работали модификаторы прозрачности (`bg-ink-800/50`, `bg-opacity-*`,
 * градиенты `from-*`): Tailwind подставляет в `<alpha-value>` нужную прозрачность сам.
 */
import {
  UI_SCALES,
  colorCssVar,
  uiCssDefaults,
  uiScaleKey,
} from './src/core/tuning/palette.defaults.js';

/** `{ 50: 'rgb(var(--c-ink-50) / <alpha-value>)', … }` для каждой ступени шкалы. */
const cssScale = (scale) =>
  Object.fromEntries(
    Object.keys(UI_SCALES[scale]).map((step) => [
      step,
      `rgb(var(${colorCssVar(uiScaleKey(scale, step))}) / <alpha-value>)`,
    ]),
  );

/**
 * Ступень шкалы с фиксированной прозрачностью — для тонких границ, «мягких» подложек,
 * колец и градиентов, которые раньше были литералами вида `rgb(62 224 127 / 0.35)`.
 */
const tint = (scale, step, alpha) => `rgb(var(${colorCssVar(uiScaleKey(scale, step))}) / ${alpha})`;

// Шкалы и их роли описаны в palette.defaults.js — там же, где значения.
const ink = cssScale('ink');
const mint = cssScale('mint');
const azure = cssScale('azure');
const rose = cssScale('rose');
const amber = cssScale('amber');
const violet = cssScale('violet');

export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        // ---- unified neutral ramp: gray and slate are the same thing now ----
        ink,
        gray: ink,
        slate: ink,
        zinc: ink,
        neutral: ink,
        stone: ink,

        // ---- accent families, retuned but keeping their Tailwind names ----
        green: mint,
        emerald: mint,
        lime: mint,
        teal: mint,
        cyan: azure,
        blue: azure,
        sky: azure,
        indigo: violet,
        purple: violet,
        violet,
        fuchsia: violet,
        red: rose,
        rose,
        pink: rose,
        yellow: amber,
        amber,
        orange: amber,

        // ---- legacy cyber-* tokens (kept so ~1500 existing usages still work) ----
        'cyber-black': ink[950],
        'cyber-darker': ink[925],
        'cyber-dark': ink[850],
        /*
         * cyber-gray and cyber-green are used BOTH flat (`bg-cyber-gray`) and with numeric
         * shades (`bg-cyber-gray-800`, `text-cyber-green-400`). Only the flat form was defined,
         * so 228 numbered usages across src/ resolved to nothing — the entire Аналитика panel
         * rendered with no background and no text colour at all. `DEFAULT` keeps the flat form
         * working while adding the scale.
         *
         * The scale is INVERTED relative to `ink` on purpose: this codebase writes
         * `bg-cyber-gray-900` for the darkest surface and `text-cyber-gray-100` for the
         * brightest text, i.e. Tailwind's dark-theme convention, whereas `ink` is ordered
         * light-to-dark like a normal Tailwind ramp.
         */
        'cyber-gray': {
          DEFAULT: ink[700],
          100: ink[100],
          200: ink[200],
          300: ink[300],
          400: ink[400],
          500: ink[500],
          600: ink[600],
          700: ink[700],
          800: ink[800],
          900: ink[900],
        },
        'cyber-gray-light': ink[400],
        'cyber-green': {
          DEFAULT: mint[400],
          400: mint[400],
          600: mint[600],
        },
        'cyber-blue': azure[400],
        'cyber-red': rose[400],
        'cyber-yellow': amber[300],
        // Used by CurrencyPanel and SettingsPanel but never defined before, so those
        // elements silently rendered with no colour.
        'cyber-purple': violet[400],
        'cyber-text': ink[50],
        'cyber-text-dim': ink[300],

        // ---- tokens referenced in src/ but never defined before (67 dead usages) ----
        'cyber-border': ink[700],
        'cyber-muted': ink[400],
        'cyber-accent': mint[400],
        'cyber-bg-dark': ink[900],

        // ---- semantic tokens for new code ----
        surface: {
          base: ink[950],
          1: ink[925],
          2: ink[850],
          3: ink[800],
          4: ink[750],
          raised: ink[700],
        },
        // Industry Idle draws every divider as `rgba(foreground, 0.1)`; these are
        // the opaque equivalents over the panel surfaces plus the raw alpha form.
        edge: {
          subtle: tint('ink', 50, 0.07),
          DEFAULT: ink[700],
          strong: ink[600],
          accent: tint('mint', 400, 0.35),
        },
        content: {
          primary: ink[50],
          secondary: ink[200],
          muted: ink[300],
          faint: ink[400],
          inverse: ink[950],
        },
        accent: {
          DEFAULT: mint[400],
          hover: mint[300],
          press: mint[500],
          soft: tint('mint', 400, 0.12),
        },
        info: { DEFAULT: azure[400], soft: tint('azure', 400, 0.12) },
        success: { DEFAULT: mint[400], soft: tint('mint', 400, 0.12) },
        warning: { DEFAULT: amber[300], soft: tint('amber', 300, 0.12) },
        danger: { DEFAULT: rose[400], soft: tint('rose', 400, 0.12) },
      },

      /*
       * Цвет кольца по умолчанию (`ring` без цвета). Tailwind берёт его из `colors.blue.500` и
       * домножает на прозрачность 0.5 — но разобрать строку с `<alpha-value>` он там не умеет и
       * молча подставлял свой голубой rgb(147 197 253). Задан явно той же ступенью, что и раньше
       * (blue = azure, 500), уже с прозрачностью.
       */
      ringColor: {
        DEFAULT: tint('azure', 500, 0.5),
      },

      fontFamily: {
        // Body text is UI sans now. Monospace body text was the single biggest thing
        // making the game read as dated; mono is reserved for numbers and data.
        sans: [
          'Inter var',
          'Inter',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'Roboto',
          '"Helvetica Neue"',
          'Arial',
          '"Noto Sans"',
          'sans-serif',
          '"Apple Color Emoji"',
          '"Segoe UI Emoji"',
        ],
        mono: [
          'ui-monospace',
          'SFMono-Regular',
          '"SF Mono"',
          'Menlo',
          'Consolas',
          '"Liberation Mono"',
          '"Roboto Mono"',
          'monospace',
        ],
        display: [
          'Inter var',
          'Inter',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'sans-serif',
        ],
      },

      fontSize: {
        // Мельче 11 px в игре не пишем (bigplan 73): девять и десять пикселей не читались ни на
        // телефоне, ни на обычном мониторе. Имена остались — их больше двухсот, — а размер у них
        // теперь один: `3xs` и `2xs` — подписи в плотных рядах, `xs` — самый мелкий связный текст.
        '3xs': ['0.6875rem', { lineHeight: '0.9375rem' }], // 11px
        '2xs': ['0.6875rem', { lineHeight: '1rem' }], // 11px
        xs: ['0.75rem', { lineHeight: '1.0625rem' }], // 12px
        sm: ['0.8125rem', { lineHeight: '1.25rem' }], // 13px
        base: ['0.9375rem', { lineHeight: '1.5rem' }], // 15px
      },

      // Industry Idle rounds boxes and buttons at 5px and dialogs at 10px. Small,
      // consistent radii are a large part of why its dense panels read as one sheet
      // rather than a pile of pills.
      borderRadius: {
        DEFAULT: '4px',
        md: '5px',
        lg: '5px',
        xl: '6px',
        '2xl': '10px',
      },

      boxShadow: {
        // The reference UI is flat: panels separate by surface step and hairline
        // border, not by shadow. Only things that genuinely float — the side panel,
        // dialogs, popovers — cast one, and it is a plain ambient drop with no
        // inner highlight.
        'elev-1': 'none',
        'elev-2': 'none',
        'elev-3': '0 0 10px rgb(0 0 0 / 0.5)',
        'elev-4': '0 0 24px rgb(0 0 0 / 0.6)',
        // Kept as names so old markup still compiles, but reduced to a flat ring.
        'glow-accent': `0 0 0 1px ${tint('mint', 400, 0.45)}`,
        'glow-info': `0 0 0 1px ${tint('azure', 400, 0.45)}`,
        'glow-danger': `0 0 0 1px ${tint('rose', 400, 0.45)}`,
        'inner-top': 'none',
      },

      backgroundImage: {
        'grid-fade': `linear-gradient(to bottom, ${tint('ink', 50, 0.03)}, transparent 60%)`,
        'accent-sheen': `linear-gradient(180deg, ${tint('mint', 400, 0.14)}, ${tint('mint', 400, 0.06)})`,
        'danger-sheen': `linear-gradient(180deg, ${tint('rose', 400, 0.14)}, ${tint('rose', 400, 0.06)})`,
      },

      transitionTimingFunction: {
        // Ease-out with no overshoot: responsive without being bouncy.
        snap: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
      },

      keyframes: {
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'slide-up': {
          from: { opacity: '0', transform: 'translateY(8px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        'slide-in-right': {
          from: { opacity: '0', transform: 'translateX(24px)' },
          to: { opacity: '1', transform: 'translateX(0)' },
        },
        'scale-in': {
          from: { opacity: '0', transform: 'scale(0.96)' },
          to: { opacity: '1', transform: 'scale(1)' },
        },
        'pulse-glow': {
          '0%, 100%': { boxShadow: `0 0 0 1px ${tint('mint', 400, 0.25)}` },
          '50%': { boxShadow: `0 0 0 1px ${tint('mint', 400, 0.7)}` },
        },
        shimmer: { '100%': { transform: 'translateX(100%)' } },
        countdown: { from: { width: '100%' }, to: { width: '0%' } },
      },

      animation: {
        'fade-in': 'fade-in 0.2s ease-out both',
        'slide-up': 'slide-up 0.24s cubic-bezier(0.2,0.8,0.2,1) both',
        'slide-in-right': 'slide-in-right 0.26s cubic-bezier(0.2,0.8,0.2,1) both',
        'scale-in': 'scale-in 0.18s cubic-bezier(0.2,0.8,0.2,1) both',
        'pulse-glow': 'pulse-glow 2.4s ease-in-out infinite',
        shimmer: 'shimmer 1.4s infinite',
        countdown: 'countdown 10s linear forwards',
      },
    },
  },
  plugins: [
    /*
     * Значения по умолчанию для `--c-*`. Выписываются из palette.defaults.js, а не руками в
     * index.css: вторая рукописная копия шкал разъехалась бы с редактором молча.
     */
    function paletteVars({ addBase }) {
      addBase({ ':root': uiCssDefaults() });
    },
  ],
};
