import type Decimal from 'break_eternity.js';
import { resourceLabel } from '../i18n/label';
import { formatNumber } from '../math/format';

/**
 * Строка добычи в отчёте экспедиции (аудит 12.2026, п. 188).
 *
 * Отчёт печатал сырой id («steel: +120») и врал при полном складе: добыча кладётся в буфер базы, а
 * следом тик обрезает буфер по вместимости. Игрок читал «+120» и не находил на складе ничего.
 *
 * @param stored сколько лежало на складе ДО начисления
 * @param cap    вместимость склада по этому ресурсу
 */
export function expeditionLootLine(
  resource: string,
  amount: Decimal,
  stored: Decimal,
  cap: Decimal,
): string {
  const room = cap.sub(stored).max(0);
  const credited = amount.min(room);
  const lost = amount.sub(credited);
  const label = resourceLabel(resource);
  if (lost.lte(0)) return `${label}: +${formatNumber(amount)}`;
  if (credited.lte(0)) return `${label}: склад полон, ${formatNumber(amount)} не поместилось`;
  return `${label}: +${formatNumber(credited)} (не поместилось ${formatNumber(lost)})`;
}
