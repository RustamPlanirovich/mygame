/*
 * Типы для palette.defaults.js. Сам файл — JavaScript, потому что его грузит tailwind.config.js
 * (почему — в шапке palette.defaults.js); allowJs в проекте выключен, и без этих объявлений
 * TypeScript не пустил бы импорт из colorParams.ts.
 *
 * Ступени перечислены явно, а не `Record<string, string>`: опечатка `UI_COLOR.ink[55]` должна
 * быть ошибкой типов, а не молчаливым undefined.
 */

export type InkStep = 50 | 100 | 200 | 300 | 400 | 500 | 600 | 700 | 750 | 800 | 850 | 900 | 925 | 950;
export type AccentStep = 50 | 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900 | 950;

export interface UiScales {
  readonly ink: Readonly<Record<InkStep, string>>;
  readonly mint: Readonly<Record<AccentStep, string>>;
  readonly azure: Readonly<Record<AccentStep, string>>;
  readonly rose: Readonly<Record<AccentStep, string>>;
  readonly amber: Readonly<Record<AccentStep, string>>;
  readonly violet: Readonly<Record<AccentStep, string>>;
}

export type UiScaleName = keyof UiScales;
export type UiStep<S extends UiScaleName> = keyof UiScales[S] & number;

export type UiExtraName =
  | 'accent_light'
  | 'info_light'
  | 'danger_light'
  | 'danger_lighter'
  | 'yellow'
  | 'lime'
  | 'pink';

export interface UiSets {
  readonly placement: Readonly<
    Record<'good' | 'bonus' | 'penalty' | 'caution' | 'note' | 'disabled_bg' | 'disabled_text', string>
  >;
  readonly signal: Readonly<Record<'lucky_find' | 'time_warp', string>>;
  readonly galaxy_feature: Readonly<Record<'black_hole' | 'nebula' | 'quasar' | 'ruins' | 'none', string>>;
  readonly rarity: Readonly<Record<'common' | 'rare' | 'epic' | 'legendary' | 'mythic', string>>;
  readonly pnl: Readonly<Record<'profit' | 'loss', string>>;
}

export type UiSetName = keyof UiSets;

export declare const UI_SCALES: UiScales;
export declare const UI_SETS: UiSets;
export declare const UI_EXTRAS: Readonly<Record<UiExtraName, string>>;

export declare function uiScaleKey(scale: UiScaleName, step: number | string): string;
export declare function uiExtraKey(name: UiExtraName): string;
export declare function uiSetKey(set: UiSetName, name: string): string;
export declare function colorCssVar(key: string): string;
export declare function isRgbTripleColorKey(key: string): boolean;
export declare function hexToRgbTriple(hex: string): string;
export declare function uiCssDefaults(): Record<string, string>;
