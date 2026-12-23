/**
 * АВТОПРОДАЖА ИЗ НАСТРОЕК ЗДАНИЯ — сколько единиц продать со склада базы за этот шаг.
 *
 * Вынесено из тика (аудит 12.2026, п. 58): продажа стояла в самом конце обработки клетки, а
 * здание с полным складом выходило из неё раньше. То есть автопродажа молчала ровно тогда,
 * когда нужна, — сталь стояла на 300 из 300, а при 95% продавалась. Теперь тик зовёт этот
 * расчёт из обоих мест, и правило порога живёт в одном.
 */

import type Decimal from 'break_eternity.js';
import { D } from '../math/format';

export interface AutoSellRule {
  enabled: boolean;
  /** Порог заполнения склада, %: ниже него не продаём. */
  threshold: number;
  /** Сколько оставить на складе. */
  keepAmount?: string;
  /** Не продавать дешевле этой цены за единицу. */
  minPrice?: string;
}

export function autoSellAmount(input: {
  rule: AutoSellRule;
  /** Запас на складе базы. */
  have: Decimal;
  /** Вместимость склада. */
  cap: Decimal;
  /** Цена, которую игрок получит за единицу. */
  unitPrice: Decimal;
  /** Пропускная способность линии за этот шаг. */
  maxUnits: Decimal;
}): Decimal {
  const { rule, have, cap, unitPrice, maxUnits } = input;
  const none = D(0);
  if (!rule.enabled || have.lte(0) || cap.lte(0) || unitPrice.lte(0)) return none;
  if (have.div(cap).mul(100).lt(rule.threshold)) return none;
  if (rule.minPrice && unitPrice.lt(D(rule.minPrice))) return none;
  return have.sub(D(rule.keepAmount || '0')).min(maxUnits).max(none);
}
