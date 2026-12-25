/**
 * КОНТРАКТЫ ПО ПОРЯДКУ ДЕЛА И «ДОКУПИТЬ НЕДОСТАЮЩЕЕ» (bigplan 73).
 *
 * Карточки стояли в порядке выдачи: готовый к сдаче мог лежать пятым, под тремя, к которым игрок не успеет, а
 * чтобы добрать двадцать единиц стали, надо было запомнить число, уйти на «Торговлю» и вернуться. Здесь решается,
 * какой контракт показать первым и во что обойдётся докупить остаток. Покупает обычная сделка «Торговли»
 * (`buyResource`): цена — marketPrice.ts, а круг «купил — сдал» денег не приносит, это держит потолок в contracts.ts.
 */
import type Decimal from 'break_eternity.js';
import type { ContractAnalysis, ContractResourceAnalysis, ResourceType, TradeResourceType } from '../gameTypes';
import { wholeNumber } from '../i18n/rewardLabel';
import { D } from '../math/format';

/** Что игроку делать: сдать сейчас, довести до конца, пропустить. */
export type ContractStage = 'ready' | 'possible' | 'late';

export interface TopUpOffer {
  resource: TradeResourceType;
  /** Сколько купить: вверх до целого, чтобы «почти хватает» не оставалось после сделки. */
  amount: Decimal;
  cost: Decimal;
  /** Почему купить нельзя; null — можно. */
  refusal: string | null;
}

export interface TopUpView {
  credits: Decimal;
  capacityOf: (resource: ResourceType) => Decimal;
  /** Цена покупки единицы; null — рынок этого не продаёт (или ещё не продаёт). */
  buyPriceOf: (resource: ResourceType) => Decimal | null;
}

export interface ContractTopUp {
  offers: TopUpOffer[];
  /** Во что обойдётся всё недостающее. */
  total: Decimal;
  /** Всё недостающее можно купить прямо сейчас. */
  complete: boolean;
}

export function contractTopUp(perResource: readonly ContractResourceAnalysis[], view: TopUpView): ContractTopUp {
  const offers: TopUpOffer[] = [];
  let total = D(0);
  let complete = true;
  for (const { resource, needed, current, remaining } of perResource) {
    if (remaining.lte(0)) continue;
    const price = view.buyPriceOf(resource);
    if (!price) {
      complete = false;
      continue;
    }
    const cap = view.capacityOf(resource);
    const amount = remaining.ceil().min(cap.sub(current)).max(remaining);
    const cost = price.mul(amount);
    total = total.add(cost);
    const refusal = needed.gt(cap)
      ? `Склад вмещает ${wholeNumber(cap)}, а нужно ${wholeNumber(needed.ceil())}.`
      : cost.gt(view.credits)
        ? `Не хватает ${wholeNumber(cost.sub(view.credits).ceil())} ₡.`
        : null;
    if (refusal) complete = false;
    offers.push({ resource: resource as TradeResourceType, amount, cost, refusal });
  }
  // Каждая покупка по отдельности по карману, а все вместе — нет.
  return { offers, total, complete: complete && offers.length > 0 && total.lte(view.credits) };
}

export function contractStage(analysis: Pick<ContractAnalysis, 'overallStatus'>, topUp: ContractTopUp): ContractStage {
  if (analysis.overallStatus === 'ready') return 'ready';
  if (analysis.overallStatus === 'on_track' || analysis.overallStatus === 'at_risk') return 'possible';
  return topUp.complete ? 'possible' : 'late';
}

const STAGES: readonly ContractStage[] = ['ready', 'possible', 'late'];

/** Готовые, потом выполнимые, потом остальные; внутри — у кого срок ближе. */
export const byContractStage = (
  a: { stage: ContractStage; expiresAt: number },
  b: { stage: ContractStage; expiresAt: number },
): number => STAGES.indexOf(a.stage) - STAGES.indexOf(b.stage) || a.expiresAt - b.expiresAt;

/** Стоит ли докупать: кредитами контракт платит меньше рынка, и узнать об этом надо до покупки. */
export function topUpVerdict(total: Decimal, reward: Decimal): string | null {
  if (total.lte(0)) return null;
  const rest = reward.sub(total);
  return rest.gte(0)
    ? `После докупки от награды останется ${wholeNumber(rest)} ₡.`
    : `Докупка на ${wholeNumber(rest.neg().ceil())} ₡ дороже кредитов в награде — выгода только во влиянии и ОИ.`;
}
