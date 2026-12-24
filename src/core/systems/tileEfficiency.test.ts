import { describe, expect, it } from 'vitest';
import { tileEfficiency } from './tileEfficiency';

const healthy = {
  powered: true,
  energyOnly: false,
  energyEfficiency: 1,
  pollutionEfficiency: 1,
  hull: 1,
  logisticsEfficiency: 1,
  starved: false,
};

describe('эффективность клетки на карте', () => {
  it('всё по 100 % — зелёная', () => {
    expect(tileEfficiency(healthy)).toEqual({ ratio: 1, tone: 'ok' });
  });

  it('множители перемножаются, как в тике, и цвет меняется по порогам', () => {
    expect(tileEfficiency({ ...healthy, energyEfficiency: 0.8 }).tone).toBe('warn');
    expect(tileEfficiency({ ...healthy, energyEfficiency: 0.8, logisticsEfficiency: 0.5 }).tone).toBe('bad');
    expect(tileEfficiency({ ...healthy, pollutionEfficiency: 0.7, logisticsEfficiency: 0.9 }).ratio).toBeCloseTo(0.63);
  });

  it('без питания и с пустым входом — красная, даже если множители по 100 %', () => {
    expect(tileEfficiency({ ...healthy, powered: false }).tone).toBe('bad');
    expect(tileEfficiency({ ...healthy, starved: true }).tone).toBe('bad');
  });

  it('у чисто энергетического здания множители сети и логистики не учитываются', () => {
    const generator = { ...healthy, energyOnly: true, energyEfficiency: 0.2, logisticsEfficiency: 0.3 };
    expect(tileEfficiency(generator)).toEqual({ ratio: 1, tone: 'ok' });
  });

  it('разбитый корпус режет всё — и завод, и электростанцию (bigplan 71)', () => {
    expect(tileEfficiency({ ...healthy, hull: 0.6 })).toEqual({ ratio: 0.6, tone: 'warn' });
    expect(tileEfficiency({ ...healthy, energyOnly: true, hull: 0.6 }).tone).toBe('warn');
  });
});
