import { describe, expect, it } from 'vitest';
import type { Building } from '../gameTypes';
import { D } from '../math/format';
import { energySides, type EnergySidesInput } from './energySides';

const building = (id: string, name: string) => ({ id, name }) as Building;
const input = (over: Partial<EnergySidesInput> = {}): EnergySidesInput => ({
  buildings: [building('gen', 'Генератор'), building('mine', 'Шахта'), building('farm', 'Ферма')],
  tiles: { '0,0': 'gen', '1,0': 'mine', '2,0': 'farm', '3,0': 'farm' },
  flows: { '0,0': 60, '1,0': -5, '2,0': -20, '3,0': -20 },
  energyProduction: D(60), energyConsumption: D(45), energyDemonRent: D(0), energyOther: D(0),
  ...over,
});
const sum = (rows: { total: number }[]) => rows.reduce((acc, row) => acc + row.total, 0);

describe('кто даёт энергию и кто ест (аудит 12.2026, п. 56)', () => {
  it('оба списка в сумме дают числа шапки: бой, аренда и мегаструктуры — своими строками', () => {
    const { makers, eaters } = energySides(input({ energyProduction: D(100), energyConsumption: D(60), energyDemonRent: D(7), energyOther: D(3) }));
    expect(sum(makers)).toBeCloseTo(100, 9);
    expect(sum(eaters)).toBeCloseTo(60 + 7 + 3, 9);
    expect(makers.map((row) => row.name)).toEqual(['Генератор', 'Мегаструктуры']);
    expect(eaters.map((row) => row.name)).toEqual(['Ферма', 'Оборона в бою', 'Аренда подпрограмм', 'Шахта', 'Закупки и работа подпрограмм']);
    expect(eaters[0]).toMatchObject({ tiles: 2, total: 40 });
    expect(eaters.reduce((acc, row) => acc + row.share, 0)).toBeCloseTo(1, 9);
  });

  it('выручка экспорта — это приход, а не расход', () => {
    const { makers, eaters } = energySides(input({ energyOther: D(-12) }));
    expect(makers.find((row) => row.id === '@export')?.total).toBe(12);
    expect(eaters.some((row) => row.id === '@other')).toBe(false);
  });

  it('погрешность сложения и пустая база лишних строк не дают', () => {
    expect(energySides(input({ energyConsumption: D(45 + 1e-9) })).eaters.map((row) => row.id)).toEqual(['farm', 'mine']);
    expect(energySides(input({ tiles: {}, flows: {}, energyProduction: D(0), energyConsumption: D(0) }))).toEqual({ makers: [], eaters: [] });
  });
});
