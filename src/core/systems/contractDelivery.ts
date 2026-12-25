/**
 * СДАЧА КОНТРАКТОВ: ЧТО УЙДЁТ И ЧТО ПРИДЁТ (bigplan 77).
 *
 * Пять готовых контрактов сдавали пятью нажатиями, и о каждом игра молчала: уведомление приходило, только если была
 * надбавка. Счёт один на кнопку «Сдать все», на строку после неё и на саму сдачу — разойтись им негде. Готовые вместе
 * могут просить больше, чем лежит на складе: груз списываем по очереди, и последний честно остаётся ждать.
 */
import type Decimal from 'break_eternity.js';
import type { Contract, ResourceType } from '../gameTypes';
import { plural } from '../i18n/plural';
import { RESEARCH_POINTS_SHORT } from '../i18n/rewardLabel';
import { D } from '../math/format';
import { contractCredits, hasSpeedBonus, type MarketView } from './contracts';
import { pieces } from './spotDeal';

export interface Delivery {
  /** Что сдаётся на самом деле. */
  done: Contract[];
  /** Груз со склада базы, всех контрактов вместе. */
  cargo: Partial<Record<ResourceType, Decimal>>;
  credits: Decimal;
  researchPoints: Decimal;
  influence: Decimal;
  /** Хотя бы у одного сработала надбавка за скорость. */
  fast: boolean;
}

export function deliverContracts(input: {
  contracts: readonly Contract[];
  haveOf: (resource: ResourceType) => Decimal;
  market: MarketView;
  now: number;
}): Delivery {
  const { contracts, haveOf, market, now } = input;
  const out: Delivery = { done: [], cargo: {}, credits: D(0), researchPoints: D(0), influence: D(0), fast: false };
  for (const contract of contracts) {
    const needs = Object.entries(contract.requirements) as [ResourceType, Decimal][];
    if (needs.some(([r, amount]) => haveOf(r).sub(out.cargo[r] ?? 0).lt(amount))) continue;
    for (const [r, amount] of needs) out.cargo[r] = D(amount).add(out.cargo[r] ?? 0);
    out.done.push(contract);

    // Кредиты — с потолком от цены покупки груза, иначе «купил — сдал» печатал бы деньги.
    const pay = contractCredits(contract, market, now);
    out.credits = out.credits.add(pay.reward).add(pay.bonus);
    const bonus = hasSpeedBonus(contract, now) ? contract.speedBonus : undefined;
    out.researchPoints = out.researchPoints.add(contract.rewards.researchPoints ?? 0).add(bonus?.researchPoints ?? 0);
    out.influence = out.influence.add(contract.rewards.influence ?? 0).add(bonus?.influence ?? 0);
    if (bonus && [pay.bonus, D(bonus.researchPoints ?? 0), D(bonus.influence ?? 0)].some((n) => n.gt(0))) out.fast = true;
  }
  return out;
}

/** «+606 ₡, +30 ОИ, +7.50 влияния» — сумма вместе с надбавкой. */
export function deliveryPay({ credits, researchPoints, influence }: Delivery): string {
  return [
    { amount: credits, unit: '₡' },
    { amount: researchPoints, unit: RESEARCH_POINTS_SHORT },
    { amount: influence, unit: 'влияния' },
  ]
    .filter((part) => part.amount.gte(0.01))
    .map((part) => `+${pieces(part.amount)} ${part.unit}`)
    .join(', ');
}

/** Заголовок и итог сдачи — уведомлению и строке в «Контрактах». */
export function deliveryText(delivery: Delivery): { title: string; message: string } {
  const count = delivery.done.length;
  const pay = deliveryPay(delivery) || 'награды нет';
  return {
    title: count === 1 ? 'Контракт сдан' : `Сдано ${count} ${plural(count, 'контракт', 'контракта', 'контрактов')}`,
    message: delivery.fast ? `${pay} — с надбавкой за скорость` : pay,
  };
}
