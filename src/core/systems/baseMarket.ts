/**
 * ЦЕНЫ РЫНКА БАЗЫ: параметры колебаний, событие рынка и пересчёт раз в несколько секунд.
 *
 * Вынесено из `gameStore.ts` (аудит 12.2026, п. 112). Почём покупают и продают — `marketPrice.ts`.
 */

import type Decimal from 'break_eternity.js';
import { balanceNumber } from '../tuning/balance';
import type { MarketEvent, TradeResourceType } from '../gameTypes';
import { marketPriceView } from '../constants/market';
import { recordPrices } from './marketHistory';
import { D } from '../math/format';

/*
 * ЧИСЛА БАЛАНСА — ПАРАМЕТРЫ РЕДАКТОРА (core/tuning). Константы этого файла стали объявлениями
 * `balanceNumber`/`balanceDecimal`: значение по умолчанию прежнее, администратор меняет его из
 * админ-панели, правка приходит по SSE. Читать — `.get()` (`.dec()` для Decimal) В МОМЕНТ
 * ИСПОЛЬЗОВАНИЯ: копия в модульной константе правку посреди игры не увидела бы.
 */
export const MARKET_UPDATE_SECONDS = balanceNumber({
  key: 'market.update_seconds',
  group: 'Рынок',
  section: 'Колебания цен',
  label: 'Интервал обновления цен биржи',
  unit: 'с',
  default: 30,
  // Чаще секунды тик пересчитывал бы рынок на каждом шаге без всякого смысла для игрока.
  min: 1,
  max: 3600,
  step: 1,
});

const MARKET_VOLATILITY = balanceNumber({
  key: 'market.volatility',
  group: 'Рынок',
  section: 'Колебания цен',
  label: 'Разброс цены за одно обновление',
  hint: 'Доля: 0.05 — цена гуляет в пределах ±5%',
  default: 0.05,
  min: 0,
  max: 0.9,
  step: 0.01,
});

const MARKET_PULL_TO_BASE = balanceNumber({
  key: 'market.pull_to_base',
  group: 'Рынок',
  section: 'Колебания цен',
  label: 'Притяжение цены к базовой за обновление',
  hint: 'Доля: 0.1 — цена сдвигается на 10% пути к базовой',
  default: 0.1,
  min: 0,
  max: 1,
  step: 0.01,
});

const MARKET_MIN_PRICE = balanceNumber({
  key: 'market.min_price',
  group: 'Рынок',
  section: 'Колебания цен',
  label: 'Нижняя граница цены',
  unit: '₡',
  default: 0.05,
  min: 0.0001,
  max: 1e6,
  step: 0.01,
});

const MARKET_MAX_PRICE = balanceNumber({
  key: 'market.max_price',
  group: 'Рынок',
  section: 'Колебания цен',
  label: 'Верхняя граница цены',
  unit: '₡',
  default: 999999,
  min: 1,
  max: 1e15,
  step: 1000,
});

const MARKET_NORMAL_EVENT_CHANCE = balanceNumber({
  key: 'market.normal_event_chance',
  group: 'Рынок',
  section: 'События рынка',
  label: 'Шанс обычного рынка при смене события',
  hint: 'Доля: 0.5 — в половине случаев без особого события',
  default: 0.5,
  min: 0,
  max: 1,
  step: 0.05,
});

const INITIAL_MARKET_EVENT: MarketEvent = {
  id: 'normal',
  name: 'Обычный рынок',
  multiplier: 1.0,
};

// Base prices from balance.md
/*
 * Базовые цены биржи — вид на общую таблицу параметров `market.price.<ресурс>`
 * (constants/market.ts): та же цена кормит оценку забега и торговца, и две строки в редакторе
 * на одно число развели бы их. Набор ключей — прежний, ровно торгуемые ресурсы.
 */
const BASE_MARKET_PRICES: Record<TradeResourceType, Decimal> = marketPriceView<TradeResourceType>([
  'ore',
  'ice',
  'carbon',
  'steel',
  'natural_gas',
  'oil',
  'gasoline',
  'plastic',
  'glass',
  'sand',
  'uranium',
  'chrome',
  'titanium',
  'copper',
  'semiconductors',
  'dynamite',
  'fiber',
  'integrated_circuit',
  'battery',
  'engine',
  'display',
  'computer',
  'liquid_fuel',
  'chrome_alloy',
  'titanium_alloy',
  'enriched_uranium',
  'weapon',
  'artillery',
  'radar',
  'nuclear_bomb',
  'jet_engine',
  'satellite',
  'rocket',
  'spaceship',
  'console',
  'space_station',
  'robot',
  'music_album',
  'movie',
  'video_game',
  'vr_headset',
  'ar_glasses',
  'gaming_console',
  'smart_tv',
  'artwork',
  'sculpture',
  'literature',
  'fashion',
  'jewelry',
  'medicine',
  'vaccine',
  'cryptocurrency',
]);

/** Снимок базовых цен обычным объектом: для состояния рынка, куда геттеры класть нельзя. */
export const baseMarketPricesSnapshot = (): Record<TradeResourceType, Decimal> => ({ ...BASE_MARKET_PRICES });

