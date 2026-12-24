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

export interface RosterIssue {
  problem: RosterProblem;
  keys: string[];
}

export interface RosterGroup {
  buildingId: string;
  name: string;
  /** Клетки: первыми — те, с которыми что-то не так, чтобы «Показать» вело к беде, а не к соседу. */
  keys: string[];
  /** Сколько строится или улучшается. */
  busy: number;
  /** Все, кто простаивает, — по любой причине. */
  stuck: string[];
  /** Причины простоя от частой к редкой: у шести шахт она бывает не одна. */
  issues: RosterIssue[];
}

/** Стройка или улучшение, которое сейчас идёт. */
export interface RosterJob {
  key: string;
  buildingId: string;
  name: string;
  /** Уровень, который получится; null — здание только строится. */
  toLevel: number | null;
  /** Когда закончится, мс. */
  finishAt: number;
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
  const groups = new Map<string, { group: RosterGroup; problems: Map<string, RosterIssue>; fine: string[] }>();
  for (const [key, id] of Object.entries(grid.tiles)) {
    const building = buildingsById.get(id);
    if (!building) continue;
    let entry = groups.get(id);
    if (!entry) {
      entry = {
        group: { buildingId: id, name: building.name, keys: [], busy: 0, stuck: [], issues: [] },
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
      const issues = [...problems.values()].sort(
        (a, b) =>
          b.keys.length - a.keys.length || SEVERITY.indexOf(a.problem.kind) - SEVERITY.indexOf(b.problem.kind),
      );
      const stuck = issues.flatMap((issue) => issue.keys);
      return { ...group, keys: [...stuck, ...fine], stuck, issues };
    })
    .sort((a, b) => brokenCount(b) - brokenCount(a) || b.stuck.length - a.stuck.length || a.name.localeCompare(b.name, 'ru'));
}

/** Сколько стоит не по воле игрока: выключенное им самим — не поломка и выше поломок не идёт. */
export const brokenCount = (group: RosterGroup): number =>
  group.issues.reduce((sum, { problem, keys }) => sum + (problem.kind === 'off' ? 0 : keys.length), 0);

/** Что строится и улучшается — от ближнего к дальнему. */
export function rosterJobs(grid: Pick<GridState, 'tiles' | 'tileJobs'>, buildings: readonly Building[]): RosterJob[] {
  const names = new Map(buildings.map((b) => [b.id, b.name]));
  return Object.entries(grid.tileJobs ?? {})
    .map(([key, job]) => ({
      key,
      buildingId: job.buildingId,
      name: names.get(job.buildingId) ?? '',
      toLevel: job.kind === 'upgrade' ? (job.targetLevel ?? null) : null,
      finishAt: job.startedAt + job.duration,
    }))
    .filter((job) => job.name !== '')
    .sort((a, b) => a.finishAt - b.finishAt);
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
