import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { listTuningParams, setTuningOverrides } from './tuning';
import {
  CHART_COLOR,
  ICON_COLOR,
  MAP_COLOR,
  UI_COLOR,
  UI_EXTRA,
  UI_SET,
  cssColor,
  HEX_ALPHA_20,
} from './colorParams';
import { UI_SCALES, UI_SETS, colorCssVar, hexToRgbTriple, uiCssDefaults } from './palette.defaults.js';
import { THEME_COLORS } from '../constants/themeColors';
import { P } from '../../components/ui/icons/palette';
import {
  AXIS_STROKE,
  DEFAULT_PIE_COLORS,
  DEFAULT_SERIES_COLOR,
  GRID_STROKE,
} from '../../components/game/analytics/charts/chartTheme';
import { ENERGY_CONSUMPTION_COLORS, RESOURCE_DISTRIBUTION_COLORS } from '../../utils/analyticsHelpers';
import { BUILDING_MODES, PRIORITY_LABELS } from '../gameTypes.buildings';
import { getCreditScoreColor, getRiskLevelColor } from '../gameTypes.finance';
import { getProfitabilityColor, getSeverityColor } from '../gameTypes.analytics';
import { getSignalColor } from '../../utils/signalHelpers';
import { getChainStatus, getEfficiencyColor } from '../../utils/productionChainHelpers';
import { getROIColor } from '../../utils/roiCalculator';
import { getSpecialFeatureColor } from '../../utils/galaxyGenerator';
import { ARTIFACT_RARITY_CONFIGS } from '../../utils/artifactHelpers';
import type { SignalType } from '../gameTypes';
import { colorOverridesToCssVars, installThemeTuning } from '../../features/themeTuning';

/*
 * СНИМОК ПАЛИТРЫ ДО ПЕРЕЕЗДА В ПАРАМЕТРЫ. Значения скопированы из tailwind.config.js,
 * themeColors.ts, icons/palette.ts и chartTheme.ts в том виде, в каком они были литералами.
 * Этот тест — гарантия «никто ничего не настраивал — вид игры не изменился»: значение по
 * умолчанию любого параметра обязано совпасть с тем, что стояло в коде. Менять снимок можно
 * только вместе с осознанной сменой палитры по умолчанию.
 */
const OLD_SCALES = {
  ink: {
    50: '#f8f8f2', 100: '#e4e5ea', 200: '#cbcdd8', 300: '#a6aabd', 400: '#7f849f', 500: '#6272a4',
    600: '#4d5064', 700: '#3d3f4e', 750: '#383a48', 800: '#33353f', 850: '#2d2f3a', 900: '#282a36',
    925: '#242630', 950: '#1e1f28',
  },
  mint: {
    50: '#eafdf1', 100: '#c9fadd', 200: '#9bf4c0', 300: '#6aeda1', 400: '#3ee07f', 500: '#2ecc71',
    600: '#22a75c', 700: '#1c8449', 800: '#19693c', 900: '#165633', 950: '#07301a',
  },
  azure: {
    50: '#effcff', 100: '#d6f7ff', 200: '#b3f0ff', 300: '#8be9fd', 400: '#5ed8f2', 500: '#3dc5de',
    600: '#249fb9', 700: '#1e7e93', 800: '#1d6678', 900: '#1c5563', 950: '#0b3341',
  },
  rose: {
    50: '#fff1f0', 100: '#ffdedb', 200: '#ffc0bc', 300: '#ff918c', 400: '#ff5555', 500: '#e74c3c',
    600: '#c93a2c', 700: '#a53025', 800: '#872a22', 900: '#702622', 950: '#3d100c',
  },
  amber: {
    50: '#fff9ee', 100: '#ffefd2', 200: '#ffdda5', 300: '#ffb86c', 400: '#fca62f', 500: '#f39c12',
    600: '#d17f0b', 700: '#a8610c', 800: '#894e11', 900: '#714111', 950: '#412106',
  },
  violet: {
    50: '#f7f2ff', 100: '#efe5ff', 200: '#dfcdff', 300: '#cdaefb', 400: '#bd93f9', 500: '#a370ef',
    600: '#8b4fe0', 700: '#743cc4', 800: '#6033a0', 900: '#4f2d81', 950: '#301656',
  },
} as const;

