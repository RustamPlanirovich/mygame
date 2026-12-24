/**
 * Research-point and influence production rates.
 *
 * These rates were hardcoded inline inside gameStore's tick() while CurrencyPanel computed its
 * own, completely different, number from `building.production.researchPoints` — a field that does
 * not exist on the Building type. The filter therefore always matched nothing and the panel's
 * tooltip permanently read "+0/с" no matter how many research centres the player had built.
 *
 * The tick counts PLACED TILES (`grid.tiles`), not the building catalogue (`state.buildings`,
 * whose `.count` is a shop counter). Anything reading the catalogue to infer output is wrong.
 *
 * One module, one set of numbers, both call sites.
 */

import type Decimal from 'break_eternity.js';
import { D } from '../math/format';

/** Research points per second, per PLACED building of this id. */
export const RP_PER_SECOND: Readonly<Record<string, number>> = {
  research_center_mk1: 0.5,
  supercomputer_lab_mk1: 2.0,
  quantum_lab_mk1: 10.0,
};

/** Influence per second, per PLACED building of this id. */
export const INFLUENCE_PER_SECOND: Readonly<Record<string, number>> = {
  political_center_mk1: 0.2,
};

/** Credits per second, per PLACED building of this id. */
export const CREDITS_PER_SECOND: Readonly<Record<string, number>> = {
  bitcoin_farm_mk1: 5.0,
};

/**
 * Множители близости по id здания (соседство и районы, proximityRules.ts). У лабораторий и
 * ферм нет `production`, поэтому множитель, который тик применяет к выпуску, до их очков и
 * кредитов не доходил: «научный кампус +8 % за лабораторию» и охлаждение фермы не действовали.
 * Без аргумента — ставка без соседства (так её считает офлайн-оценка).
 */
export type ProximityMultipliers = Readonly<Record<string, number>>;

/**
 * Уровни и остановленные клетки (аудит 12.2026, п. 54).
 *
 * Ставка умножалась на ЧИСЛО клеток: улучшенная до пятого уровня лаборатория давала те же 0,5
 * очка, а выключенная и строящаяся — как работающая. Уровень множит выпуск линейно, как у
 * любого завода. Без аргумента каждая клетка — работающее здание первого уровня.
 */
export interface PlacedState {
  levels?: Readonly<Record<string, number>>;
  /** Выключенные и занятые стройкой клетки (effectiveDisabledTiles). */
  stopped?: Readonly<Record<string, boolean>>;
}

/** Печатает ли здание валюту: очки исследований, влияние или кредиты. */
export const isCurrencyBuilding = (id: string): boolean =>
  id in RP_PER_SECOND || id in INFLUENCE_PER_SECOND || id in CREDITS_PER_SECOND;

function sumPlaced(
  tiles: Readonly<Record<string, string | undefined>>,
  rates: Readonly<Record<string, number>>,
  multipliers?: ProximityMultipliers,
  placed?: PlacedState,
): Decimal {
  // Counting per rate-bearing id is O(tiles) once, rather than O(tiles) per id as the tick used
  // to do with a separate Object.values(...).filter(...) pass for each building.
  const counts: Record<string, number> = {};
  for (const key in tiles) {
    const id = tiles[key];
    if (!id || rates[id] === undefined || placed?.stopped?.[key]) continue;
    counts[id] = (counts[id] ?? 0) + (placed?.levels?.[key] || 1);
  }

  let total = D(0);
  for (const [id, count] of Object.entries(counts)) {
    total = total.add(D(rates[id]).mul(count).mul(multipliers?.[id] ?? 1));
  }
  return total;
}

/** Base research points/second from placed buildings, before efficiency and multipliers. */
export const baseResearchPointsPerSecond = (
  tiles: Readonly<Record<string, string | undefined>>,
  multipliers?: ProximityMultipliers,
  placed?: PlacedState,
): Decimal => sumPlaced(tiles, RP_PER_SECOND, multipliers, placed);

/** Base influence/second from placed buildings, before efficiency. */
export const baseInfluencePerSecond = (
  tiles: Readonly<Record<string, string | undefined>>,
  multipliers?: ProximityMultipliers,
  placed?: PlacedState,
): Decimal => sumPlaced(tiles, INFLUENCE_PER_SECOND, multipliers, placed);

/** Base credits/second from placed buildings, before efficiency. */
export const baseCreditsPerSecond = (
  tiles: Readonly<Record<string, string | undefined>>,
  multipliers?: ProximityMultipliers,
  placed?: PlacedState,
): Decimal => sumPlaced(tiles, CREDITS_PER_SECOND, multipliers, placed);

/**
 * Те же множители с учётом энергосети: какую часть своего отдаёт каждый вид зданий. `work` считает
 * supportUpkeep.ts (аудит 12.2026, п. 55): ферма при нехватке стоит, а лаборатория ещё работает,
 * поэтому одной доли на всех мало. Одна функция на тик, шапку и итоги забега.
 */
export function poweredMultipliers(
  multipliers: ProximityMultipliers | undefined,
  work: Readonly<Record<string, number>> | undefined,
  efficiency: number,
): ProximityMultipliers {
  const out: Record<string, number> = {};
  for (const rates of [RP_PER_SECOND, INFLUENCE_PER_SECOND, CREDITS_PER_SECOND]) {
    for (const id in rates) out[id] = (multipliers?.[id] ?? 1) * (work?.[id] ?? efficiency);
  }
  return out;
}

/**
 * Множители только тех зданий, что печатают валюту: соседство из каталога и, если передан
 * `policyMultipliers`, политики по id здания (`policyEffects.buildingTypeMultipliers`).
 *
 * Политики сюда не доходили вовсе: у ферм и лабораторий нет `production`, а множитель по id
 * тик применяет только к нему. «Биткоин-бум» и «Квантовые вычисления» стоили 250–300 влияния и
 * не давали ничего (аудит 12.2026, п. 164).
 */
export function currencyProximityMultipliers(
  buildings: ReadonlyArray<{ id: string; proximityMultiplier?: number }>,
  policyMultipliers?: Readonly<Record<string, number>>,
): ProximityMultipliers {
  const out: Record<string, number> = {};
  for (const b of buildings) {
    if (RP_PER_SECOND[b.id] === undefined && CREDITS_PER_SECOND[b.id] === undefined && INFLUENCE_PER_SECOND[b.id] === undefined) continue;
    const mult = (b.proximityMultiplier ?? 1) * (policyMultipliers?.[b.id] ?? 1);
    if (mult !== 1) out[b.id] = mult;
  }
  return out;
}
