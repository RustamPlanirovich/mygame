/**
 * ЦЕНА СДЕЛКИ НА РЫНКЕ БАЗЫ — ОДНА ФУНКЦИЯ НА ВСЕ СДЕЛКИ (аудит 12.2026, п. 27, 103, 130).
 *
 * ЧТО ЛОМАЛОСЬ. Цену считали в шести местах, и везде по-своему: ручная покупка учитывала
 * событие рынка, автопродажа и Брокер — нет; «Маржа» действовала на автопродажу, но не на
 * ручную продажу; «Свободный рынок» и удешевлял покупку, и удорожал продажу. Стоило двум
 * расчётам разойтись, как круг «купил — продал» приносил деньги из воздуха: 20 кругов под
 * «Свободным рынком» — 1000 → 8401 ₡, кризис ×0,5 с автопродажей — +132 тыс. ₡ за 5 минут.
 *
 * ПРАВИЛО. Котировка = цена × событие. Продажа = котировка × `sell`, покупка = котировка ×
 * `buy`, и `buy` ВСЕГДА строго больше `sell`: торговые бонусы сначала съедают наценку, а когда
 * она кончилась — дорожает и покупка. Других формул цены у сделок за кредиты быть не должно.
 *
 * Обмен ресурса на ЭНЕРГИЮ (экспорт и импорт здания, первая фаза Брокера) сюда не входит:
 * энергия обратно в кредиты не превращается, круга там нет.
 */

import type Decimal from 'break_eternity.js';
import { D } from '../math/format';
import { computeBandwidth, computeTradeMultiplier } from '../constants/progression';
import { aggregatePolicyEffects, type PolicyEffects } from '../production/policyEffects';
import { balanceNumber } from '../tuning/balance';
import type { PolicyId, UpgradeId } from '../gameTypes';

const BUY_MARKUP = balanceNumber({
  key: 'market.buy_markup',
  group: 'Рынок',
  section: 'Наценка',
  label: 'Наценка при покупке',
  hint: 'Доля: 0.3 — покупка на 30% дороже котировки',
  default: 0.3,
  min: 0,
  max: 10,
  step: 0.01,
});

/*
 * Минимум не ноль: при нулевом разрыве покупка сравнялась бы с продажей, а ошибка округления
 * решала бы, в чью пользу круг.
 */
const MIN_SPREAD = balanceNumber({
  key: 'market.min_spread',
  group: 'Рынок',
  section: 'Наценка',
  label: 'Насколько покупка дороже продажи при любых бонусах',
  hint: 'Доля: 0.05 — купить и тут же продать всегда минус 5%',
  default: 0.05,
  min: 0.01,
  max: 10,
  step: 0.01,
});

const LINE_PER_BANDWIDTH = balanceNumber({
  key: 'market.line_per_bandwidth',
  group: 'Рынок',
  section: 'Автоматическая торговля',
  label: 'Единиц в секунду на единицу пропускной способности',
  hint: '2 при базовой способности 6 — 12 единиц в секунду на здание',
  default: 2,
  min: 0,
  max: 1e6,
  step: 0.5,
});

/** Множители к котировке: сколько игрок получает при продаже и платит при покупке. */
export interface TradeTerms {
  sell: number;
  buy: number;
}

export interface TradeTermsInput {
  /** Множитель торговых политик («Свободный рынок»). */
  policyTradePrice: number;
  /** Множитель кредитов от продажи («Экспортная экономика»). */
  sellCredits: number;
  /** Множитель улучшения «Биржа: Маржа». */
  tradeMargin: number;
}

/** Множитель из данных: ноль, минус и NaN превратили бы товар в подарок. */
const safeMult = (value: number): number => (Number.isFinite(value) && value > 0 ? value : 1);

export function tradeTerms(input: TradeTermsInput): TradeTerms {
  const policy = safeMult(input.policyTradePrice);
  const sell = policy * safeMult(input.sellCredits) * safeMult(input.tradeMargin);
  const buy = Math.max((1 + BUY_MARKUP.get()) / policy, sell * (1 + MIN_SPREAD.get()));
  return { sell, buy };
}

/** Условия по уже собранным эффектам политик — для тика, где они посчитаны один раз на шаг. */
export function tradeTermsFrom(policyEffects: PolicyEffects, levels: Record<UpgradeId, number>): TradeTerms {
  return tradeTerms({
    policyTradePrice: policyEffects.tradePrice,
    sellCredits: policyEffects.specials.sellCredits,
    tradeMargin: computeTradeMultiplier(levels),
  });
}

/** Условия по состоянию игрока — для действий стора и панелей рынка. */
export function tradeTermsOf(activePolicies: readonly PolicyId[], levels: Record<UpgradeId, number>): TradeTerms {
  return tradeTermsFrom(aggregatePolicyEffects(activePolicies), levels);
}

/** Котировка: цена ресурса с учётом события рынка. С ней сравнивают целевую цену ордера. */
export const marketQuote = (price: Decimal, eventMultiplier: number | undefined): Decimal =>
  price.mul(D(eventMultiplier ?? 1));

/** Сколько кредитов игрок получит за единицу. */
export const sellUnitPrice = (quote: Decimal, terms: TradeTerms): Decimal => quote.mul(terms.sell);

/** Сколько кредитов игрок заплатит за единицу. */
export const buyUnitPrice = (quote: Decimal, terms: TradeTerms): Decimal => quote.mul(terms.buy);

/**
 * Сколько единиц ресурса в секунду проходит через линию одного здания (или Брокера) при
 * автоматической торговле.
 *
 * Предел в 12 единиц стоял числом в четырёх местах тика, а «Логистика: Пропускная» за 10
 * уровней и ~31,6 тыс. ⚡ меняла только цифру на экране (аудит 12.2026, п. 157). Это
 * единственная линия в игре с пределом — доставка между клетками мгновенная, — ей улучшение и
 * принадлежит. Без улучшения выходит прежние 12.
 */
export const tradeLinePerSecond = (levels: Record<UpgradeId, number>): Decimal =>
  computeBandwidth(levels).mul(LINE_PER_BANDWIDTH.get());
