import { describe, expect, it } from 'vitest';
import { createEnergyConsumptionData } from './analyticsHelpers';

const sum = (data: Array<{ value: unknown }>) => data.reduce((acc, item) => acc + Number(item.value), 0);

describe('круг «Потребление энергии» (аудит 12.2026, п. 56)', () => {
  it('в сумме даёт весь расход из шапки: бой и аренда — отдельной долей', () => {
    const data = createEnergyConsumptionData([{ name: 'Шахта', demand: 5 }, { name: 'Ферма', demand: 40 }, { name: 'Панель', demand: 0 }], 60);
    expect(data.map((item) => item.label)).toEqual(['Ферма', 'Шахта', 'Остальное']);
    expect(sum(data)).toBeCloseTo(60, 9);
  });

  it('мелкие потребители сворачиваются, а не пропадают из суммы', () => {
    const rows = Array.from({ length: 15 }, (_, i) => ({ name: `Здание ${i}`, demand: i + 1 }));
    const data = createEnergyConsumptionData(rows, 120);
    expect(data).toHaveLength(10);
    expect(sum(data)).toBeCloseTo(120, 9);
  });

  it('погрешность сложения отдельной строкой не показывается', () => {
    expect(createEnergyConsumptionData([{ name: 'Шахта', demand: 5 }], 5 + 1e-9)).toHaveLength(1);
    expect(createEnergyConsumptionData([], 0)).toEqual([]);
  });
});
