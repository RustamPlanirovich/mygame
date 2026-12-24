/**
 * КТО ДАЁТ ЭНЕРГИЮ И КТО ЕЁ ЕСТ — двумя списками для раздела «Энергия и экология».
 *
 * Числа — из энергобаланса тика, того же, что в шапке (аудит 12.2026, п. 56): сумма каждого списка обязана
 * сойтись с ней. Поэтому то, что идёт не через здания (бой, аренда подпрограмм, мегаструктуры), — отдельными
 * строками, а не пропадает.
 */

import type { Building, GameState } from '../gameTypes';
import { energyByBuilding } from './energyBalance';

export interface EnergyShare {
  id: string;
  name: string;
  /** Сколько клеток; 0 — не здания на поле. */
  tiles: number;
  /** ⚡/с, всегда больше нуля. */
  total: number;
  /** Доля от суммы своего списка, 0..1. */
  share: number;
}

export type EnergySidesInput = Pick<GameState, 'energyProduction' | 'energyConsumption' | 'energyDemonRent' | 'energyOther'> & {
  buildings: readonly Building[];
  tiles: GameState['grid']['tiles'];
  flows: GameState['energyFlow']['tiles'];
};

/** Погрешность сложения отдельной строкой не показываем. */
const NOISE = 1e-6;

function side(rows: Omit<EnergyShare, 'share'>[]): EnergyShare[] {
  const real = rows.filter((row) => row.total > NOISE).sort((a, b) => b.total - a.total);
  const sum = real.reduce((acc, row) => acc + row.total, 0);
  return real.map((row) => ({ ...row, share: row.total / sum }));
}

/** Оба списка, крупные первыми. */
export function energySides(input: EnergySidesInput): { makers: EnergyShare[]; eaters: EnergyShare[] } {
  const rows = energyByBuilding(input.tiles, input.flows, [...input.buildings]);
  const byStations = rows.reduce((sum, row) => sum + row.output, 0);
  const byBuildings = rows.reduce((sum, row) => sum + row.demand, 0);
  const other = input.energyOther.toNumber();
  return {
    makers: side([
      ...rows.map(({ id, name, tiles, output }) => ({ id, name, tiles, total: output })),
      { id: '@mega', name: 'Мегаструктуры', tiles: 0, total: input.energyProduction.toNumber() - byStations },
      { id: '@export', name: 'Выручка экспорта', tiles: 0, total: -other },
    ]),
    eaters: side([
      ...rows.map(({ id, name, tiles, demand }) => ({ id, name, tiles, total: demand })),
      { id: '@combat', name: 'Оборона в бою', tiles: 0, total: input.energyConsumption.toNumber() - byBuildings },
      { id: '@rent', name: 'Аренда подпрограмм', tiles: 0, total: input.energyDemonRent.toNumber() },
      { id: '@other', name: 'Закупки и работа подпрограмм', tiles: 0, total: other },
    ]),
  };
}
