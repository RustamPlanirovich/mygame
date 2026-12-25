/**
 * ИЗ ЧЕГО СЧИТАЕТСЯ ОТЛУЧКА: база, разложенная на линии зданий с готовыми ставками (bigplan 77).
 *
 * Ставки не считаются здесь второй раз. Товар берётся из графа поля (`productionGraph.ts`) — того же, что рисует
 * «Цепочки», — а энергия клеток и приход влияния записаны шагом игры в измеритель (`outputMeter.ts`). Новый
 * множитель выпуска, добавленный в шаг, попадает сюда сам.
 *
 * ЧТО БЕЗ ИГРОКА НЕ ИДЁТ: продажи, закупки и работа подпрограмм (кроме «Ночной смены»), бой, загрязнение, истощение
 * жил. Поэтому товар, который при игроке забирал Брокер, за отлучку ложится на склад.
 */

import { aggregatePolicyEffects } from '../production/policyEffects';
import type { Building, GameState, PolicyId, ResourceType } from '../gameTypes';
import { D } from '../math/format';
import type { AwayLine, AwayRatios } from './awayRun';
import { effectiveDisabledTiles } from './construction';
import { isDepositExhausted, requiredDepositForBuilding } from './deposits';
import { withUnpoweredTiles } from './energyBalance';
import { scanGrid } from './gridScan';
import type { OutputMeter } from './outputMeter';
import { activityPlan } from './productionActivity';
import { buildFieldGraph } from './productionGraph';
import { supportLevel, supportRole } from './supportUpkeep';

export interface AwayPlanInput {
  grid: GameState['grid'];
  buildings: readonly Building[];
  activePolicies: readonly PolicyId[];
  /** Какую долю сырья и энергии платят здания поддержки (supportUpkeep.ts). */
  supportShare: number;
  meter: OutputMeter;
  /** Клетка → с какой секунды отлучки она работает. Нет клетки — с самого начала. */
  startOf?: ReadonlyMap<string, number>;
}

export interface AwayPlan {
  lines: AwayLine[];
  bonusEnergy: number;
  influenceIncome: number;
  deficitRelief: number;
}

const inverse = (value: number): number => (value > 0 ? 1 / value : 1);

/** Клетки, запитанные при таких остановленных зданиях. */
export function poweredTiles(
  grid: GameState['grid'],
  buildings: readonly Building[],
  stopped: Record<string, boolean>,
): { stopped: Record<string, boolean>; byBuilding: Map<string, string[]> } {
  const catalog = new Map(buildings.map((b) => [b.id, b as Building]));
  const scan = scanGrid({ tiles: grid.tiles, buildingsById: catalog, tileDisabled: stopped, width: grid.width, height: grid.height });
  return {
    stopped: withUnpoweredTiles(stopped, scan.tilesByBuildingId, catalog, scan.isPowered),
    byBuilding: scan.tilesByBuildingId,
  };
}

/** Клетки, где жила кончилась: постройка на них разрушена. */
export function ruinedTiles(grid: GameState['grid']): Set<string> {
  const ruined = new Set<string>();
  for (const key in grid.tiles) {
    if (requiredDepositForBuilding(grid.tiles[key]) && isDepositExhausted(grid.depositReserves, key)) ruined.add(key);
  }
  return ruined;
}