export const INITIAL_MARKET = {
  // Снимок, а не сама таблица-вид: объект уезжает в состояние (см. core/tuning/balance.ts).
  prices: baseMarketPricesSnapshot(),
  event: INITIAL_MARKET_EVENT,
  nextUpdateAt: Date.now() + MARKET_UPDATE_SECONDS.get() * 1000,
  // Первая точка графика — стартовые цены.
  history: recordPrices(undefined, baseMarketPricesSnapshot(), Date.now()),
};

// Market events configuration
const MARKET_EVENTS: MarketEvent[] = [
  { id: 'normal', name: 'Обычный рынок', multiplier: 1.0 },
  { id: 'war', name: 'Военное время', multiplier: 1.5 },
  { id: 'deficit', name: 'Дефицит ресурсов', multiplier: 1.8 },
  { id: 'surplus', name: 'Перепроизводство', multiplier: 0.7 },
  { id: 'boom', name: 'Экономический бум', multiplier: 1.2 },
  { id: 'crisis', name: 'Экономический кризис', multiplier: 0.5 },
];

/*
 * Множители событий рынка — параметры (группа «Рынок», подгруппа «События рынка»). Сами
 * объекты событий не трогаем: выбранное событие уезжает в состояние и в сейв, а геттер в
 * состоянии — это новое значение на каждое чтение селектора. Правку подмешивает rollEvent.
 */
const MARKET_EVENT_MULTIPLIER = Object.fromEntries(
  MARKET_EVENTS.filter((event) => event.id !== 'normal').map((event) => [
    event.id,
    balanceNumber({
      key: `market.event.${event.id}.multiplier`,
      group: 'Рынок',
      section: 'События рынка',
      label: `Множитель цен: ${event.name}`,
      default: event.multiplier,
      min: 0.01,
      max: 100,
      step: 0.05,
    }),
  ]),
);

/** Событие с множителем из правки. Без правки — тот же объект, что и раньше. */
const tunedMarketEvent = (event: MarketEvent): MarketEvent => {
  const param = MARKET_EVENT_MULTIPLIER[event.id];
  if (!param) return event;
  const multiplier = param.get();
  return multiplier === event.multiplier ? event : { ...event, multiplier };
};

export const TRADEABLE: TradeResourceType[] = [
  'ore', 'ice', 'carbon', 'steel',
  'natural_gas', 'oil', 'gasoline', 'plastic', 'glass', 'sand',
  'uranium', 'chrome', 'titanium',
  'copper', 'semiconductors', 'dynamite', 'fiber',
  'integrated_circuit', 'battery', 'engine', 'display', 'computer',
  'liquid_fuel', 'chrome_alloy', 'titanium_alloy', 'enriched_uranium',
  'weapon', 'artillery', 'radar', 'nuclear_bomb',
  'jet_engine', 'satellite', 'rocket', 'spaceship', 'console', 'space_station',
  'robot',
  // Фаза 3: Торгуемые T6-T7 ресурсы
  'music_album', 'movie', 'video_game', 'vr_headset', 'ar_glasses',
  'gaming_console', 'smart_tv', 'artwork', 'sculpture', 'literature',
  'fashion', 'jewelry', 'medicine', 'vaccine', 'cryptocurrency'
];

const clampPrice = (p: Decimal) => {
  const min = D(MARKET_MIN_PRICE.get());
  const max = D(MARKET_MAX_PRICE.get());
  return p.max(min).min(max);
};

const randomInRange = (min: number, max: number) => min + Math.random() * (max - min);

export const rollEvent = (): MarketEvent => {
  const roll = Math.random();
  // 50% - normal, 50% - special event
  if (roll < MARKET_NORMAL_EVENT_CHANCE.get()) {
    return MARKET_EVENTS[0]; // normal
  }

  // Pick random special event
  const specialEvents = MARKET_EVENTS.slice(1);
  const eventIndex = Math.floor(Math.random() * specialEvents.length);
  return tunedMarketEvent(specialEvents[eventIndex]);
};

export const updateMarketPrices = (prevPrices: Record<TradeResourceType, Decimal>) => {
  const next: Record<TradeResourceType, Decimal> = { ...prevPrices };

  // Параметры читаются один раз на обновление: правка посреди цикла дала бы рынку два правила.
  const spread = MARKET_VOLATILITY.get();
  const pull = MARKET_PULL_TO_BASE.get();
  // Без правки это ровно прежние 0.95/1.05 и 0.9: в double 1 ∓ 0.05 и 1 − 0.1 точны.
  const low = 1 - spread;
  const high = 1 + spread;
  const keep = 1 - pull;

  // Apply small volatility to prices (±5%)
  for (const res of TRADEABLE) {
    const volatility = randomInRange(low, high);
    const basePrice = BASE_MARKET_PRICES[res];
    // Keep prices fluctuating around base price
    const newPrice = prevPrices[res].mul(volatility);
    // Gently pull prices back toward base price
    const pullToBase = newPrice.mul(keep).add(basePrice.mul(pull));
    next[res] = clampPrice(pullToBase);
  }

  return next;
};
