/**
 * РЕЖИМ, АВТОПРОДАЖА И ПРАВИЛА СРАЗУ МНОГИМ ЗДАНИЯМ (bigplan 77).
 *
 * Перевести пятнадцать майнеров в «Экономию» стоило сорока пяти нажатий: режим жил только внутри клетки, а
 * панель выделения умела всё, кроме него. Здесь — чистая часть: какие клетки изменятся и что в них станет.
 * Клетка, где менять нечего, сохраняет прежнюю ссылку и в счёт не идёт.
 */
import type { GameState } from '../gameTypes';
import { BUILDING_MODES, createDefaultTileSettings, type BuildingMode, type TileBuildingSettings } from '../gameTypes.buildings';
import { isBuildingDisableable } from '../constants/buildingCategories';
import { plural } from '../i18n/plural';
import { rulesOf } from './buildingRules';

type Settings = NonNullable<GameState['grid']['tileSettings']>;
type Field = { tiles: Record<string, string>; tileSettings?: Settings };

/** Что раздаём: режим работы, автопродажу или правила. */
export type SettingsPart = 'mode' | 'autoSell' | 'rules';

export interface BulkSettings {
  settings: Settings;
  /** Сколько клеток изменилось. */
  changed: number;
}

/** Режим есть только у тех, кого можно остановить: склады и станции его не знают. */
export const hasWorkMode = isBuildingDisableable;

export const modeOf = (settings: Settings | undefined, key: string): BuildingMode => settings?.[key]?.mode ?? 'normal';

function patchAll(field: Field, keys: readonly string[], patch: (own: TileBuildingSettings) => Partial<TileBuildingSettings> | null): BulkSettings {
  const settings: Settings = { ...field.tileSettings };
  let changed = 0;
  for (const key of keys) {
    const id = field.tiles[key];
    if (!id) continue;
    const own = settings[key] ?? createDefaultTileSettings(key, id);
    const next = patch(own);
    if (!next) continue;
    settings[key] = { ...own, ...next };
    changed += 1;
  }
  return { settings, changed };
}

/** Один режим на все клетки, у которых он бывает. */
export const spreadMode = (field: Field, keys: readonly string[], mode: BuildingMode): BulkSettings =>
  patchAll(field, keys.filter((key) => hasWorkMode(field.tiles[key])), (own) => (own.mode === mode ? null : { mode }));

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Клетки такого же здания, кроме самой `from`. */
export const siblingsOf = (tiles: Record<string, string>, from: string): string[] =>
  Object.keys(tiles).filter((key) => key !== from && tiles[key] === tiles[from]);

/** Раздать одну часть настроек клетки `from` всем таким же зданиям. */
export function copySettings(field: Field, from: string, part: SettingsPart): BulkSettings {
  const id = field.tiles[from];
  if (!id) return { settings: field.tileSettings ?? {}, changed: 0 };
  const source = field.tileSettings?.[from] ?? createDefaultTileSettings(from, id);
  const keys = siblingsOf(field.tiles, from);
  if (part === 'mode') return spreadMode(field, keys, source.mode);
  if (part === 'autoSell') {
    // Выключенная и ни разу не тронутая — одно и то же: иначе «применить» меняло бы то, чего не видно.
    const live = (own: TileBuildingSettings) => own.autoSell.filter((c) => c.enabled);
    return patchAll(field, keys, (own) => (same(live(own), live(source)) ? null : { autoSell: source.autoSell }));
  }
  const rules = rulesOf(source);
  return patchAll(field, keys, (own) => (same(rulesOf(own), rules) ? null : { rules, conditions: undefined }));
}

/** Сколько клеток в каждом режиме: «форсаж ×6» в списке и число на кнопке режима. */
export function countModes(field: Field, keys: readonly string[]): Record<BuildingMode, number> {
  const count: Record<BuildingMode, number> = { normal: 0, overclock: 0, economy: 0 };
  for (const key of keys) if (hasWorkMode(field.tiles[key])) count[modeOf(field.tileSettings, key)] += 1;
  return count;
}

/** «Режим «Экономия»: 15 зданий» — ответ на нажатие: сами здания при этом не меняются на глаз. */
export const bulkSettingsNotice = (part: SettingsPart, count: number, mode: BuildingMode) => ({
  type: 'success' as const,
  title: part === 'mode' ? `Режим «${BUILDING_MODES[mode].name}»` : part === 'autoSell' ? 'Авто-продажа — у всех одна' : 'Правила — у всех одни',
  message: `${count} ${plural(count, 'здание', 'здания', 'зданий')}.`,
});
