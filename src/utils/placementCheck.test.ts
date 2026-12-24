/**
 * Предупреждения при постановке здания (решение Rustam, чат #639).
 *
 * Пока правила соседства не находили ни одного здания, эта проверка выходила на первой строке
 * («правил нет — всё хорошо»), и окно предупреждений не появлялось никогда. С ожившими
 * правилами оно ожило тоже — и «вне энергосети» в нём было КРИТИЧЕСКИМ, то есть запрещало
 * ставить майнер до генератора. Здесь закреплено, что это предупреждение, а не запрет, что
 * оно одинаково для зданий с правилами и без, и что удачное соседство окна не требует.
 */

import { describe, expect, it } from 'vitest';
import { BUILDINGS_WITH_PROXIMITY } from '../core/constants/buildings';
import { checkBuildingPlacement } from './placementCheck';

const catalog = BUILDINGS_WITH_PROXIMITY;
const byId = (id: string) => catalog.find((b) => b.id === id)!;
const needsConfirm = (check: ReturnType<typeof checkBuildingPlacement>) =>
  check.warnings.some((w) => w.level !== 'info');

describe('checkBuildingPlacement', () => {
  it('вне энергосети — предупреждение, но строить можно', () => {
    const check = checkBuildingPlacement(10, 10, byId('miner_mk1'), catalog, {});
    expect(check.canPlace).toBe(true);
    expect(check.warnings.some((w) => w.level === 'warning' && w.icon === '⚡')).toBe(true);
    expect(needsConfirm(check)).toBe(true);
  });

  it('расстояние — в шагах по клеткам, заголовок окна не успокаивает (bigplan 71, Б34)', () => {
    // Шесть столбцов вправо и три строки вниз на шестиугольниках — шесть шагов, а не девять.
    const check = checkBuildingPlacement(16, 13, byId('miner_mk1'), catalog, { '10,10': 'generator_mk1' });
    expect(check.warnings[0].message).toContain('6 клеток, нужно не больше 3.');
    expect(check.quality).toBe('unpowered');
  });

  it('то же для здания без правил соседства — проверка не зависит от правил', () => {
    const lab = byId('research_center_mk1');
    expect(lab.proximityRules ?? []).toHaveLength(0);
    const check = checkBuildingPlacement(10, 10, lab, catalog, {});
    expect(check.warnings.some((w) => w.icon === '⚡')).toBe(true);
  });

  it('в зоне генератора и рядом с ускорителем — окна не нужно, бонус лишь упомянут', () => {
    const tiles = { '9,10': 'generator_mk1', '12,10': 'resource_accelerator_mk1' };
    const check = checkBuildingPlacement(10, 10, byId('miner_mk1'), catalog, tiles);
    expect(check.multiplier).toBeCloseTo(1.5);
    expect(needsConfirm(check)).toBe(false);
  });

  it('место для числа в правиле не попадает на экран (bigplan 73)', () => {
    // Рядом с каждым зданием по очереди стоят все остальные: так срабатывают все правила каталога.
    const texts = catalog.flatMap((b) =>
      catalog.flatMap((other) =>
        checkBuildingPlacement(10, 10, b, catalog, { '9,10': other.id, '10,9': other.id }).warnings.map((w) => w.message),
      ),
    );
    expect(texts.some((t) => t.includes('за каждую соседнюю электростанцию'))).toBe(true);
    expect(texts.filter((t) => /count|[{}]|\(N\)/.test(t))).toEqual([]);
  });
});
