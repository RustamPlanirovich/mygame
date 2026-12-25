import { describe, expect, it } from 'vitest';
import { BUILDINGS_WITH_PROXIMITY } from '../constants/buildings';
import { D } from '../math/format';
import { buildFieldGraph } from './productionGraph';
import { modesLine, outputsByBuilding, rosterLine } from './rosterFacts';

describe('строка вида в «Зданиях» (bigplan 77)', () => {
  it('уровни от и до, выпуск — сумма всех зданий вида', () => {
    const miner = BUILDINGS_WITH_PROXIMITY.find((b) => b.id === 'miner_mk1')!;
    const graph = buildFieldGraph({
      tiles: { '0,0': miner.id, '1,0': miner.id },
      tileLevels: { '0,0': 2, '1,0': 18 },
      deposits: { '0,0': 'ore', '1,0': 'ore' },
      buildings: BUILDINGS_WITH_PROXIMITY,
    });
    const outputs = outputsByBuilding(graph).get(miner.id)!;
    expect(outputs[0].rate.toNumber()).toBeCloseTo(20 * Number(miner.production.ore), 9);
    expect(rosterLine([2, 18], outputs)).toBe('ур. 2–18 · Руда +12.0/с');
  });

  it('один уровень — одним числом, энергия — молнией; нечего сказать — пусто', () => {
    expect(rosterLine([3, 3], [{ resource: 'energy', rate: D(8) }])).toBe('ур. 3 · +8.00 ⚡/с');
    expect(rosterLine([])).toBe('');
  });

  it('стоят все — ставка названа тем, что было бы, а не выпуском', () => {
    const ore = [{ resource: 'ore' as const, rate: D(51.5) }];
    expect(rosterLine([2, 3], ore, true)).toBe('ур. 2–3 · без простоя: Руда +51.5/с');
    expect(rosterLine([2, 3], [], true)).toBe('ур. 2–3');
  });

  it('режимы: обычный не называем', () => {
    expect(modesLine({ normal: 9, overclock: 6, economy: 2 })).toBe('форсаж\u00a0×6 · экономия\u00a0×2');
    expect(modesLine({ normal: 9, overclock: 0, economy: 0 })).toBe('');
  });
});