export function buildAwayPlan(input: AwayPlanInput): AwayPlan {
  const { grid, buildings, meter, startOf } = input;
  const rates = meter.away;
  const ruined = ruinedTiles(grid);
  const disabled = { ...effectiveDisabledTiles(grid.tileDisabled, grid.tileJobs) };
  for (const key of ruined) disabled[key] = true;
  const { stopped, byBuilding } = poweredTiles(grid, buildings, disabled);

  /** Ставки измерены вместе с бустами и помехами боя — вынимаем их, чтобы вернуть по срокам. */
  const calm = inverse(rates?.passing ?? 1);
  const calmDemand = calm * inverse(rates?.energyCost ?? 1);

  const aided = aggregatePolicyEffects(input.activePolicies);
  const speed = aided.production * aided.specials.productionSpeed;
  const recycle = 1 - aided.specials.recycleRate;
  const ratiosOf = (id: string): AwayRatios | undefined => {
    if (input.activePolicies.length === 0) return undefined;
    const type = aided.buildingTypeMultipliers[id] ?? 1;
    return {
      outs: inverse(speed * type),
      ins: inverse(speed * aided.specials.consumption * recycle),
      makes: inverse(speed * aided.energyProduction * type),
      takes: inverse(speed * aided.energyConsumption * aided.specials.consumption),
    };
  };

  /** Здания с одинаковым началом работы — одной линией на вид. */
  const groups = new Map<number, Record<string, string>>();
  for (const [id, keys] of byBuilding) {
    for (const key of keys) {
      if (stopped[key]) continue;
      const from = startOf?.get(key) ?? 0;
      let tiles = groups.get(from);
      if (!tiles) groups.set(from, (tiles = {}));
      tiles[key] = id;
    }
  }

  const lines: AwayLine[] = [];
  for (const [from, tiles] of groups) {
    // Без размеров поля граф не проверяет энергосеть: она посчитана выше, по всей базе сразу.
    const plan = activityPlan(buildFieldGraph({
      tiles, buildings: buildings as Building[], tileLevels: grid.tileLevels, tileEvolutionLevels: grid.tileEvolutionLevels,
      tileSettings: grid.tileSettings, tileDisabled: {}, tileJobs: undefined, deposits: grid.deposits, meter,
    } as Parameters<typeof buildFieldGraph>[0]));
    const makers = new Map(plan.makers.map((m) => [m.key, m]));
    const byId = new Map<string, string[]>();
    for (const key in tiles) (byId.get(tiles[key]) ?? byId.set(tiles[key], []).get(tiles[key])!).push(key);
    for (const [id, keys] of byId) {
      const maker = makers.get(id);
      let makes = 0;
      let takes = 0;
      for (const key of keys) {
        makes += rates?.makes.get(key) ?? 0;
        takes += rates?.takes.get(key) ?? 0;
      }
      if (!maker && makes === 0 && takes === 0) continue;
      const role = supportRole(buildings.find((b) => b.id === id)!);
      // Сырьё лабораторий и охлаждения идёт по своей доле — ниже.
      if (role !== 'main') continue;
      const flows = (list: { res: number; rate: number }[] | undefined, by: number) =>
        (list ?? []).map((f) => ({ resource: plan.resources[f.res], rate: f.rate * by }));
      lines.push({
        building: id,
        tiles: keys,
        from,
        outs: flows(maker?.outs, calm),
        // Переработка возвращает часть сырья: тратится за вычетом её.
        ins: flows(maker?.ins, calm * recycle),
        makes: makes * calm,
        takes: takes * calmDemand,
        unaided: ratiosOf(id),
      });
    }
  }

  const supportRatios = ratiosOf('');
  const support = (building: string, takes: number, last: boolean) => {
    if (takes > 0) lines.push({ building, tiles: [], from: 0, outs: [], ins: [], makes: 0, takes: takes * calmDemand, last, unaided: supportRatios });
  };
  support('', rates?.supportMain ?? 0, false);
  support('', rates?.supportShed ?? 0, true);

  // Топливо охлаждения и уран квантовой лаборатории (supplySupport): берут последними, что осталось.
  const perSecond = meter.speed * calm * input.supportShare;
  for (const b of buildings) {
    const keys = byBuilding.get(b.id);
    const role = b.consumption && keys && perSecond > 0 ? supportRole(b) : 'main';
    if (role !== 'support' && role !== 'shed') continue;
    const working = keys!.filter((key) => !stopped[key]);
    const weight = working.reduce((sum, key) => sum + supportLevel(b, grid.tileLevels?.[key] || 1), 0);
    const ins = (Object.keys(b.consumption!) as ResourceType[])
      .filter((res) => res !== 'energy')
      .map((resource) => ({ resource, rate: D(b.consumption![resource] ?? 0).toNumber() * perSecond * weight }))
      .filter((f) => f.rate > 0);
    if (ins.length > 0) {
      lines.push({
        building: b.id, tiles: working, from: 0, outs: [], ins, makes: 0, takes: 0, last: true,
        unaided: { outs: 1, ins: inverse(speed), makes: 1, takes: 1 },
      });
    }
  }

  return {
    lines,
    bonusEnergy: rates?.bonusEnergy ?? 0,
    influenceIncome: rates?.influenceIncome ?? 0,
    deficitRelief: aided.specials.energyDeficitRelief,
  };
}