// Литералы вне шкал, стоявшие в index.css, EfficiencyScore, GalaxyMap, графиках.
const OLD_EXTRAS = {
  accent_light: '#8bf3b7',
  info_light: '#a7f0ff',
  danger_light: '#ff8080',
  danger_lighter: '#ffa0a0',
  yellow: '#f1fa8c',
  lime: '#a1e245',
  pink: '#ff79c6',
} as const;

// Литералы вне шкал из окна размещения, сигналов, галактик, артефактов и плитки баланса.
const OLD_SETS = {
  placement: {
    good: '#90ee90',
    bonus: '#00ff00',
    penalty: '#ff0000',
    caution: '#ffaa00',
    note: '#00ffff',
    disabled_bg: '#555555', // было '#555'
    disabled_text: '#888888', // было '#888'
  },
  signal: { lucky_find: '#ff9ed6', time_warp: '#38bdf8' },
  galaxy_feature: {
    black_hole: '#8b00ff',
    nebula: '#00ffff',
    quasar: '#ffff00',
    ruins: '#ff8c00',
    none: '#4a90e2',
  },
  // Было в верхнем регистре ('#9CA3AF'): регистр hex на цвет не влияет.
  rarity: {
    common: '#9ca3af',
    rare: '#3b82f6',
    epic: '#8b5cf6',
    legendary: '#f59e0b',
    mythic: '#ef4444',
  },
  // Было rgba(34, 197, 94, 0.2) и rgba(239, 68, 68, 0.2).
  pnl: { profit: '#22c55e', loss: '#ef4444' },
} as const;

// Прежний THEME_COLORS (только поля, которые стали параметрами).
const OLD_MAP = {
  cyberBlack: 0x1e1f28,
  cyberDark: 0x282a36,
  cyberGray: 0x4f515c,
  cyberGreen: 0x3ee07f,
  cyberBlue: 0x8be9fd,
  cyberRed: 0xff5555,
  cyberYellow: 0xffb86c,
  cyberText: 0xf8f8f2,
  purple: 0xbd93f9,
} as const;

// Прежний P из icons/palette.ts.
const OLD_ICONS = {
  green: '#2ecc71',
  red: '#e74c3c',
  orange: '#f39c12',
  yellow: '#f1c40f',
  blue: '#3aa1e0',
  white: '#e8e6e3',
  grey: '#8b8d84',
  dark: '#55574f',
} as const;

const OLD_PIE = [
  '#3ee07f', '#8be9fd', '#ffb86c', '#ff5555', '#bd93f9',
  '#f1fa8c', '#ff79c6', '#a1e245', '#3dc5de', '#a370ef',
];

// Прежние литералы createResourceDistributionData / createEnergyConsumptionData.
const OLD_RESOURCE_DISTRIBUTION = [
  '#3ee07f', '#8be9fd', '#ffb86c', '#ff5555', '#bd93f9',
  '#3dc5de', '#ff79c6', '#a1e245', '#f39c12', '#a370ef',
];
const OLD_ENERGY_CONSUMPTION = [
  '#ff5555', '#f39c12', '#ffb86c', '#f1fa8c', '#a1e245',
  '#3ee07f', '#3dc5de', '#8be9fd', '#bd93f9', '#ff79c6',
];

/*
 * Прежние значения токенов tailwind.config.js, которые НЕ являются самими шкалами: legacy cyber-*,
 * семантические surface/edge/content и «мягкие» тона. Непрозрачные — hex, с прозрачностью —
 * строкой, как они были записаны.
 */
