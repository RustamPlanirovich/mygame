/**
 * ПРАВИЛА БЛИЗОСТИ (синергия соседства).
 *
 * ЧТО БЫЛО СЛОМАНО (Scens/17, §8.5; решение Rustam, чат #639)
 * Правила были ключены английскими именами зданий ('Gas Power Plant', 'Ore Extractor'), а имена
 * в каталоге — русские («Газовая Электростанция v1»). `getProximityRulesForBuilding(name)` не
 * находил ни одного правила, и синергии в игре не было никогда, хотя панель строительства
 * показывала «+15 % здесь», а справка описывала связки. Категории соседей (`targetCategory`)
 * искались подстроками «mine»/«factory» в тех же русских именах — тоже мимо.
 *
 * ТЕПЕРЬ
 * - Ключ — id здания, которое ПОЛУЧАЕТ множитель. Цели (`targetBuildingType`) — тоже id.
 * - Категория соседа выводится из паспорта здания (core/math/proximity.getBuildingCategory),
 *   а не из названия.
 * - Правило даёт что-то только зданию, у которого есть выпуск: множитель близости режет и
 *   растит `production` (core/systems/productionOutput) и урон турели. Поэтому «ауры»
 *   вспомогательных зданий без выпуска (склад, логистический центр) описаны отдельно — как
 *   правила, которые получает каждое здание категории от такого соседа (CATEGORY_PROXIMITY).
 *   Раньше они висели на самом складе («+10 % складу за завод рядом») и не могли дать ничего.
 * - Правила без получателя убраны: у энергохранилища, ускорителя ресурсов и системы охлаждения
 *   выпуска нет, их пользу описывают правила соседей. Очки лабораторий, кредиты ферм и влияние
 *   политцентра считаются по таблице ставок (currencyRates) — множитель доходит до них там.
 *   «Обязательные» правила ('required') у фермы биткоинов (атомная станция — через три эры после
 *   самой фермы) и завода полупроводников тик не исполнял никогда: здание работало и без соседа,
 *   а окно при постановке говорило «требуется». Они убраны, бонусы от охлаждения остались. «Несовместимость»
 *   химзавода с лабораториями стала честным штрафом, который тик применяет.
 *
 * Бонусы одного правила складываются аддитивно (+10 % × 3 = +30 %), разные правила и районы —
 * перемножаются (core/math/proximity).
 */

import type { Building, ProximityRule } from '../gameTypes';
import { getBuildingCategory, type ProximityCategory } from '../math/proximity';

/** Добытчики, которых усиливает ускоритель ресурсов. */
const EXTRACTORS = [
  'miner_mk1',
  'ice_extractor_mk1',
  'carbon_harvester_mk1',
  'gas_well_mk1',
  'oil_well_mk1',
  'copper_mine_mk1',
  'sand_quarry_mk1',
  'chrome_mine_mk1',
  'titanium_mine_mk1',
  'uranium_mine_mk1',
] as const;

const ACCELERATOR_RULE: ProximityRule = {
  type: 'bonus',
  targetBuildingType: 'resource_accelerator_mk1',
  radius: 3,
  multiplier: 1.5,
  maxCount: 1,
  description: 'Ускоритель ресурсов в радиусе 3: +50% добычи',
};

const COOLING = 'cooling_system_mk1';

