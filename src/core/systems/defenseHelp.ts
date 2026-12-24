/**
 * ЧЕМ ПОМОЧЬ ОБОРОНЕ БАЗЫ — С ЧИСЛОМ (bigplan 73).
 *
 * «Нужно больше турелей и щитов» не отвечало, сколько это даст: игрок ставил турель и узнавал итог из
 * следующей волны. Каждое предложение проигрывается тем же расчётом, что и сама волна (heldPower): своя
 * формула здесь разошлась бы с боем. Предлагаем только то, что можно сделать сейчас.
 */

import type { GameState, Ship } from '../gameTypes';
import { BASE_SHIELD_ID, BASE_TURRET_ID } from './baseDefenseStatus';
import { buildingGateOf, isBuildingOpen, type BuildingAccessState } from './buildingAccess';
import { BASE_POST, fleetRoster, orderShip } from './fleetBattle';
import { heldPower, type DefenseInput } from './waveForecast';

export type DefenseHelpState = DefenseInput & BuildingAccessState & Pick<GameState, 'intergalacticLogistics'>;

export type DefenseOption =
  | { kind: 'turret' | 'shield'; buildingId: string; held: number }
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
 * она держит сейчас (heldPower).
 */
export function defenseOptions(state: DefenseHelpState, now: number): DefenseOption[] {
  const gate = buildingGateOf(state);
  const options: DefenseOption[] = [];
  for (const [kind, buildingId] of [['turret', BASE_TURRET_ID], ['shield', BASE_SHIELD_ID]] as const) {
    const building = state.buildings.find((b) => b.id === buildingId);
    if (!building || !isBuildingOpen(building, gate)) continue;
    options.push({ kind, buildingId, held: heldPower(withBuilding(state, buildingId)) });
  }
  const idle = idleShips(state.fleet);
  if (idle.length > 0) {
    const called = new Set(idle.map((ship) => ship.id));
    const ships = state.fleet.ships.map((ship) =>
      called.has(ship.id) ? orderShip(ship, BASE_POST, state.intergalacticLogistics.caravans) : ship,
    );
    options.push({ kind: 'fleet', ships: idle, held: heldPower({ ...state, fleet: { ...state.fleet, ships } }) });
  }
  return options.filter((option) => option.held > now * WORTHWHILE);
}
