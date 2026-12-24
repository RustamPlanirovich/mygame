/**
 * НАГРАДА СЛОВАМИ — ОДНА ЗАПИСЬ НА ВСЮ ИГРУ: «500 ₡ · 50 ОИ · 30 влияния» (bigplan 73).
 *
 * Одни и те же очки исследований были «иссл.» в цели, «🔬» в поручениях, «RP» в справке, а достижение
 * о награде молчало совсем: три тысячи очков приходили без единого слова.
 */

import type Decimal from 'break_eternity.js';
import { D, formatNumber } from '../math/format';
import { resourceLabel } from './label';

/** Очки исследований коротко — там, где рядом стоит число. */
export const RESEARCH_POINTS_SHORT = 'ОИ';

type Amount = Decimal | number | string | undefined;

export interface RewardParts {
  credits?: Amount;
  researchPoints?: Amount;
  influence?: Amount;
  resources?: Partial<Record<string, Amount>>;
}

/** Число штук в предложении: «50», «14 159», «2.5M» — «50.0» из общего формата читалось бы как дробь. */
export function wholeNumber(amount: Amount): string {
  const n = D(amount ?? 0).floor();
  return n.lt(1e6) ? n.toNumber().toLocaleString('ru-RU') : formatNumber(n);
}

const part = (amount: Amount, unit: (n: string) => string): string[] =>
  D(amount ?? 0).gte(1) ? [unit(wholeNumber(amount))] : [];

/** Пустая строка — награды нет. */
export function rewardLabel(reward: RewardParts | undefined): string {
  if (!reward) return '';
  return [
    ...part(reward.credits, (n) => `${n} ₡`),
    ...part(reward.researchPoints, (n) => `${n} ${RESEARCH_POINTS_SHORT}`),
    ...part(reward.influence, (n) => `${n} влияния`),
    ...Object.entries(reward.resources ?? {}).flatMap(([id, amount]) => part(amount, (n) => `${resourceLabel(id)} ${n}`)),
  ].join(' · ');
}
