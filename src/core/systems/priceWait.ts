/**
 * «НЕ ХВАТАЕТ: ЭНЕРГИЯ 28 — ЧЕРЕЗ 24 С» (bigplan 73).
 *
 * Серая кнопка говорила, чего не хватает, но не говорила, ждать ли: до генератора оставалось полминуты, а
 * игрок уходил искать, где взять энергию. Срок считается от показанной ставки склада — той же, что в
 * шапке. Где его не назвать честно (кредиты идут рывками, склад мал, ставка не растёт), его и нет.
 */
import type Decimal from 'break_eternity.js';
import type { Building, ResourceType } from '../gameTypes';
import { resourceLabel } from '../i18n/label';
import { formatNumber, formatRate, formatTime } from '../math/format';
import { shortageLine, type Shortage } from './placement';

const entriesOf = <T>(map: Partial<Record<ResourceType, T>> | undefined): Array<[ResourceType, T]> =>
  Object.entries(map ?? {}) as Array<[ResourceType, T]>;

/** Через сколько секунд накопится недостающее; null — не сказать: не копится, не поместится или нужны кредиты. */
export function secondsToAfford(shortage: Shortage, rateOf: (resource: ResourceType) => Decimal): number | null {
  if (shortage.missingCredits?.gt(0) || entriesOf(shortage.tooSmall).length > 0) return null;
  let wait = 0;
  for (const [res, amount] of entriesOf(shortage.missing)) {
    const rate = rateOf(res);
    if (!rate.gt(0)) return null;
    wait = Math.max(wait, amount.div(rate).toNumber());
  }
  return wait > 0 && Number.isFinite(wait) ? Math.ceil(wait) : null;
}

/**
 * Чего не хватает и сколько ждать: «Энергия 28 — через 24с»; '' — хватает всего. Цена больше самого склада —
 * ждать нечего, и об этом сказано: «Энергия 275 — накопитель вмещает 500». Энергия убывает — тоже: новичок ждал, а
 * «не хватает 204» превращалось в 286 и в 400 (bigplan 77).
 */
export function shortageNote(shortage: Shortage, rateOf: (resource: ResourceType) => Decimal): string {
  const line = shortageLine(shortage);
  const [small] = entriesOf(shortage.tooSmall);
  if (small) {
    const [res, { cap }] = small;
    return `${line} — ${res === 'energy' ? 'накопитель' : `склад под «${resourceLabel(res)}»`} вмещает ${formatNumber(cap)}`;
  }
  const energy = shortage.missing.energy ? rateOf('energy') : null;
  if (energy?.lt(0)) {
    const only = Object.keys(shortage.missing).length === 1 && !shortage.missingCredits?.gt(0);
    return `${line} — ${only ? '' : 'энергия '}убывает, ${formatRate(energy.neg())}: нужен ещё генератор`;
  }
  const wait = line ? secondsToAfford(shortage, rateOf) : null;
  return wait === null ? line : `${line} — через ${formatTime(wait)}`;
}

/** Сколько таких зданий прибавят недостающее место: «нужен конденсатор», а нужно их три (bigplan 77). */
export function storagesNeeded(storage: Building, resource: ResourceType, lack: Decimal): number {
  const each = storage.productionMultipliers?.[resource]?.toNumber() ?? 0;
  return each > 0 ? Math.max(1, Math.ceil(lack.toNumber() / each)) : 1;
}

/** Первое в каталоге здание, которое прибавляет место под ресурс: совет «склад мал» обязан назвать его. */
export function storageBuildingFor(resource: ResourceType, buildings: readonly Building[]): Building | undefined {
  return (
    buildings.find((b) => b.productionMultipliers?.[resource]?.gt(0)) ??
    // Склад прибавляет место всем ресурсам, а в паспорте у него названы не все (storageNetwork.ts).
    (resource === 'energy' ? undefined : buildings.find((b) => b.id === 'warehouse_mk1'))
  );
}
