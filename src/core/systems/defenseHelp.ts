/**
 * ЧЕМ ПОМОЧЬ ОБОРОНЕ БАЗЫ — С ЧИСЛОМ (bigplan 73).
 *
 * «Нужно больше турелей и щитов» не отвечало, сколько это даст: игрок ставил турель и узнавал итог из
 * следующей волны. Каждое предложение проигрывается тем же расчётом, что и сама волна (heldPower): своя
 * формула здесь разошлась бы с боем. Предлагаем только то, что можно сделать сейчас.
 */

import type Decimal from 'break_eternity.js';
import type { GameState, Ship } from '../gameTypes';
import { BASE_SHIELD_ID, BASE_TURRET_ID } from './baseDefenseStatus';
import { formatMultiplier } from '../math/format';
import { buildingGateOf, isBuildingOpen, type BuildingAccessState } from './buildingAccess';
import { buildCreditCost, buildDurationSeconds } from './construction';
import { buildingCostMultiplierOf } from './buildingPrice';
import { BASE_POST, fleetRoster, orderShip } from './fleetBattle';
import { strongestFirst } from './fleetStatus';
import { heldPower, nextWave, type DefenseInput, type NextWaveInput } from './waveForecast';

export type DefenseHelpState = DefenseInput & BuildingAccessState & Pick<GameState, 'intergalacticLogistics' | 'maps'>;

export type DefenseOption =
  /** Цена в ₡ и срок стройки — до нажатия: во время волны «ещё 0:12» звали строить турель на шестнадцать секунд (bigplan 77). */
  | { kind: 'turret' | 'shield'; buildingId: string; held: number; credits: Decimal; seconds: number }
  | { kind: 'fleet'; ships: readonly Ship[]; held: number };

/** Ключ, которого на сетке не бывает: здание «поставлено» только для расчёта. */
const EXTRA_TILE = 'defense-help';

const withBuilding = (state: DefenseHelpState, buildingId: string): DefenseHelpState => ({
  ...state,
  grid: { ...state.grid, tiles: { ...state.grid.tiles, [EXTRA_TILE]: buildingId } },
});

/**
 * Корабли, которые сами к базе не прилетят: резерв при выключенной «Автозащите». С включённой резерв уже
 * посчитан в прогнозе, а снимать корабли с платформ и караванов советом нельзя — там они тоже нужны.
 */
export function idleShips({ ships, autoDefend }: GameState['fleet']): readonly Ship[] {
  return autoDefend ? [] : fleetRoster(ships).reserve;
}

/** Прибавка меньше процента — не помощь: при пустом накопителе вторая турель молчит вместе с первой. */
const WORTHWHILE = 1.01;

/**
 * Что даст лишняя турель, щит и простаивающие корабли: до какой волны база тогда выдержит. `now` — сколько
 * она держит сейчас, `share` — какая часть врагов придёт (heldPower).
 */
export function defenseOptions(state: DefenseHelpState, now: number, share = 1): DefenseOption[] {
  const gate = buildingGateOf(state);
  const options: DefenseOption[] = [];
  for (const [kind, buildingId] of [['turret', BASE_TURRET_ID], ['shield', BASE_SHIELD_ID]] as const) {
    const building = state.buildings.find((b) => b.id === buildingId);
    if (!building || !isBuildingOpen(building, gate)) continue;
    options.push({
      kind,
      buildingId,
      held: heldPower(withBuilding(state, buildingId), share),
      credits: buildCreditCost(building, buildingCostMultiplierOf(state)),
      seconds: buildDurationSeconds(building, building.count),
    });
  }
  const idle = idleShips(state.fleet);
  if (idle.length > 0) {
    const called = new Set(idle.map((ship) => ship.id));
    const ships = state.fleet.ships.map((ship) =>
      called.has(ship.id) ? orderShip(ship, BASE_POST, state.intergalacticLogistics.caravans) : ship,
    );
    options.push({ kind: 'fleet', ships: idle, held: heldPower({ ...state, fleet: { ...state.fleet, ships } }, share) });
  }
  return options.filter((option) => option.held > now * WORTHWHILE);
}

export interface ShipHelp {
  ship: Ship;
  /** Снять придётся с поста у базы — тогда столько она удержит без него; `null` — корабль из резерва. */
  baseHeld: number | null;
}

/**
 * Какой корабль послать к платформе: сильнейший из резерва, а нет никого — сильнейший с поста у базы (bigplan 77).
 * Пока платформа гибла, все пять кораблей стояли у базы, и перебросить один стоило пяти нажатий и четверти срока.
 */
export function shipForPlatform(state: DefenseInput): ShipHelp | null {
  const { ships } = state.fleet;
  const free = fleetRoster(ships).reserve[0];
  if (free) return { ship: free, baseHeld: null };
  const ship = strongestFirst(ships).find((s) => s.assignedTo === BASE_POST && s.status !== 'repairing');
  if (!ship) return null;
  return { ship, baseHeld: heldPower({ ...state, fleet: { ...state.fleet, ships: ships.filter((s) => s !== ship) } }) };
}

/** Что теряет база вместе с этими клетками; `null` — следующую волну она отобьёт и без них (bigplan 77). */
export function defenseLossNote(state: NextWaveInput, keys: readonly string[]): string | null {
  const { tiles } = state.grid;
  const lost = keys.filter((key) => tiles[key] === BASE_TURRET_ID || tiles[key] === BASE_SHIELD_ID);
  if (lost.length === 0) return null;
  const left = { ...tiles };
  for (const key of lost) delete left[key];
  const bare = { ...state, grid: { ...state.grid, tiles: left } };
  const next = nextWave(bare);
  if (!next || next.verdict === 'holds') return null;
  const without = lost.length > 1 ? 'Без них' : tiles[lost[0]] === BASE_TURRET_ID ? 'Без этой турели' : 'Без этого щита';
  return `${without} база держит до ${formatMultiplier(heldPower(bare, next.share))}, а следующая волна — ${formatMultiplier(next.power)}.`;
}
