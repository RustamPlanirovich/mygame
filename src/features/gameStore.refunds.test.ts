/**
 * Стройка, снос и корабли не печатают ресурсы (аудит 12.2026, п. 28, 29, 38, 128).
 *
 * Каждая ошибка из этих пунктов была «прибылью на круге»: построил и снёс — стало больше, чем
 * было. Поэтому главный тест здесь — случайные последовательности действий без производства:
 * что бы игрок ни нажимал, запас каждого ресурса не поднимается выше исходного. Формулы
 * проверены отдельно в core/systems/demolition.test.ts.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore, calculateCost } from './gameStore';
import { D } from '../core/math/format';
import { SHIP_DEFINITIONS } from '../core/constants/ships';
import { canPlaceOnGrid } from '../core/systems/defensePlacement';
import { shipRepairCost } from '../core/systems/shipCost';
import { requiredDepositForBuilding } from '../core/systems/deposits';
import { availableScenarioSteps } from '../core/constants/scenario';
import { seededRng } from '../core/math/seededRng';
import type { TileJobs } from '../core/systems/construction';
import type { GridCoord, ResourceType, ShipType } from '../core/gameTypes';

type AnyJobs = Record<string, { startedAt: number }>;

const S = () => useGameStore.getState();
const RESOURCES = Object.keys(S().resources) as ResourceType[];
const stock = (res: ResourceType) => D(S().grid.buffers.base?.[res] ?? 0);

/** Запас ставится ниже вместимости: на полном складе срез по лимиту спрятал бы лишний возврат. */
function fund() {
  useGameStore.setState((s) => {
    const resources = { ...s.resources };
    const base: Partial<Record<ResourceType, string>> = {};
    for (const res of RESOURCES) {
      resources[res] = { ...resources[res], max: resources[res].max.mul(1e7), amount: resources[res].max.mul(1e6) };
      base[res] = resources[res].amount.toString();
    }
    return {
      resources,
      grid: { ...s.grid, buffers: { base } },
      currency: { ...s.currency, credits: D(1e12), influence: D(1e9) },
      randomEvents: { ...s.randomEvents, eventsEnabled: false },
      // Награды за шаги сценария — законный доход, но здесь он спрятал бы лишний возврат кредитов.
      scenario: { ...s.scenario, completedIds: availableScenarioSteps(1e6).map((step) => step.id) },
      combat: { ...s.combat, nextWaveAt: 9e15 },
      // Уровень складов держит вместимость: действия стора пересчитывают лимит сами.
      research: { ...s.research, levels: { ...s.research.levels, storage_caps: 2e7 }, technologies: { ...s.research.technologies, defense_systems: true } },
    };
  });
}

/** Закрыть все работы, не дав базе ничего произвести: шаг нулевой длины. */
function finishJobs() {
  const past = <T extends AnyJobs>(jobs: T | undefined) =>
    Object.fromEntries(Object.entries(jobs ?? {}).map(([k, j]) => [k, { ...j, startedAt: 1 }])) as unknown as T;
  useGameStore.setState((s) => ({
    grid: { ...s.grid, tileJobs: past(s.grid.tileJobs as TileJobs) },
    fleet: { ...s.fleet, buildQueue: s.fleet.buildQueue.map((j) => ({ ...j, startedAt: 1 })) },
    galaxies: {
      ...s.galaxies,
      platforms: s.galaxies.platforms.map((p) => ({ ...p, grid: { ...p.grid, tileJobs: past(p.grid.tileJobs as TileJobs) } })),
    },
  }));
  S().tick(0);
}

const setPolicies = (ids: string[]) =>
  useGameStore.setState((s) => ({ politics: { ...s.politics, activePolicies: ids as typeof s.politics.activePolicies } }));

function build(id: string, pos: GridCoord) {
  S().selectBuild(id);
  S().placeSelectedBuildAt(pos);
}

beforeEach(() => {
  S().resetGame();
  fund();
});

