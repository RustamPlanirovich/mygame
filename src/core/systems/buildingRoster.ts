/**
 * ЧТО СТОИТ НА ПОЛЕ И ЧТО С ЭТИМ НЕ ТАК (bigplan 73).
 *
 * «Инспектор» без выбранной клетки показывал одну строку «Выберите клетку на карте» — а игрок шёл в
 * него узнать, что у него вообще построено и что простаивает. Здесь здания собраны по видам, с
 * причиной простоя, и стоящие без дела идут первыми.
 *
 * Причину решают те же правила, что у инспектора и шага: выработанная жила — isTileRuined, вход —
 * isInputMissing, покрытие — scanGrid, на платформе — состояние клетки, посчитанное её тиком.
 */
import type { Building, GameState, GridState, PlatformTileState, ResourceType, SpacePlatform } from '../gameTypes';
import { D } from '../math/format';
import { isTileRuined, requiredDepositForBuilding } from './deposits';
import { scanGrid } from './gridScan';
import { isInputMissing } from './inputShortage';

export type RosterProblem =
  | { kind: 'ruined' | 'unpowered' | 'off' | 'no_deposit' }
  | { kind: 'input' | 'full'; resource?: ResourceType };

export interface RosterGroup {
  buildingId: string;
  name: string;
  /** Клетки: первыми — те, с которыми что-то не так, чтобы «Показать» вело к беде, а не к соседу. */
  keys: string[];
  /** Сколько строится или улучшается. */
  busy: number;
  /** Сколько простаивает по причине `problem`. */
  stuck: number;
  /** Самая частая причина простоя; null — работают все. */
  problem: RosterProblem | null;
}

type RosterState = Pick<GameState, 'buildings' | 'resources' | 'grid'>;

/** Чем раньше в списке, тем важнее: при равном счёте называем то, что само не пройдёт. */
const SEVERITY: readonly RosterProblem['kind'][] = ['ruined', 'unpowered', 'no_deposit', 'input', 'full', 'off'];

const problemKey = (problem: RosterProblem): string =>
  'resource' in problem && problem.resource ? [problem.kind, problem.resource].join(':') : problem.kind;

const PLATFORM_PROBLEM: Partial<Record<PlatformTileState, RosterProblem>> = {
  no_deposit: { kind: 'no_deposit' },
  no_power: { kind: 'unpowered' },
  no_input: { kind: 'input' },
  storage_full: { kind: 'full' },
};

/** Общий разбор: сетка, каталог и ответ «что не так с этой клеткой». */
function collect(
  grid: GridState,
  buildingsById: ReadonlyMap<string, Building>,
  problemOf: (key: string, building: Building) => RosterProblem | null,
): RosterGroup[] {
  const groups = new Map<string, { group: RosterGroup; problems: Map<string, { problem: RosterProblem; keys: string[] }>; fine: string[] }>();
  for (const [key, id] of Object.entries(grid.tiles)) {
    const building = buildingsById.get(id);
    if (!building) continue;
    let entry = groups.get(id);
    if (!entry) {
      entry = {
        group: { buildingId: id, name: building.name, keys: [], busy: 0, stuck: 0, problem: null },
        problems: new Map(),
        fine: [],
      };
      groups.set(id, entry);
    }
    if (grid.tileJobs?.[key]) {
      entry.group.busy += 1;
      entry.fine.push(key);
      continue;
    }
    const problem = grid.tileDisabled?.[key] ? ({ kind: 'off' } as const) : problemOf(key, building);
    if (!problem) {
      entry.fine.push(key);
      continue;
    }
    const same = entry.problems.get(problemKey(problem));
    if (same) same.keys.push(key);
    else entry.problems.set(problemKey(problem), { problem, keys: [key] });
  }

  return [...groups.values()]
    .map(({ group, problems, fine }) => {
      const ranked = [...problems.values()].sort(
        (a, b) =>
          b.keys.length - a.keys.length || SEVERITY.indexOf(a.problem.kind) - SEVERITY.indexOf(b.problem.kind),
      );
      return {
        ...group,
        keys: [...ranked.flatMap((entry) => entry.keys), ...fine],
        stuck: ranked[0]?.keys.length ?? 0,
        problem: ranked[0]?.problem ?? null,
      };
    })
    .sort((a, b) => b.stuck - a.stuck || a.name.localeCompare(b.name, 'ru'));
}

/** Здания базы. */
export function baseRoster({ buildings, resources, grid }: RosterState): RosterGroup[] {
  const byId = new Map(buildings.map((b) => [b.id, b]));
  const stopped: Record<string, boolean> = { ...grid.tileDisabled };
  for (const key in grid.tileJobs ?? {}) stopped[key] = true;
  const scan = scanGrid({ tiles: grid.tiles, buildingsById: byId, tileDisabled: stopped, width: grid.width, height: grid.height });

  return collect(grid, byId, (key, building) => {
    if (isTileRuined(requiredDepositForBuilding(building.id), grid.depositReserves, key)) return { kind: 'ruined' };
    const [x, y] = key.split(',').map(Number);
    const needsPower = (building.energyConsumption?.gt(0) ?? false) || D(building.consumption?.energy ?? 0).gt(0);
    if (needsPower && !building.powerGridRadius && !scan.isPowered(x, y)) return { kind: 'unpowered' };
    for (const [id, need] of Object.entries(building.consumption ?? {})) {
      if (id === 'energy') continue;
      const buffered = Number(grid.buffers[key]?.[id as ResourceType] ?? 0);
      const stock = resources[id as ResourceType]?.amount.toNumber() ?? 0;
      if (isInputMissing(buffered, stock, D(need).toNumber())) return { kind: 'input', resource: id as ResourceType };
    }
    // Полон хотя бы один выпуск — здание ещё работает на остальные; стоит, когда полны все.
    const outputs = Object.keys(building.production ?? {}).filter((id) => id !== 'energy') as ResourceType[];
    const full = outputs.filter((id) => {
      const r = resources[id];
      return r && r.max.gt(0) && r.amount.gte(r.max.mul(0.99));
    });
    return outputs.length > 0 && full.length === outputs.length ? { kind: 'full', resource: full[0] } : null;
  });
}

/** Здания платформы: причину простоя каждой клетки уже назвал её собственный тик. */
export function platformRoster(platform: SpacePlatform): RosterGroup[] {
  const byId = new Map(platform.buildings.map((b) => [b.id, b]));
  return collect(platform.grid, byId, (key) => PLATFORM_PROBLEM[platform.status?.tileStates[key] ?? 'working'] ?? null);
}
