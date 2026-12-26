/**
 * Зона склада — шаги по сотам, как у энергосети и на карте (bigplan 80). Карта красила зону сотами, а игра считала
 * сумму столбцов и строк: завод наискосок стоял в подсвеченной клетке и терял выпуск.
 */
import { describe, expect, it } from 'vitest';
import { buildLogisticsRoutes } from '../core/systems/logisticsRoutes';
import { calculateLogisticsEfficiency, isInLogisticsZone } from './logisticsHelpers';

const HUB = { x: 40, y: 40, radius: 10 };
const cells = Array.from({ length: 81 * 81 }, (_, i) => ({ x: i % 81, y: Math.floor(i / 81) }));

describe('зона склада', () => {
  it.each([[2, 19], [5, 91], [10, 331]])('радиус %i — %i клеток: правильный шестиугольник', (radius, count) => {
    for (const x of [40, 41]) expect(cells.filter((c) => isInLogisticsZone(x, 40, c.x, c.y, radius))).toHaveLength(count);
  });

  it('никто не выпал: всё, что входило по сумме столбцов и строк, входит и теперь', () => {
    const was = cells.filter((c) => Math.abs(c.x - HUB.x) + Math.abs(c.y - HUB.y) <= HUB.radius);
    expect(was).toHaveLength(221);
    expect(was.filter((c) => !isInLogisticsZone(HUB.x, HUB.y, c.x, c.y, HUB.radius))).toEqual([]);
  });

  it('завод в шести столбцах и шести строках от «Логистического Центра» штрафа не платит', () => {
    const farBase = { x: 0, y: 0 };
    expect(calculateLogisticsEfficiency({ x: 46, y: 46 }, farBase, [HUB], 'steel_smelter_mk1')).toBe(1);
    expect(calculateLogisticsEfficiency({ x: 46, y: 49 }, farBase, [HUB], 'steel_smelter_mk1')).toBeLessThan(1);
  });

  it('сырьё берут у ближнего по сотам', () => {
    const recipe = (id: string, production: object, consumption?: object) => ({ id, production, consumption }) as never;
    // От (10,10): (13,12) — четыре шага, (10,15) — пять; по сумме столбцов и строк было бы поровну.
    const routes = buildLogisticsRoutes({
      tiles: { '10,15': 'far', '13,12': 'near', '10,10': 'eater' },
      buildings: [recipe('far', { ore: 1 }), recipe('near', { ore: 1 }), recipe('eater', {}, { ore: 1 })],
      resources: { ore: 1 },
      baseKey: 'base',
      basePos: { x: 40, y: 40 },
    });
    expect(routes['10,10'].ore).toEqual(['13,12', '10,15', 'base']);
  });
});