/** Правила, которые получает конкретное здание (ключ — его id). */
export const BUILDING_PROXIMITY: Record<string, ProximityRule[]> = {
  // ── Энергия ────────────────────────────────────────────────────────────────
  gas_power_plant_mk1: [
    {
      type: 'bonus',
      targetCategory: 'energy',
      radius: 2,
      multiplier: 1.1,
      maxCount: 3,
      description: 'Энергосеть: +10% энергии за каждую соседнюю электростанцию ({count})',
    },
    {
      type: 'bonus',
      targetBuildingType: 'energy_storage_mk1',
      radius: 2,
      multiplier: 1.15,
      maxCount: 2,
      description: 'Энергохранилище рядом: +15% за каждое',
    },
  ],
  fuel_power_plant_mk1: [
    {
      type: 'bonus',
      targetCategory: 'energy',
      radius: 2,
      multiplier: 1.1,
      maxCount: 3,
      description: 'Энергосеть: +10% энергии за каждую соседнюю электростанцию ({count})',
    },
  ],
  solar_panel_mk1: [
    {
      type: 'penalty',
      targetCategory: 'production',
      radius: 1,
      multiplier: 0.9,
      maxCount: 4,
      description: 'Затенение: −10% энергии за каждый завод вплотную ({count})',
    },
  ],

  // ── Добыча: ускоритель ресурсов ────────────────────────────────────────────
  ...Object.fromEntries(EXTRACTORS.map((id) => [id, [ACCELERATOR_RULE]])),

  // ── Переработка ────────────────────────────────────────────────────────────
  steel_smelter_mk1: [
    {
      type: 'bonus',
      targetBuildingType: 'miner_mk1',
      radius: 3,
      multiplier: 1.15,
      maxCount: 2,
      description: 'Шахта рядом: +15% переработки за каждую ({count})',
    },
    {
      type: 'bonus',
      targetBuildingType: COOLING,
      radius: 2,
      multiplier: 1.25,
      maxCount: 1,
      description: 'Система охлаждения: +25% производства',
    },
  ],
  chemical_plant_mk1: [
    {
      type: 'bonus',
      targetCategory: 'production',
      radius: 2,
      multiplier: 1.1,
      maxCount: 3,
      description: 'Промышленная зона: +10% за завод рядом ({count})',
    },
    {
      type: 'penalty',
      targetCategory: 'research',
      radius: 3,
      multiplier: 0.8,
      maxCount: 2,
      description: 'Лаборатории рядом: −20% за каждую — техника безопасности тормозит завод ({count})',
    },
  ],
  semiconductor_factory_mk1: [
    {
      type: 'bonus',
      targetBuildingType: COOLING,
      radius: 2,
      multiplier: 1.3,
      maxCount: 2,
      description: 'Охлаждение: +30% производства за систему ({count})',
    },
  ],
  recycler_mk1: [
    {
      type: 'bonus',
      targetCategory: 'production',
      radius: 3,
      multiplier: 1.1,
      maxCount: 5,
      description: 'Отходы соседних заводов: +10% переработки за каждый ({count})',
    },
  ],

  // Кредиты фермы идут через таблицу ставок (currencyRates), и множитель доходит до них там.
  bitcoin_farm_mk1: [
    {
      type: 'bonus',
      targetBuildingType: COOLING,
      radius: 2,
      multiplier: 1.4,
      maxCount: 3,
      description: 'Охлаждение: +40% добычи кредитов за систему ({count})',
    },
  ],

  // ── Оборона: множитель турели умножает её урон (см. боевой блок тика) ──────
  turret_mk1: [
    {
      type: 'bonus',
      targetBuildingType: ['radar_station_mk1', 'radar_factory_mk1'],
      radius: 3,
      multiplier: 1.25,
      maxCount: 2,
      description: 'Наведение радаром: +25% урона за радар ({count})',
    },
    {
      type: 'bonus',
      targetBuildingType: 'turret_mk1',
      radius: 2,
      multiplier: 1.1,
      maxCount: 3,
      description: 'Перекрёстный огонь: +10% урона за турель рядом ({count})',
    },
  ],

  // ── Космос ────────────────────────────────────────────────────────────────
  rocket_factory_mk1: [
    {
      type: 'bonus',
      targetCategory: 'space',
      radius: 2,
      multiplier: 1.15,
      maxCount: 4,
      description: 'Космический комплекс: +15% за здание ({count})',
    },
  ],
  spaceship_factory_mk1: [
    {
      type: 'bonus',
      targetCategory: 'space',
      radius: 2,
      multiplier: 1.2,
      maxCount: 4,
      description: 'Космическая верфь: +20% за здание ({count})',
    },
  ],
  space_colony_mk1: [
    {
      type: 'bonus',
      targetCategory: 'space',
      radius: 3,
      multiplier: 1.25,
      minCount: 3,
      maxCount: 1,
      description: 'Космопорт: +25% при 3+ космических зданиях рядом',
    },
  ],
};

/**
 * «Ауры» вспомогательных зданий: правила, которые получает КАЖДОЕ здание категории. У склада и
 * логистического центра нет выпуска, их польза — в соседях, поэтому правило живёт у соседа.
 * По одному вспомогателю на правило (maxCount 1): десять складов вокруг завода — это не
 * логистика, а обход баланса.
 */
export const CATEGORY_PROXIMITY: Partial<Record<ProximityCategory, ProximityRule[]>> = {
  production: [
    {
      type: 'bonus',
      targetBuildingType: ['warehouse_mk1', 'advanced_warehouse_mk1'],
      radius: 3,
      multiplier: 1.1,
      maxCount: 1,
      description: 'Склад в радиусе 3: +10% производства',
    },
    {
      type: 'bonus',
      targetBuildingType: 'logistics_hub_mk1',
      radius: 4,
      multiplier: 1.15,
      maxCount: 1,
      description: 'Логистический центр в радиусе 4: +15% производства',
    },
  ],
  mining: [
    {
      type: 'bonus',
      targetBuildingType: 'logistics_hub_mk1',
      radius: 4,
      multiplier: 1.15,
      maxCount: 1,
      description: 'Логистический центр в радиусе 4: +15% добычи',
    },
  ],
};

/** Все id зданий, на которые ссылаются правила, — для проверки против каталога в тесте. */
export function referencedBuildingIds(): string[] {
  const ids = new Set<string>(Object.keys(BUILDING_PROXIMITY));
  const rules = [...Object.values(BUILDING_PROXIMITY).flat(), ...Object.values(CATEGORY_PROXIMITY).flat()];
  for (const rule of rules) {
    const targets = rule?.targetBuildingType;
    for (const id of Array.isArray(targets) ? targets : targets ? [targets] : []) ids.add(id);
  }
  return [...ids];
}

/**
 * Правила, которые получает здание: свои по id и ауры его категории. `undefined` — правил нет
 * (так их отличает initializeBuildingProximityRules: пустой массив в каталоге не нужен).
 */
export function getProximityRulesForBuilding(
  building: Pick<Building, 'id' | 'production' | 'productionMultipliers' | 'powerGridRadius' | 'logisticsRadius' | 'combat' | 'defense'>,
): ProximityRule[] | undefined {
  const own = BUILDING_PROXIMITY[building.id] ?? [];
  const category = getBuildingCategory(building);
  const aura = category ? CATEGORY_PROXIMITY[category] ?? [] : [];
  const rules = [...own, ...aura];
  return rules.length > 0 ? rules : undefined;
}