const OLD_TOKENS: Record<string, string> = {
  'cyber-black': '#1e1f28',
  'cyber-darker': '#242630',
  'cyber-dark': '#2d2f3a',
  'cyber-gray.DEFAULT': '#3d3f4e',
  'cyber-gray.100': '#e4e5ea',
  'cyber-gray.200': '#cbcdd8',
  'cyber-gray.300': '#a6aabd',
  'cyber-gray.400': '#7f849f',
  'cyber-gray.500': '#6272a4',
  'cyber-gray.600': '#4d5064',
  'cyber-gray.700': '#3d3f4e',
  'cyber-gray.800': '#33353f',
  'cyber-gray.900': '#282a36',
  'cyber-gray-light': '#7f849f',
  'cyber-green.DEFAULT': '#3ee07f',
  'cyber-green.400': '#3ee07f',
  'cyber-green.600': '#22a75c',
  'cyber-blue': '#5ed8f2',
  'cyber-red': '#ff5555',
  'cyber-yellow': '#ffb86c',
  'cyber-purple': '#bd93f9',
  'cyber-text': '#f8f8f2',
  'cyber-text-dim': '#a6aabd',
  'cyber-border': '#3d3f4e',
  'cyber-muted': '#7f849f',
  'cyber-accent': '#3ee07f',
  'cyber-bg-dark': '#282a36',
  'surface.base': '#1e1f28',
  'surface.1': '#242630',
  'surface.2': '#2d2f3a',
  'surface.3': '#33353f',
  'surface.4': '#383a48',
  'surface.raised': '#3d3f4e',
  'edge.subtle': 'rgb(248 248 242 / 0.07)',
  'edge.DEFAULT': '#3d3f4e',
  'edge.strong': '#4d5064',
  'edge.accent': 'rgb(62 224 127 / 0.35)',
  'content.primary': '#f8f8f2',
  'content.secondary': '#cbcdd8',
  'content.muted': '#a6aabd',
  'content.faint': '#7f849f',
  'content.inverse': '#1e1f28',
  'accent.DEFAULT': '#3ee07f',
  'accent.hover': '#6aeda1',
  'accent.press': '#2ecc71',
  'accent.soft': 'rgb(62 224 127 / 0.12)',
  'info.DEFAULT': '#5ed8f2',
  'info.soft': 'rgb(94 216 242 / 0.12)',
  'success.DEFAULT': '#3ee07f',
  'success.soft': 'rgb(62 224 127 / 0.12)',
  'warning.DEFAULT': '#ffb86c',
  'warning.soft': 'rgb(255 184 108 / 0.12)',
  'danger.DEFAULT': '#ff5555',
  'danger.soft': 'rgb(255 85 85 / 0.12)',
};

// Какой шкалой стали стандартные семейства Tailwind.
const FAMILY_ALIASES: Record<string, keyof typeof OLD_SCALES> = {
  ink: 'ink', gray: 'ink', slate: 'ink', zinc: 'ink', neutral: 'ink', stone: 'ink',
  green: 'mint', emerald: 'mint', lime: 'mint', teal: 'mint',
  cyan: 'azure', blue: 'azure', sky: 'azure',
  indigo: 'violet', purple: 'violet', violet: 'violet', fuchsia: 'violet',
  red: 'rose', rose: 'rose', pink: 'rose',
  yellow: 'amber', amber: 'amber', orange: 'amber',
};

// ---------------------------------------------------------------------------
// Разрешение CSS-строк в значения по умолчанию — «что увидит браузер без правок»
// ---------------------------------------------------------------------------

const ROOT_DEFAULTS = uiCssDefaults();

function tripleToHex(triple: string): string {
  return `#${triple
    .split(' ')
    .map((n) => Number(n).toString(16).padStart(2, '0'))
    .join('')}`;
}

/** `var(--c-ink-50)` → `248 248 242` по :root, который выписывает tailwind.config.js. */
function substituteRootVars(css: string): string {
  return css.replace(/var\((--c-[a-z0-9-]+)\)/g, (_m, name: string) => {
    const v = ROOT_DEFAULTS[name];
    if (!v) throw new Error(`нет значения по умолчанию для ${name}`);
    return v;
  });
}