describe('круг «построил — снёс»', () => {
  it('пачка одинаковых зданий возвращает ровно 75% уплаченного за них', () => {
    const before = stock('ore');
    const cells = Array.from({ length: 10 }, (_, x) => ({ x, y: 0 }));
    for (const c of cells) build('steel_smelter_mk1', c);
    finishJobs();
    const paid = before.sub(stock('ore'));
    expect(paid.gt(0)).toBe(true);

    S().removeBuildingsAt(cells);

    expect(stock('ore').sub(before.sub(paid)).toNumber()).toBeCloseTo(paid.mul(0.75).toNumber(), 6);
  });

  it('«Приоритет энергии» удваивает цену, но не возврат', () => {
    build('steel_smelter_mk1', { x: 0, y: 0 });
    finishJobs();
    const before = stock('ore');
    const price = calculateCost({ ...S().buildings.find((b) => b.id === 'steel_smelter_mk1')!, count: 0 }).ore!;

    setPolicies(['energy_priority']);
    S().removeBuildingAt({ x: 0, y: 0 });

    expect(stock('ore').sub(before).toNumber()).toBeCloseTo(price.mul(0.75).toNumber(), 6);
  });

  it('скидка престижа уменьшает и возврат: иначе снос приносил бы больше уплаченного', () => {
    useGameStore.setState((s) => ({ prestige: { ...s.prestige, upgrades: { ...s.prestige.upgrades, quantum_buildings: 10 } } }));
    const before = stock('ore');
    build('steel_smelter_mk1', { x: 0, y: 0 });
    finishJobs();
    const paid = before.sub(stock('ore'));
    S().removeBuildingAt({ x: 0, y: 0 });
    expect(before.sub(stock('ore')).toNumber()).toBeCloseTo(paid.mul(0.25).toNumber(), 6);
  });

  it('снос недостроенного возвращает уплаченное и ни единицей больше', () => {
    const before = stock('ore');
    build('steel_smelter_mk1', { x: 0, y: 0 });
    S().removeBuildingAt({ x: 0, y: 0 });
    expect(stock('ore').toString()).toBe(before.toString());
  });

  it('возврат за понижение уровня доживает до следующего шага', () => {
    build('steel_smelter_mk1', { x: 0, y: 0 });
    finishJobs();
    S().upgradeBuildingAt({ x: 0, y: 0 });
    finishJobs();
    const before = stock('ore');

    S().downgradeBuildingAt({ x: 0, y: 0 });
    S().tick(0);

    expect(stock('ore').gt(before)).toBe(true);
    expect(S().resources.ore.amount.toString()).toBe(stock('ore').toString());
  });

  it('пока идёт улучшение, понизить нельзя: возврат ушёл бы дважды', () => {
    build('steel_smelter_mk1', { x: 0, y: 0 });
    finishJobs();
    S().upgradeBuildingAt({ x: 0, y: 0 });
    finishJobs();
    S().upgradeBuildingAt({ x: 0, y: 0 });
    const before = stock('ore');
    S().downgradeBuildingAt({ x: 0, y: 0 });
    expect(stock('ore').toString()).toBe(before.toString());
    expect(S().grid.tileLevels?.['0,0']).toBe(2);
  });
});

describe('корабли платят складом базы', () => {
  const ship = () => S().fleet.ships[0];
  const buy = () => { S().buildShip('fighter'); finishJobs(); };

  it('постройка списывает, отмена возвращает ровно столько же', () => {
    const before = stock('steel');
    S().buildShip('fighter');
    expect(before.sub(stock('steel')).toNumber()).toBe(SHIP_DEFINITIONS.fighter.buildCost.steel!.toNumber());
    S().cancelShipJob(S().fleet.buildQueue[0].id);
    expect(stock('steel').toString()).toBe(before.toString());
  });

  it('улучшение и ремонт списывают ресурсы, и шаг игры их не возвращает', () => {
    buy();
    const a = stock('steel');
    S().upgradeShip(ship().id);
    S().tick(0);
    expect(stock('steel').lt(a)).toBe(true);

    const b = stock('steel');
    useGameStore.setState((s) => ({ fleet: { ...s.fleet, ships: s.fleet.ships.map((x) => ({ ...x, hp: D(1) })) } }));
    // Цена — по доле урона (bigplan 73): сотая доля прочности уцелела, и за неё не берут.
    const price = shipRepairCost(ship()).steel!.toNumber();
    S().repairShip(ship().id);
    S().tick(0);
    expect(b.sub(stock('steel')).toNumber()).toBeCloseTo(price, 6);
  });

  it('разбор возвращает 30%, и они доживают до следующего шага', () => {
    buy();
    const before = stock('steel');
    S().scrapShip(ship().id);
    S().tick(0);
    expect(stock('steel').sub(before).toNumber()).toBeCloseTo(SHIP_DEFINITIONS.fighter.buildCost.steel!.mul(0.3).toNumber(), 6);
  });
});

