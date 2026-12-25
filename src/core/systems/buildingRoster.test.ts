import { describe, expect, it } from 'vitest';
import { useGameStore } from '../../features/gameStore';
import { D } from '../math/format';
import type { GameState, SpacePlatform } from '../gameTypes';
import { baseRoster, platformRoster, rosterJobs } from './buildingRoster';

const base = useGameStore.getInitialState();

/** База с данными зданиями; генератор рядом, руды и углерода хватает. */
function game(tiles: Record<string, string>, over: Partial<GameState['grid']> = {}, stock: Record<string, [number, number]> = {}): GameState {
  const resources = { ...base.resources };
  for (const [id, [amount, max]] of Object.entries({ ore: [100, 1000], carbon: [100, 1000], steel: [0, 1000], ...stock })) {
    const key = id as keyof typeof resources;
    resources[key] = { ...resources[key], amount: D(amount), max: D(max) };
  }
  return { ...base, resources, grid: { ...base.grid, tiles, tileJobs: {}, tileDisabled: {}, buffers: { base: {} }, ...over } };
}

const row = (state: GameState, id: string) => baseRoster(state).find((g) => g.buildingId === id);
const problem = (state: GameState, id: string) => row(state, id)?.issues[0]?.problem ?? null;

describe('список стоящих зданий', () => {
  const powered = { '5,5': 'generator_mk1', '5,6': 'steel_smelter_mk1', '6,5': 'steel_smelter_mk1' };

  it('собирает по видам и молчит, когда всё работает', () => {
    expect(row(game(powered), 'steel_smelter_mk1')).toMatchObject({ busy: 0, stuck: [], issues: [] });
    expect(row(game(powered), 'steel_smelter_mk1')?.keys).toHaveLength(2);
  });

  it('называет сырьё, которого нет ни в здании, ни на складе', () => {
    expect(row(game(powered, {}, { carbon: [0, 1000] }), 'steel_smelter_mk1')).toMatchObject({
      stuck: ['5,6', '6,5'],
      issues: [{ problem: { kind: 'input', resource: 'carbon' }, keys: ['5,6', '6,5'] }],
    });
  });

  it('полный склад — причина простоя', () => {
    expect(problem(game(powered, {}, { steel: [1000, 1000] }), 'steel_smelter_mk1')).toEqual({ kind: 'full', resource: 'steel' });
  });

  it('полон один выпуск из двух — здание ещё работает на второй', () => {
    // Плавильне приписан второй выпуск: у настоящих двойных производств своё сырьё и своя эра.
    const two = (stock: Record<string, [number, number]>): GameState => {
      const state = game(powered, {}, stock);
      return {
        ...state,
        buildings: state.buildings.map((b) => (b.id === 'steel_smelter_mk1' ? { ...b, production: { steel: D(1), ice: D(1) } } : b)),
      };
    };
    expect(problem(two({ steel: [1000, 1000], ice: [0, 1000] }), 'steel_smelter_mk1')).toBeNull();
    expect(problem(two({ steel: [1000, 1000], ice: [1000, 1000] }), 'steel_smelter_mk1')).toMatchObject({ kind: 'full' });
  });

  it('вне энергосети — раньше, чем про сырьё', () => {
    const far = game({ '1,1': 'generator_mk1', '15,15': 'steel_smelter_mk1' }, {}, { carbon: [0, 1000] });
    expect(problem(far, 'steel_smelter_mk1')).toEqual({ kind: 'unpowered' });
  });

  it('стройка и выключенное — не поломка: стройка в счётчике, выключенное названо', () => {
    const state = game(powered, {
      tileJobs: { '5,6': { kind: 'build', startedAt: 0, finishAt: 1 } } as unknown as GameState['grid']['tileJobs'],
      tileDisabled: { '6,5': true },
    });
    expect(row(state, 'steel_smelter_mk1')).toMatchObject({ busy: 1, stuck: ['6,5'], issues: [{ problem: { kind: 'off' } }] });
  });

  it('клетка с бедой — первой, а виды с простоем — выше работающих', () => {
    const state = game({ ...powered, '7,5': 'warehouse_mk1' }, { tileDisabled: { '6,5': true } });
    expect(baseRoster(state)[0].buildingId).toBe('steel_smelter_mk1');
    expect(baseRoster(state)[0].keys[0]).toBe('6,5');
  });

  it('на платформе причину берёт у её тика', () => {
    const platform = {
      // Как в игре: собственный список зданий у платформы пуст, стоящее знает только сетка (bigplan 77).
      buildings: [],
      grid: { ...base.grid, tiles: { '1,1': 'miner_mk1', '2,2': 'fuel_power_plant_mk1' }, tileJobs: {}, tileDisabled: {} },
      status: { tileStates: { '1,1': 'no_power', '2,2': 'no_fuel' } },
    } as unknown as SpacePlatform;
    const rows = platformRoster(platform, base.buildings);
    const problemOf = (id: string) => rows.find((g) => g.buildingId === id)?.issues[0].problem;
    expect(problemOf('miner_mk1')).toEqual({ kind: 'unpowered' });
    expect(problemOf('fuel_power_plant_mk1')).toEqual({ kind: 'no_fuel' });
  });

  it('называет все причины вида, а не одну: «стоят 1 из 2» прятало вторую плавильню', () => {
    const state = game({ ...powered, '15,15': 'steel_smelter_mk1' }, { tileDisabled: { '6,5': true } }, { carbon: [0, 1000] });
    const smelter = row(state, 'steel_smelter_mk1');
    expect(smelter?.stuck).toHaveLength(3);
    expect(smelter?.issues.map((i) => i.problem.kind)).toEqual(['unpowered', 'input', 'off']);
  });

  it('остановленное политикой названо: сырьё есть, склад пуст, а здание стоит', () => {
    const row = baseRoster(game(powered), new Set(['steel_smelter_mk1'])).find((g) => g.buildingId === 'steel_smelter_mk1');
    expect(row?.issues[0]).toMatchObject({ problem: { kind: 'policy' }, keys: ['5,6', '6,5'] });
  });

  it('сломанное — выше выключенного: выключил сам игрок', () => {
    const off = { '7,5': 'carbon_harvester_mk1', '7,6': 'carbon_harvester_mk1', '6,6': 'carbon_harvester_mk1' };
    const state = game(
      { '5,5': 'generator_mk1', '6,5': 'steel_smelter_mk1', ...off },
      { tileDisabled: Object.fromEntries(Object.keys(off).map((k) => [k, true])) },
      { carbon: [0, 1000] },
    );
    expect(baseRoster(state).map((g) => g.buildingId).slice(0, 2)).toEqual(['steel_smelter_mk1', 'carbon_harvester_mk1']);
  });
});

describe('что строится и улучшается', () => {
  it('ближнее первым; у улучшения назван уровень, у стройки — нет', () => {
    const tileJobs = {
      '5,6': { kind: 'upgrade', buildingId: 'steel_smelter_mk1', startedAt: 0, duration: 9000, targetLevel: 4 },
      '6,5': { kind: 'build', buildingId: 'generator_mk1', startedAt: 1000, duration: 5000 },
    } as unknown as GameState['grid']['tileJobs'];
    const jobs = rosterJobs({ tiles: {}, tileJobs }, base.buildings);
    expect(jobs.map((j) => [j.key, j.toLevel, j.finishAt])).toEqual([
      ['6,5', null, 6000],
      ['5,6', 4, 9000],
    ]);
    expect(jobs[1].name).toBe('Плавильня: Сталь');
    expect(rosterJobs({ tiles: {}, tileJobs: {} }, base.buildings)).toEqual([]);
  });
});
