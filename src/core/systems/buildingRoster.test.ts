import { describe, expect, it } from 'vitest';
import { useGameStore } from '../../features/gameStore';
import { D } from '../math/format';
import type { GameState, SpacePlatform } from '../gameTypes';
import { baseRoster, platformRoster } from './buildingRoster';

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

describe('список стоящих зданий', () => {
  const powered = { '5,5': 'generator_mk1', '5,6': 'steel_smelter_mk1', '6,5': 'steel_smelter_mk1' };

  it('собирает по видам и молчит, когда всё работает', () => {
    expect(row(game(powered), 'steel_smelter_mk1')).toMatchObject({ busy: 0, stuck: 0, problem: null });
    expect(row(game(powered), 'steel_smelter_mk1')?.keys).toHaveLength(2);
  });

  it('называет сырьё, которого нет ни в здании, ни на складе', () => {
    expect(row(game(powered, {}, { carbon: [0, 1000] }), 'steel_smelter_mk1')).toMatchObject({
      stuck: 2,
      problem: { kind: 'input', resource: 'carbon' },
    });
  });

  it('полный склад — причина простоя', () => {
    expect(row(game(powered, {}, { steel: [1000, 1000] }), 'steel_smelter_mk1')?.problem).toEqual({ kind: 'full', resource: 'steel' });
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
    expect(row(two({ steel: [1000, 1000], ice: [0, 1000] }), 'steel_smelter_mk1')?.problem).toBeNull();
    expect(row(two({ steel: [1000, 1000], ice: [1000, 1000] }), 'steel_smelter_mk1')?.problem).toMatchObject({ kind: 'full' });
  });

  it('вне энергосети — раньше, чем про сырьё', () => {
    const far = game({ '1,1': 'generator_mk1', '15,15': 'steel_smelter_mk1' }, {}, { carbon: [0, 1000] });
    expect(row(far, 'steel_smelter_mk1')?.problem).toEqual({ kind: 'unpowered' });
  });

  it('стройка и выключенное — не поломка: стройка в счётчике, выключенное названо', () => {
    const state = game(powered, {
      tileJobs: { '5,6': { kind: 'build', startedAt: 0, finishAt: 1 } } as unknown as GameState['grid']['tileJobs'],
      tileDisabled: { '6,5': true },
    });
    expect(row(state, 'steel_smelter_mk1')).toMatchObject({ busy: 1, stuck: 1, problem: { kind: 'off' } });
  });

  it('клетка с бедой — первой, а виды с простоем — выше работающих', () => {
    const state = game({ ...powered, '7,5': 'warehouse_mk1' }, { tileDisabled: { '6,5': true } });
    expect(baseRoster(state)[0].buildingId).toBe('steel_smelter_mk1');
    expect(baseRoster(state)[0].keys[0]).toBe('6,5');
  });

  it('на платформе причину берёт у её тика', () => {
    const platform = {
      buildings: base.buildings,
      grid: { ...base.grid, tiles: { '1,1': 'miner_mk1' }, tileJobs: {}, tileDisabled: {} },
      status: { tileStates: { '1,1': 'no_power' } },
    } as unknown as SpacePlatform;
    expect(platformRoster(platform)[0].problem).toEqual({ kind: 'unpowered' });
  });
});