/** Строка цвета из cssColor() → hex, который покажет браузер без правок. */
function resolveCss(css: string): string {
  const fallback = /^var\(--c-[a-z0-9-]+, (#[0-9a-f]{6})\)$/.exec(css);
  if (fallback) return fallback[1];
  const triple = /^rgb\((\d+ \d+ \d+)\)$/.exec(substituteRootVars(css));
  if (triple) return tripleToHex(triple[1]);
  throw new Error(`не разобрать цвет: ${css}`);
}

/** Значение из конфига Tailwind → hex (для `<alpha-value>`) или строка с прозрачностью. */
function resolveTailwind(value: string): string {
  const s = substituteRootVars(value);
  const opaque = /^rgb\((\d+ \d+ \d+) \/ <alpha-value>\)$/.exec(s);
  return opaque ? tripleToHex(opaque[1]) : s;
}

function flatten(obj: Record<string, unknown>, prefix = ''): Array<[string, unknown]> {
  const out: Array<[string, unknown]> = [];
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object') out.push(...flatten(v as Record<string, unknown>, path));
    else out.push([path, v]);
  }
  return out;
}

interface TailwindConfigShape {
  theme: {
    extend: {
      colors: Record<string, unknown>;
      ringColor: Record<string, string>;
      boxShadow: Record<string, string>;
      backgroundImage: Record<string, string>;
      keyframes: Record<string, Record<string, Record<string, string>>>;
    };
  };
  plugins: Array<(api: { addBase: (base: Record<string, Record<string, string>>) => void }) => void>;
}

async function loadTailwindConfig(): Promise<TailwindConfigShape> {
  // Динамический импорт по вычисленному пути: у конфига нет типов, а allowJs в проекте выключен.
  // Путь, а не URL: vite не раскодирует %D0%9C… и не находит файл в папке с кириллицей или пробелом.
  const file = fileURLToPath(new URL('../../../tailwind.config.js', import.meta.url));
  const mod = (await import(/* @vite-ignore */ file)) as { default: TailwindConfigShape };
  return mod.default;
}

afterEach(() => {
  setTuningOverrides({});
});

// ---------------------------------------------------------------------------

describe('значения по умолчанию совпадают с палитрой до переезда', () => {
  it('шкалы интерфейса: и palette.defaults.js, и параметры', () => {
    expect(UI_SCALES).toEqual(OLD_SCALES);
    for (const [scale, steps] of Object.entries(OLD_SCALES)) {
      for (const [step, hex] of Object.entries(steps)) {
        const param = (UI_COLOR as unknown as Record<string, Record<string, { default: string; key: string }>>)[
          scale
        ][step];
        expect(param.default, `${scale}.${step}`).toBe(hex);
        expect(param.key).toBe(`color.ui.${scale}.${step}`);
      }
    }
  });

  it('дополнительные оттенки', () => {
    for (const [name, hex] of Object.entries(OLD_EXTRAS)) {
      expect(UI_EXTRA[name as keyof typeof OLD_EXTRAS].default, name).toBe(hex);
    }
  });

  it('палитра карты: THEME_COLORS без правок отдаёт прежние числа', () => {
    for (const [field, num] of Object.entries(OLD_MAP)) {
      expect(THEME_COLORS[field as keyof typeof OLD_MAP], field).toBe(num);
    }
  });

  it('палитра значков', () => {
    for (const [name, hex] of Object.entries(OLD_ICONS)) {
      expect(ICON_COLOR[name as keyof typeof OLD_ICONS].default, name).toBe(hex);
      expect(resolveCss(P[name as keyof typeof OLD_ICONS]), name).toBe(hex);
    }
  });

  it('графики', () => {
    expect(resolveCss(AXIS_STROKE)).toBe('#7f849f');
    expect(resolveCss(GRID_STROKE)).toBe('#3d3f4e');
    expect(resolveCss(DEFAULT_SERIES_COLOR)).toBe('#3ee07f');
    expect(DEFAULT_PIE_COLORS.map(resolveCss)).toEqual(OLD_PIE);
    expect(CHART_COLOR.series.map((p) => p.default)).toEqual(OLD_PIE);
    expect(RESOURCE_DISTRIBUTION_COLORS.map(resolveCss)).toEqual(OLD_RESOURCE_DISTRIBUTION);
    expect(ENERGY_CONSUMPTION_COLORS.map(resolveCss)).toEqual(OLD_ENERGY_CONSUMPTION);
  });

  it('наборы вне шкал', () => {
    expect(UI_SETS).toEqual(OLD_SETS);
    for (const [set, colors] of Object.entries(OLD_SETS)) {
      for (const [name, hex] of Object.entries(colors)) {
        const param = (UI_SET as unknown as Record<string, Record<string, { default: string }>>)[set][name];
        expect(param.default, `${set}.${name}`).toBe(hex);
      }
    }
  });

  it('функции цвета в core и utils отдают прежние hex', () => {
    expect(['excellent', 'very_good', 'good', 'fair', 'poor'].map((c) => getCreditScoreColor(c as never))).toEqual([
      '#3ee07f', '#a1e245', '#f1fa8c', '#f39c12', '#ff5555',
    ]);
    expect(([1, 2, 3, 4, 5] as const).map((l) => getRiskLevelColor(l))).toEqual([
      '#3ee07f', '#a1e245', '#f1fa8c', '#f39c12', '#ff5555',
    ]);
    expect((['low', 'medium', 'high', 'critical'] as const).map(getSeverityColor)).toEqual([
      '#3ee07f', '#f1fa8c', '#f39c12', '#ff5555',
    ]);
    expect((['excellent', 'good', 'average', 'poor', 'negative'] as const).map(getProfitabilityColor)).toEqual([
      '#3ee07f', '#a1e245', '#f1fa8c', '#f39c12', '#ff5555',
    ]);
    const signals: SignalType[] = [
      'resource_cache', 'production_boost', 'research_burst', 'energy_surge', 'lucky_find', 'time_warp', 'golden_comet',
    ];
    expect(signals.map(getSignalColor)).toEqual([
      '#6aeda1', '#ffb86c', '#a7f0ff', '#cdaefb', '#ff9ed6', '#38bdf8', '#ffb86c',
    ]);
    expect(getSignalColor('unknown' as SignalType)).toBe('#7f849f');
    expect([0.95, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4].map(getEfficiencyColor)).toEqual([
      '#6aeda1', '#6aeda1', '#ffb86c', '#ffb86c', '#fca62f', '#fca62f', '#ff5555',
    ]);
    expect([0.95, 0.8, 0.6, 0.1].map((efficiency) => getChainStatus({ efficiency } as never))).toEqual([
      { label: 'Отлично', color: '#6aeda1' },
      { label: 'Хорошо', color: '#ffb86c' },
      { label: 'Удовлетворительно', color: '#fca62f' },
      { label: 'Плохо', color: '#ff5555' },
    ]);
    expect([60, 50, 30, 20, 10, 5, 1, 0, -5].map(getROIColor)).toEqual([
      '#3ee07f', '#3ee07f', '#a1e245', '#a1e245', '#f1fa8c', '#f1fa8c', '#f39c12', '#ff5555', '#ff5555',
    ]);
    expect((['black_hole', 'nebula', 'quasar', 'ruins', 'none'] as const).map((f) => getSpecialFeatureColor(f as never))).toEqual([
      '#8b00ff', '#00ffff', '#ffff00', '#ff8c00', '#4a90e2',
    ]);
    expect(Object.values(ARTIFACT_RARITY_CONFIGS).map((c) => c.color)).toEqual([
      '#9ca3af', '#3b82f6', '#8b5cf6', '#f59e0b', '#ef4444',
    ]);
  });

  it('режимы и приоритеты зданий', () => {
    expect(Object.values(BUILDING_MODES).map((m) => m.color)).toEqual([
      '#8be9fd', '#ff5555', '#3ee07f', '#7f849f', '#ffb86c',
    ]);
    expect(Object.values(PRIORITY_LABELS).map((p) => p.color)).toEqual([
      '#7f849f', '#8be9fd', '#3ee07f', '#ffb86c', '#ff5555',
    ]);
  });
});

describe('tailwind.config.js', () => {
  it('ни одного цвета hex: всё ссылается на --c-* и разрешается в прежние значения', async () => {
    const config = await loadTailwindConfig();
    const colors = config.theme.extend.colors;
    for (const [path, value] of flatten(colors)) {
      expect(typeof value, path).toBe('string');
      expect(value as string, path).toMatch(/var\(--c-/);
    }
    // Семейства Tailwind — это шкалы.
    for (const [family, scale] of Object.entries(FAMILY_ALIASES)) {
      const resolved = Object.fromEntries(
        Object.entries(colors[family] as Record<string, string>).map(([k, v]) => [k, resolveTailwind(v)]),
      );
      expect(resolved, family).toEqual(
        Object.fromEntries(Object.entries(OLD_SCALES[scale]).map(([k, v]) => [k, v])),
      );
    }
    // Legacy- и семантические токены.
    const flat = Object.fromEntries(flatten(colors));
    for (const [path, old] of Object.entries(OLD_TOKENS)) {
      expect(resolveTailwind(flat[path] as string), path).toBe(old);
    }
  });

  it('тени, градиенты и кольцо по умолчанию дают прежние строки', async () => {
    const { boxShadow, backgroundImage, keyframes, ringColor } = (await loadTailwindConfig()).theme.extend;
    expect(substituteRootVars(boxShadow['glow-accent'])).toBe('0 0 0 1px rgb(62 224 127 / 0.45)');
    expect(substituteRootVars(boxShadow['glow-info'])).toBe('0 0 0 1px rgb(94 216 242 / 0.45)');
    expect(substituteRootVars(boxShadow['glow-danger'])).toBe('0 0 0 1px rgb(255 85 85 / 0.45)');
    expect(substituteRootVars(backgroundImage['grid-fade'])).toBe(
      'linear-gradient(to bottom, rgb(248 248 242 / 0.03), transparent 60%)',
    );
    expect(substituteRootVars(backgroundImage['accent-sheen'])).toBe(
      'linear-gradient(180deg, rgb(62 224 127 / 0.14), rgb(62 224 127 / 0.06))',
    );
    expect(substituteRootVars(backgroundImage['danger-sheen'])).toBe(
      'linear-gradient(180deg, rgb(255 85 85 / 0.14), rgb(255 85 85 / 0.06))',
    );
    expect(substituteRootVars(keyframes['pulse-glow']['0%, 100%'].boxShadow)).toBe(
      '0 0 0 1px rgb(62 224 127 / 0.25)',
    );
    expect(substituteRootVars(keyframes['pulse-glow']['50%'].boxShadow)).toBe('0 0 0 1px rgb(62 224 127 / 0.7)');
    // Прежний дефолт Tailwind: colors.blue.500 (= azure 500) при прозрачности 0.5.
    expect(substituteRootVars(ringColor.DEFAULT)).toBe('rgb(61 197 222 / 0.5)');
  });

  it('плагин выписывает в :root тройку для каждого параметра интерфейса', async () => {
    const config = await loadTailwindConfig();
    const bases: Array<Record<string, Record<string, string>>> = [];
    for (const plugin of config.plugins) plugin({ addBase: (b) => bases.push(b) });
    const root = Object.assign({}, ...bases.map((b) => b[':root'] ?? {})) as Record<string, string>;
    const uiParams = listTuningParams().filter((p) => p.key.startsWith('color.ui.'));
    // 6 шкал + доп. оттенки + наборы вне шкал (окно размещения 7, сигналы 2, галактики 5, редкость 5, баланс 2).
    expect(uiParams.length).toBe(14 + 11 * 5 + 7 + 21);
    for (const p of uiParams) {
      expect(root[colorCssVar(p.key)], p.key).toBe(hexToRgbTriple(p.default as string));
    }
  });
});

/*
 * index.css читается с диска, а не импортом `?raw`: vitest отдаёт CSS-модули пустой строкой, и
 * проверки ниже прошли бы на пустом тексте. Спецификатор `node:fs` собран в рантайме — в
 * tsconfig приложения нет типов Node, а тянуть их ради одного теста незачем.
 */
async function readCss(relative: string): Promise<string> {
  const fsModule = 'node:fs';
  const fs = (await import(/* @vite-ignore */ fsModule)) as {
    readFileSync(path: URL, encoding: 'utf8'): string;
  };
  return fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
}
const readIndexCss = () => readCss('../../index.css');

describe('index.css', async () => {
  const indexCss = await readIndexCss();
  const withoutComments = indexCss.replace(/\/\*[\s\S]*?\*\//g, '');

  it('файл прочитан целиком', () => {
    expect(withoutComments.length).toBeGreaterThan(10_000);
  });

  it('прежние hex-переменные выражены через ступени шкалы', () => {
    for (const step of Object.keys(OLD_SCALES.ink)) {
      expect(withoutComments).toContain(`--ink-${step}: rgb(var(--c-ink-${step}));`);
    }
    expect(withoutComments).toContain('--accent: rgb(var(--c-mint-400));');
    expect(withoutComments).toContain('--info: rgb(var(--c-azure-400));');
    expect(withoutComments).toContain('--warning: rgb(var(--c-amber-300));');
    expect(withoutComments).toContain('--danger: rgb(var(--c-rose-400));');
    expect(withoutComments).toContain('--special: rgb(var(--c-violet-400));');
  });

  // Сторож на будущее: литерал цвета в index.css не перекрасится из редактора.
  it('в правилах нет цветовых литералов, кроме чёрного теней', () => {
    expect(withoutComments.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([]);
    const rgbLiterals = withoutComments.match(/rgba?\(\s*\d[^)]*\)/g) ?? [];
    expect(rgbLiterals.filter((s) => !/^rgba?\(\s*0[ ,]+0[ ,]+0\b/.test(s))).toEqual([]);
  });

  it('все --c-*, на которые ссылается index.css, существуют', () => {
    const refs = new Set([...withoutComments.matchAll(/var\((--c-[a-z0-9-]+)\)/g)].map((m) => m[1]));
    expect(refs.size).toBeGreaterThan(20);
    for (const name of refs) expect(ROOT_DEFAULTS[name], name).toBeDefined();
  });
});

// Стили интерфейса (hud.css) — под тем же сторожем: литерал там не перекрасился бы ни палитрой,
// ни опорами стиля из вкладки «Интерфейс».
describe('styles/hud.css', async () => {
  const hudCss = (await readCss('../../styles/hud.css')).replace(/\/\*[\s\S]*?\*\//g, '');

  it('файл прочитан и задаёт все стили HUD', () => {
    expect(hudCss).toContain("[data-hud='command']");
    expect(hudCss).toContain("[data-hud='atlas']");
    expect(hudCss).toContain("[data-hud='steel']");
  });

  it('в правилах нет цветовых литералов, кроме чёрного теней', () => {
    expect(hudCss.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([]);
    const rgbLiterals = hudCss.match(/rgba?\(\s*\d[^)]*\)/g) ?? [];
    expect(rgbLiterals.filter((s) => !/^rgba?\(\s*0[ ,]+0[ ,]+0\b/.test(s))).toEqual([]);
  });

  it('все --c-*, на которые ссылается hud.css, существуют', () => {
    const refs = new Set([...hudCss.matchAll(/var\((--c-[a-z0-9-]+)\)/g)].map((m) => m[1]));
    expect(refs.size).toBeGreaterThan(10);
    for (const name of refs) expect(ROOT_DEFAULTS[name], name).toBeDefined();
  });
});

describe('реестр', () => {
  it('у каждого цвета своя CSS-переменная — без столкновений имён', () => {
    const colorParams = listTuningParams().filter((p) => p.kind === 'color' && p.key.startsWith('color.'));
    const names = colorParams.map((p) => colorCssVar(p.key));
    expect(new Set(names).size).toBe(names.length);
  });

  it('группы редактора', () => {
    const groups = new Set(listTuningParams().filter((p) => p.kind === 'color').map((p) => p.group));
    expect([...groups].sort()).toEqual(['Цвета графиков', 'Цвета иконок', 'Цвета интерфейса', 'Цвета карты'].sort());
  });
});

describe('правка применяется', () => {
  it('canvas: THEME_COLORS и цвета режимов читают правку в момент обращения', () => {
    setTuningOverrides({ 'color.map.red': '#123456', 'color.ui.rose.400': '#abcdef' });
    expect(THEME_COLORS.cyberRed).toBe(0x123456);
    expect(BUILDING_MODES.overclock.color).toBe('#abcdef');
    expect(PRIORITY_LABELS[5].color).toBe('#abcdef');
    expect(getSeverityColor('critical')).toBe('#abcdef');
    setTuningOverrides({ 'color.ui.rarity.epic': '#010101', 'color.ui.galaxy_feature.nebula': '#020202' });
    expect(ARTIFACT_RARITY_CONFIGS.epic.color).toBe('#010101');
    expect(getSpecialFeatureColor('nebula')).toBe('#020202');
    setTuningOverrides({});
    expect(THEME_COLORS.cyberRed).toBe(0xff5555);
  });

  it('cssColor: тройка для интерфейса, hex с запасным значением для остальных', () => {
    expect(cssColor(UI_COLOR.ink[50])).toBe('rgb(var(--c-ink-50))');
    expect(cssColor(UI_COLOR.amber[300], HEX_ALPHA_20)).toBe(`rgb(var(--c-amber-300) / ${0x20 / 255})`);
    expect(cssColor(UI_EXTRA.danger_light)).toBe('rgb(var(--c-extra-danger-light))');
    expect(cssColor(CHART_COLOR.axis)).toBe('var(--c-chart-axis, #7f849f)');
    expect(cssColor(MAP_COLOR.backdrop)).toBe('var(--c-map-backdrop, #1e1f28)');
  });

  it('переменные DOM: только отличия от умолчания, в нужном формате', () => {
    const vars = colorOverridesToCssVars({
      'color.ui.ink.50': '#FFFFFF',
      'color.chart.axis': '#aabbcc',
      'color.ui.mint.400': '#3ee07f', // совпадает с умолчанием — переменная не нужна
      'color.icon.red': 'красный', // не цвет — пропускаем
      'combat.wave_interval': 60, // не цвет
    });
    expect(Object.fromEntries(vars)).toEqual({
      '--c-ink-50': '255 255 255',
      '--c-chart-axis': '#aabbcc',
    });
  });

  it('installThemeTuning ставит и снимает переменные вслед за правками', () => {
    const calls: string[] = [];
    const target = {
      setProperty: (name: string, value: string) => void calls.push(`set ${name}=${value}`),
      removeProperty: (name: string) => {
        calls.push(`remove ${name}`);
        return '';
      },
    };
    setTuningOverrides({ 'color.ui.azure.400': '#010203' });
    const dispose = installThemeTuning(target);
    expect(calls).toEqual(['set --c-azure-400=1 2 3']);

    setTuningOverrides({ 'color.ui.azure.400': '#010203', 'color.icon.green': '#00ff00' });
    // Неизменившаяся переменная повторно не пишется: каждый setProperty на <html> — пересчёт стилей.
    expect(calls.slice(1)).toEqual(['set --c-icon-green=#00ff00']);

    setTuningOverrides({});
    expect(calls.slice(2).sort()).toEqual(['remove --c-azure-400', 'remove --c-icon-green']);

    dispose();
    setTuningOverrides({ 'color.ui.azure.400': '#010203' });
    expect(calls.length).toBe(4);
  });
});
