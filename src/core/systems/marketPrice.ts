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
 * `buy`, и `buy` ВСЕГДА больше `sell` не меньше чем на MIN_SPREAD: бонусы к продаже поднимают и
 * цену покупки. Других формул цены у сделок за кредиты быть не должно.
 *
 * Обмен ресурса на ЭНЕРГИЮ (экспорт и импорт здания, первая фаза Брокера) считается отдельно —
 * `importEnergyPrice` и `exportEnergyPrice` внизу файла: энергия обратно в кредиты не превращается,
 * круга там нет.
 */

import type Decimal from 'break_eternity.js';
import { D } from '../math/format';
import { BASIC_GOODS, MARKET_BASE_PRICES_BY_RESOURCE } from '../constants/market';
import { computeBandwidth, computeTradeMultiplier } from '../constants/progression';
import { aggregatePolicyEffects, type PolicyEffects } from '../production/policyEffects';
import { balanceNumber } from '../tuning/balance';
import type { PolicyId, ResourceType, UpgradeId } from '../gameTypes';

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
 * Почему разрыв тот же, что обычная наценка (bigplan 72). Стояло 5% — этого хватало против круга
 * «купил и тут же продал», но не против «купил, подождал события, продал»: с «Маржой» или
 * «Свободным рынком» разрыв сжимался с 30% до 5%, и любое подорожание рынка печатало кредиты.
 *
 * Минимум не ноль: при нулевом разрыве покупка сравнялась бы с продажей, а ошибка округления
 * решала бы, в чью пользу круг.
 */
const MIN_SPREAD = balanceNumber({
  key: 'market.min_spread',
  group: 'Рынок',
  section: 'Наценка',
  label: 'Насколько покупка дороже продажи при любых бонусах',
  hint: 'Доля: 0.3 — на 30%. Держите выше размаха событий рынка, иначе перепродажа выгоднее базы',
  default: 0.3,
  min: 0.01,
  max: 10,
  step: 0.01,
});

/*
 * Доплата за всё, кроме сырья и стали (bigplan 73). Пока «Торговля» торговал четырьмя ресурсами, наценки 30%
 * хватало: круг «купил на дне — продал на пике» на них приносил крохи. С пятьюдесятью двумя товарами тот же
 * круг дал бы 34 тыс. ₡ в час на полных складах — 5,7% их цены, в два с половиной раза доходнее лучшего фонда. И купленное
 * сырьё не должно быть выгоднее своего: заводы делают из него товар в 1,3–1,5 раза дороже, и при покупке
 * в полтора раза дороже котировки переработка чужого остаётся около нуля. Продажа доплаты не знает.
 */
const GOODS_MARKUP = balanceNumber({
  key: 'market.goods_markup',
  group: 'Рынок',
  section: 'Наценка',
  label: 'Доплата при покупке всего, кроме сырья и стали',
  hint: 'Доля сверх обычной наценки: 0.15 — пластик и детали ещё на 15% дороже. Руда, лёд, углерод и сталь — без доплаты',
  default: 0.15,
  min: 0,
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
  /** Множитель улучшения «Рынок: Маржа». */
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

/**
 * «Дороже обычного на 9 %» — ответ на вопрос «продавать ли сейчас» (bigplan 77). Обычная цена — та, к которой рынок
 * возвращается сам; условия игрока стоят и в ней, и в нынешней, поэтому сравнивать можно котировки.
 */
export function priceMood(quote: Decimal, resource: ResourceType): string | null {
  const usual = MARKET_BASE_PRICES_BY_RESOURCE[resource];
  if (!usual?.gt(0)) return null;
  const percent = Math.round((quote.div(usual).toNumber() - 1) * 100);
  if (percent === 0) return 'обычная цена';
  return percent > 0 ? `дороже обычного на ${percent} %` : `дешевле обычного на ${-percent} %`;
}

/** Сколько кредитов игрок получит за единицу. */
export const sellUnitPrice = (quote: Decimal, terms: TradeTerms): Decimal => quote.mul(terms.sell);

const goodsMarkup = (resource: ResourceType): number =>
  (BASIC_GOODS as readonly ResourceType[]).includes(resource) ? 1 : 1 + GOODS_MARKUP.get();

/** Во сколько раз покупка ресурса дороже его котировки. */
export const buyMultiplier = (terms: TradeTerms, resource: ResourceType): number => terms.buy * goodsMarkup(resource);

/**
 * Сколько кредитов игрок заплатит за единицу. Ресурс обязателен: у изделий доплата, и сделка, которая о ней
 * забыла, стала бы дешёвой стороной круга.
 */
export const buyUnitPrice = (quote: Decimal, terms: TradeTerms, resource: ResourceType): Decimal =>
  quote.mul(buyMultiplier(terms, resource));

/** Сколько ⚡ берёт за единицу автодокупка здания: дешевле Снабженца, но с той же доплатой за изделия. */
export const importEnergyPrice = (price: Decimal, tradeMargin: number, resource: ResourceType): Decimal =>
  price.mul(goodsMarkup(resource)).div(safeMult(tradeMargin)).max(D(0));

/** Сколько ⚡ даёт единица, проданная зданием или Брокером за энергию. */
export const exportEnergyPrice = (price: Decimal, tradeMargin: number): Decimal => price.mul(safeMult(tradeMargin));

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
