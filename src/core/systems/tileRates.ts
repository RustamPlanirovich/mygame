/**
 * СКОЛЬКО ВЫПУСКАЕТ И БЕРЁТ ОДНА КЛЕТКА (bigplan 73).
 *
 * Здание показывало паспорт × уровень — без режима, района и исследований, — и плавильня с «4.00/с» давала
 * складу шесть. Второй формулы здесь нет: ставки одной клетки считает тот же граф, что «Цепочки», из
 * множителей, которые записал сам шаг (outputMeter.ts).
 */
import type Decimal from 'break_eternity.js';
import type { Building, GridState, ResourceType } from '../gameTypes';
import { resourceLabel } from '../i18n/label';
import { paceText } from './buildingOutput';
import type { OutputMeter } from './outputMeter';
import { buildFieldGraph } from './productionGraph';

export interface TileRate {
  resource: ResourceType;
  rate: Decimal;
}

export interface TileRates {
  output: TileRate[];
  input: TileRate[];
}

/** `tileSettings` обязательно: инспектор передавал сетку без режимов, и «Форсаж» в карточке ничего не менял (bigplan 77). */
type RateGrid = Pick<GridState, 'tileLevels' | 'tileEvolutionLevels' | 'deposits'> & { tileSettings: GridState['tileSettings'] };

/**
 * Ставки клетки на уровне `level`, если её ничего не держит: ни нехватка сырья, ни полный склад, ни выключатель.
 * Энергии здесь нет — её вклад считает энергобаланс (energyFlow.tiles).
 */
export function tileRates(grid: RateGrid, building: Building, key: string, level: number, meter?: OutputMeter): TileRates {
  const field = buildFieldGraph({
    tiles: { [key]: building.id },
    buildings: [building],
    tileLevels: { [key]: level },
    tileEvolutionLevels: grid.tileEvolutionLevels,
    tileSettings: grid.tileSettings,
    deposits: grid.deposits,
    meter,
  });
  const of = (side: 'production' | 'consumption'): TileRate[] =>
    [...field.values()].filter((node) => node[side].gt(0)).map((node) => ({ resource: node.resource, rate: node[side] }));
  return { output: of('production'), input: of('consumption') };
}

/** «Сталь 4.00/с, Шлак 1.00/с»; '' — ставок нет. */
export const ratesText = (rates: readonly TileRate[]): string =>
  rates.map(({ resource, rate }) => `${resourceLabel(resource)} ${paceText(rate)}`).join(', ');
