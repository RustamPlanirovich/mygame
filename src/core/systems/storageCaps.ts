/**
 * ВМЕСТИМОСТЬ СКЛАДОВ — таблица «ресурс → лимит» и её кэш (аудит 12.2026, п. 79).
 *
 * Лимит — это базовая вместимость плюс вклад каждого склада на карте с учётом его уровня, всё на
 * множитель исследований. Между постройками, улучшениями и правками баланса таблица не меняется,
 * а считалась она каждым шагом: на базе в 400 зданий — сотни складов по сотне ресурсов каждый,
 * около десятой части шага.
 *
 * КЛЮЧ КЭША — ВСЁ, ИЗ ЧЕГО ТАБЛИЦА СЧИТАЕТСЯ, а не признак «что-то построили»: клетки, их уровни и работы,
 * каталог зданий, оба множителя и версия правок редактора игры (базовая вместимость — параметры
 * админки, tuneRecord в gameStore). Поэтому сбрасывать кэш не нужно ниоткуда: загрузка сейва,
 * снос, новая политика, ползунок администратора меняют ключ сами. Объекты сравниваются по ссылке —
 * стор на каждое изменение создаёт новые, на месте их никто не правит.
 *
 * Помним только последнюю таблицу: игра на экране одна, и шаг за шагом спрашивает одно и то же.
 */

import type Decimal from 'break_eternity.js';
import { D } from '../math/format';
import type { Building, ResourceType } from '../gameTypes';
import { getTuningVersion } from '../tuning/tuning';
import type { TileJobs } from './construction';
import { expandWarehouseProductionMultipliers } from './storageNetwork';

export type StorageCaps = Record<ResourceType, Decimal>;

export interface StorageCapsInput {
  /** Каталог: вклад здания лежит в `productionMultipliers`. */
  buildings: Building[];
  /** Клетки: `"x,y"` → id здания. */
  tiles: Record<string, string>;
  tileLevels: Record<string, number>;
  /** Работы на клетках: недостроенный склад места не даёт (bigplan 71). */
  tileJobs?: TileJobs;
  /** Множитель вместимости от исследований — на все ресурсы. */
  capsMultiplier: Decimal;
  /** «Удвоенные аккумуляторы» политик и «Максимум энергии» артефактов — только на энергию. */
  energyMultiplier: number;
}

export function computeStorageCaps(base: StorageCaps, input: StorageCapsInput): StorageCaps {
  const { buildings, tiles, tileLevels, tileJobs, capsMultiplier, energyMultiplier } = input;

  // Всегда от базовых значений: таблица не должна накапливаться.
  const caps: StorageCaps = { ...base };

  const tilesById = new Map<string, string[]>();
  for (const key in tiles) {
    if (tileJobs?.[key]?.kind === 'build') continue;
    const list = tilesById.get(tiles[key]);
    if (list) list.push(key);
    else tilesById.set(tiles[key], [key]);
  }

  // Вместимость здания × уровень клетки (Фаза 8.5).
  for (const b of buildings) {
    if (!b.productionMultipliers) continue;
    const keys = tilesById.get(b.id);
    if (!keys) continue;
    const perLevel = Object.entries(expandWarehouseProductionMultipliers(b.id, b.productionMultipliers, base));
    for (const key of keys) {
      const level = tileLevels[key] || 1;
      for (const [res, amount] of perLevel) {
        const r = res as ResourceType;
        if (!caps[r]) continue;
        caps[r] = caps[r].add(D(amount).mul(level));
      }
    }
  }

  if (energyMultiplier !== 1 && caps.energy) caps.energy = caps.energy.mul(energyMultiplier);
  for (const r of Object.keys(caps) as ResourceType[]) caps[r] = caps[r].mul(capsMultiplier);
  return caps;
}

/** Таблица лимитов с памятью на последний вопрос. Возвращённый объект менять нельзя. */
export function createStorageCaps(base: StorageCaps): (input: StorageCapsInput) => Readonly<StorageCaps> {
  let last: { input: StorageCapsInput; tuning: number; caps: StorageCaps } | null = null;
  return (input) => {
    const tuning = getTuningVersion();
    if (
      last &&
      last.tuning === tuning &&
      last.input.tiles === input.tiles &&
      last.input.tileLevels === input.tileLevels &&
      last.input.tileJobs === input.tileJobs &&
      last.input.buildings === input.buildings &&
      last.input.energyMultiplier === input.energyMultiplier &&
      last.input.capsMultiplier.eq(input.capsMultiplier)
    ) {
      return last.caps;
    }
    const caps = computeStorageCaps(base, input);
    last = { input, tuning, caps };
    return caps;
  };
}
