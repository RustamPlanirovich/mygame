/**
 * УСЛОВИЯ КЛЕТКИ: какую долю паспортного выпуска здание получает и что её режет.
 *
 * Строка «Эффективность» в инспекторе. Считается той же функцией, что шаг игры (outputMultiplier), с
 * единицей вместо уровня и бонусов: иначе «эффективность» росла бы с каждым улучшением и ничего не
 * говорила о том, хорошо ли здание стоит.
 *
 * Корпус базы — множитель не клетки, а всего шага (dtFacilities), и в этой строке его не было: при
 * разбитой базе и выпуске −40 % панель писала «100 %, все условия в норме» (bigplan 71).
 */

import type { ResourceType } from '../gameTypes';
import { outputMultiplier } from './productionOutput';

export interface TileConditionsInput {
  resource: ResourceType;
  mode: { name: string; productionMultiplier: number };
  energyEfficiency: number;
  pollutionEfficiency: number;
  proximity: number;
  logistics: number;
  culture: number;
  happiness: number;
  /** Множитель прочности корпуса (hullPenalty.ts). Действует и на электростанции. */
  hull: number;
  /** Во сколько раз здание сейчас выпускает больше паспорта своего уровня; не известно — не называем. */
  actual?: number;
}

export interface TileConditions {
  total: number;
  /** Только то, что меняет выпуск: список «всё по 100 %» — шум. */
  factors: Array<{ label: string; value: number }>;
  /**
   * Чем выпуск отличается от паспорта помимо условий: Ядро, рой, исследования, престиж. В итог не входит — им здание
   * не лечат, — но молчать нельзя: рядом с «Эффективность 69 %» стояло «0.80 при паспорте 1.00» (bigplan 77).
   */
  boost: number;
}

/** Меньшее — расхождение отметок времени, а не ускорение: множители шаг записывает раз в секунду. */
const BOOST_NOTICEABLE = 0.02;

/** Полпроцента: загрязнение 99,95 % выводилось как «загрязнение 100 %» и красило полосу. */
const matters = (value: number): boolean => Math.abs(value - 1) >= 0.005;

export function tileConditions(input: TileConditionsInput): TileConditions {
  const isEnergy = input.resource === 'energy';
  const total = outputMultiplier({
    resource: input.resource,
    buildingLevel: 1,
    modeMultiplier: input.mode.productionMultiplier,
    policyBuildingMultiplier: 1,
    evolutionMultiplier: 1,
    energyEfficiency: input.energyEfficiency,
    pollutionEfficiency: input.pollutionEfficiency,
    proximityMultiplier: input.proximity,
    exoticMultiplier: 1,
    galaxyBonus: 1,
    logisticsEfficiency: input.logistics,
    cultureMultiplier: input.culture,
    happinessMultiplier: input.happiness,
  }).toNumber() * input.hull;

  const all: Array<{ label: string; value: number; energyToo?: boolean }> = [
    { label: 'корпус базы', value: input.hull, energyToo: true },
    { label: `режим «${input.mode.name}»`, value: input.mode.productionMultiplier, energyToo: true },
    { label: 'энергосеть', value: input.energyEfficiency },
    { label: 'загрязнение', value: input.pollutionEfficiency },
    { label: 'соседство', value: input.proximity, energyToo: true },
    { label: 'логистика', value: input.logistics },
    { label: 'культура', value: input.culture },
    { label: 'счастье', value: input.happiness },
  ];
  const boost = input.actual !== undefined && input.actual > 0 && total > 0 ? input.actual / total : 1;
  return {
    total,
    boost: Math.abs(boost - 1) >= BOOST_NOTICEABLE ? boost : 1,
    factors: all
      .filter((f) => (f.energyToo || !isEnergy) && matters(f.value))
      .map(({ label, value }) => ({ label, value })),
  };
}
