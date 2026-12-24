/**
 * ТРЕВОГА «СКЛАД ПОЛОН» В ШАПКЕ (bigplan 71).
 *
 * Энергия сюда не входит: накопитель при запасе хода полон всегда — это норма, а не простой. Плашка
 * «СКЛАД ПОЛОН» из-за него горела у каждой здоровой базы, и настоящий полный склад в ней не замечали.
 */

import type Decimal from 'break_eternity.js';
import type { ResourceType } from '../gameTypes';

/** С какой доли склад считается полным: последние проценты добытчик добирает рывками. */
const FULL_SHARE = 0.95;

/** Ресурсы, которым больше некуда складываться. */
export function fullStorages(
  resources: Partial<Record<ResourceType, { amount: Decimal; max: Decimal }>>,
): ResourceType[] {
  return (Object.keys(resources) as ResourceType[]).filter((key) => {
    const r = resources[key];
    return key !== 'energy' && r !== undefined && r.max.gt(0) && r.amount.gte(r.max.mul(FULL_SHARE));
  });
}