describe('случайные последовательности действий', () => {
  // Без жилы и для базы: клетка подойдёт любая, и отказ «не там» не съедает ходы.
  const POOL = () =>
    S().buildings
      .filter((b) => canPlaceOnGrid(b.id, 'base') && !requiredDepositForBuilding(b.id) && Object.keys(b.baseCost).length > 0)
      .map((b) => b.id);

  it('запас ни одного ресурса не поднимается выше вложенного', () => {
    let builtTotal = 0;
    let refundedSteps = 0;

    for (let seed = 1; seed <= 20; seed++) {
      S().resetGame();
      fund();
      const rnd = seededRng(seed * 7919);
      const pick = <T,>(list: T[]): T => list[Math.floor(rnd() * list.length)];
      // Мало видов — длинные серии копий: именно на них росла цена «следующей» копии.
      const pool = Array.from({ length: 4 }, () => pick(POOL()));
      const discount = seed % 3 === 0 ? 10 : 0;
      useGameStore.setState((s) => ({ prestige: { ...s.prestige, upgrades: { ...s.prestige.upgrades, quantum_buildings: discount } } }));
      S().createPlatform(S().galaxies.currentGalaxyId, 'Случайная');
      const platformId = S().galaxies.platforms[0].id;

      const start = Object.fromEntries(RESOURCES.map((r) => [r, stock(r)])) as Record<ResourceType, ReturnType<typeof D>>;
      const startCredits = S().currency.credits;
      const active = () => (S().galaxies.activePlatformId ? S().galaxies.platforms.find((p) => p.id === platformId)!.grid : S().grid);
      const coords = () => Object.keys(active().tiles).map((k) => ({ x: Number(k.split(',')[0]), y: Number(k.split(',')[1]) }));
      const log: string[] = [];

      for (let step = 0; step < 70; step++) {
        const before = RESOURCES.map(stock);
        const roll = rnd();
        const here = coords();
        const at = here.length ? pick(here) : null;
        let name = 'ничего';
        if (roll < 0.34) { name = 'построил'; build(pick(pool), { x: Math.floor(rnd() * 10), y: Math.floor(rnd() * 10) }); }
        else if (roll < 0.42) { name = 'достроил'; finishJobs(); }
        else if (roll < 0.52 && at) { name = 'улучшил'; S().upgradeBuildingAt(at); }
        else if (roll < 0.55 && at) { name = 'макс'; S().maxUpgradeBuildingAt(at); }
        else if (roll < 0.63 && at) { name = 'понизил'; S().downgradeBuildingAt(at); }
        else if (roll < 0.71 && at) { name = 'отменил'; S().cancelTileJob(at); }
        else if (roll < 0.76 && at) { name = 'снёс'; S().removeBuildingAt(at); }
        else if (roll < 0.80) { name = 'снёс пачку'; S().removeBuildingsAt(here.filter(() => rnd() < 0.6)); }
        else if (roll < 0.86) { name = 'политики'; setPolicies(pick([[], ['energy_priority'], ['tax_benefits'], ['energy_priority', 'tax_benefits']])); }
        else if (roll < 0.90) { name = 'сетка'; S().setActivePlatform(S().galaxies.activePlatformId ? null : platformId); }
        else {
          const { ships, buildQueue } = S().fleet;
          const move = rnd();
          if (move < 0.4 || (!ships.length && !buildQueue.length)) { name = 'корабль'; S().buildShip(pick(Object.keys(SHIP_DEFINITIONS)) as ShipType); }
          else if (buildQueue.length && move < 0.7) { name = 'отмена корабля'; S().cancelShipJob(pick(buildQueue).id); }
          else if (ships.length) {
            const id = pick(ships).id;
            if (move < 0.8) { name = 'улучшил корабль'; S().upgradeShip(id); }
            else if (move < 0.9) { name = 'починил корабль'; S().repairShip(id); }
            else { name = 'разобрал корабль'; S().scrapShip(id); }
          }
        }
        // Шаг игры берёт запас из буфера базы: оплата мимо него вернулась бы прямо здесь.
        S().tick(0);

        log.push(name);
        if (name === 'построил') builtTotal++;
        if (RESOURCES.some((r, i) => stock(r).gt(before[i]))) refundedSteps++;
        for (const r of RESOURCES) {
          if (stock(r).gt(start[r].mul(1 + 1e-9))) {
            throw new Error(`зерно ${seed}, шаг ${step} (${log.slice(-6).join(' → ')}): ${r} ${start[r]} → ${stock(r)}`);
          }
        }
        if (S().currency.credits.gt(startCredits.mul(1 + 1e-9))) {
          throw new Error(`зерно ${seed}, шаг ${step} (${log.slice(-6).join(' → ')}): кредиты ${startCredits} → ${S().currency.credits}`);
        }
      }
    }

    // Сторож проверяет что-то только если стройка и возвраты действительно происходили.
    expect(builtTotal).toBeGreaterThan(300);
    expect(refundedSteps).toBeGreaterThan(100);
  }, 60_000);
});
