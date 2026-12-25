/**
 * НА СКОЛЬКО ХВАТИТ ЖИЛЫ (bigplan 77).
 *
 * «Осталось 75.11K из 96.85K» игрок делил в уме на выпуск, а о том, что жила кончается, узнавал, когда она уже
 * кончилась. Время считаем от нынешней добычи клетки — той же ставки, что стоит в карточке здания.
 */
import type { Building, GameState, GridState } from '../gameTypes';
import { depositLeft, depositRatio, requiredDepositForBuilding } from './deposits';
import { baseEffectsOf, mapYield, type MapEffects } from './mapBonuses';
import type { OutputMeter } from './outputMeter';
import { tileRates } from './tileRates';

type LifeGrid = Pick<GridState, 'tileLevels' | 'tileEvolutionLevels' | 'deposits' | 'depositReserves'> & {
  tileSettings: GridState['tileSettings'];
};

/** Через сколько секунд добытчик выберет жилу до дна; null — не добытчик или добычи нет. */
export function depositSeconds(
  grid: LifeGrid,
  building: Building,
  key: string,
  meter: OutputMeter,
  planet: MapEffects,
): number | null {
  const deposit = requiredDepositForBuilding(building.id);
  const left = depositLeft(grid.depositReserves, key);
  if (!deposit || grid.deposits?.[key] !== deposit || left <= 0) return null;
  const rate = tileRates(grid, building, key, grid.tileLevels?.[key] ?? 1, meter).output
    .find(({ resource }) => resource === deposit)?.rate.toNumber() ?? 0;
  // Прибавка планеты приходит сверх взятого из жилы и её не тратит (mapBonuses.ts).
  const dug = rate / mapYield(planet, deposit);
  return dug > 0 ? left / dug : null;
}

type EndingState = Pick<GameState, 'grid' | 'buildings' | 'maps' | 'proceduralGalaxies'>;

export interface EndingDeposit {
  key: string;
  buildingId: string;
  name: string;
  seconds: number;
}

/** Доля запаса, с которой жилу пора провожать. */
const ENDING_SHARE = 0.1;

/** Добытчики, у которых жила вот-вот кончится: ближайшая — первой. Выключенные и строящиеся её не тратят. */
export function endingDeposits(state: EndingState, meter: OutputMeter): EndingDeposit[] {
  const { grid } = state;
  const life: LifeGrid = { ...grid, tileSettings: grid.tileSettings };
  const planet = baseEffectsOf(state.maps.currentMapId, state.proceduralGalaxies.galaxies);
  const byId = new Map(state.buildings.map((b) => [b.id, b]));
  return Object.entries(grid.tiles)
    .flatMap(([key, id]) => {
      if (!requiredDepositForBuilding(id) || grid.tileDisabled?.[key] || grid.tileJobs?.[key]) return [];
      if (depositRatio(grid.depositReserves, key) >= ENDING_SHARE) return [];
      const building = byId.get(id);
      const seconds = building ? depositSeconds(life, building, key, meter, planet) : null;
      return seconds === null ? [] : [{ key, buildingId: id, name: building!.name, seconds }];
    })
    .sort((a, b) => a.seconds - b.seconds);
}
