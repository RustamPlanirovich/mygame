/** Шапка телефона первым показывает то, чего ждёт цель (bigplan 77). */
import { beforeEach, expect, it } from 'vitest';
import { useGameStore } from '../../features/gameStore';
import { SCENARIO, SCENARIO_IDS } from '../constants/scenario';
import type { ResourceType } from '../gameTypes';
import { D } from '../math/format';
import { goalShortage } from './goalShortage';

const S = () => useGameStore.getState();
/** Партия, в которой сейчас шаг `id`, а на складе — ровно `stock`. */
const at = (id: string, stock: Partial<Record<ResourceType, number>>) => {
  expect(SCENARIO.some((s) => s.id === id)).toBe(true);
  useGameStore.setState((s) => ({
    scenario: { ...s.scenario, completedIds: SCENARIO_IDS.slice(0, SCENARIO_IDS.indexOf(id)) },
    resources: Object.fromEntries(
      Object.entries(s.resources).map(([r, v]) => [r, { ...v, amount: D(stock[r as ResourceType] ?? 0) }]),
    ) as typeof s.resources,
  }));
};

beforeEach(() => S().resetGame());

it('называет недостающее на здание цели и замолкает, когда хватило', () => {
  const cost = Object.keys(S().buildings.find((b) => b.id === 'steel_smelter_mk1')!.baseCost).filter((r) => r !== 'energy');
  at('processing', {});
  expect(goalShortage(S())).toEqual(cost);
  at('processing', { [cost[0]]: 1e6 });
  expect(goalShortage(S())).toEqual(cost.slice(1));
  at('processing', Object.fromEntries(cost.map((r) => [r, 1e6])));
  expect(goalShortage(S())).toEqual([]);
});

it('цель не про постройку — молчит', () => {
  at('research', {});
  expect(goalShortage(S())).toEqual([]);
});
