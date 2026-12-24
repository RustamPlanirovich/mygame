import { D } from '../math/format';
import type { ResourceType } from '../gameTypes';
import type { TradeResourceType } from '../gameTypes.market';
import Decimal from 'break_eternity.js';
import { resourceName, tuneRecord } from '../tuning/balance';

/**
 * Базовые цены ресурсов в кредитах (Credits)
 * Согласно balance.md
 */
export const BASE_RESOURCE_PRICES: Partial<Record<ResourceType, Decimal>> = {
  ore: D(2),
  ice: D(3),
  carbon: D(4),
  steel: D(15),
  // Была 1000: конденсатор окупался за 3–4 минуты против получаса у соседей (аудит 12.2026, п. 106).
  dark_matter: D(250),
  // Фаза 2: Базовые новые ресурсы
  natural_gas: D(5),
  oil: D(6),
  gasoline: D(12),
  plastic: D(10),
  glass: D(8),
  chemicals: D(14),
  sand: D(1),
  // Фаза 2.3: Металлические ресурсы
  uranium: D(50),
  chrome: D(25),
  titanium: D(30),
  // Фаза 2.4-2.5: Продвинутые ресурсы
  copper: D(8),
  semiconductors: D(35),
  dynamite: D(22),
  fiber: D(16),
  // Фаза 2.6: Сложные производственные ресурсы
  integrated_circuit: D(60),
  battery: D(45),
  engine: D(80),
  display: D(55),
  computer: D(120),
  liquid_fuel: D(18),
  chrome_alloy: D(40),
  titanium_alloy: D(50),
  enriched_uranium: D(150),
  // Фаза 2.7: Военные ресурсы
  weapon: D(70),
  artillery: D(100),
  radar: D(90),
  nuclear_bomb: D(500),
  // Фаза 2.8: Космические ресурсы
  jet_engine: D(200),
  satellite: D(300),
  rocket: D(250),
  spaceship: D(500),
  console: D(150),
  space_station: D(1000),
  // Фаза 2.9: Специальные ресурсы
  robot: D(180),
};

/**
 * Базовые цены ресурсов, которые правит администратор (группа «Рынок», подгруппа «Базовые
 * цены»): одна таблица параметров на все места, где игра меряет ресурс кредитами.
 *
 * ПОЧЕМУ ОБЩАЯ ТАБЛИЦА. Цены жили в двух копиях: здесь (оценка забега в runPeak, торговец) и
 * в gameStore (биржа, к базе которой тянутся колебания). Числа совпадали, но две строки в
 * редакторе на одну цену гарантировали бы, что админ поправит одну и удивится другой. Поэтому
 * параметр `market.price.<ресурс>` один, а обе таблицы — только ВИДЫ на него со своим набором
 * ключей: состав каждой остался прежним, иначе оценка забега начала бы считать ресурсы,
 * которых в ней не было.
 *
 * Ресурсы шестой-седьмой ступени есть только у биржи, тёмная материя и химикаты — только здесь.
 */
export const MARKET_BASE_PRICES_BY_RESOURCE: Partial<Record<ResourceType, Decimal>> = {
  ...BASE_RESOURCE_PRICES,
  // Фаза 3: торгуемые ресурсы T6-T7 — цены биржи из gameStore, до этого только там.
  music_album: D(250),
  movie: D(450),
  video_game: D(350),
  vr_headset: D(280),
  ar_glasses: D(220),
  gaming_console: D(200),
  smart_tv: D(180),
  artwork: D(400),
  sculpture: D(350),
  literature: D(120),
  fashion: D(180),
  jewelry: D(500),
  medicine: D(150),
  vaccine: D(280),
  cryptocurrency: D(600),
};

tuneRecord(MARKET_BASE_PRICES_BY_RESOURCE, {
  prefix: 'market.price',
  group: 'Рынок',
  section: 'Базовые цены',
  label: (res) => resourceName(res),
  unit: '₡',
  // Ноль сделал бы ресурс бесплатным, а цена биржи делится на него при оценке сделок.
  min: 0.01,
  max: 1e12,
  step: 1,
});

/**
 * Вид таблицы цен с набором ключей `keys`: каждое поле — геттер общей цены. Пустой ресурс
 * (цены нет) в вид не попадает, как не было его и в исходной таблице.
 */
export function marketPriceView<K extends ResourceType>(keys: readonly K[]): Record<K, Decimal> {
  const view = {} as Record<K, Decimal>;
  for (const key of keys) {
    if (!(key in MARKET_BASE_PRICES_BY_RESOURCE)) continue;
    Object.defineProperty(view, key, {
      enumerable: true,
      configurable: true,
      get: () => MARKET_BASE_PRICES_BY_RESOURCE[key] as Decimal,
    });
  }
  return view;
}

// Свой набор ключей остаётся прежним — см. MARKET_BASE_PRICES_BY_RESOURCE.
for (const key of Object.keys(BASE_RESOURCE_PRICES) as ResourceType[]) {
  Object.defineProperty(BASE_RESOURCE_PRICES, key, {
    enumerable: true,
    configurable: true,
    get: () => MARKET_BASE_PRICES_BY_RESOURCE[key] as Decimal,
  });
}

/**
 * Модификаторы цен для рыночных событий
 */
export const MARKET_EVENT_MODIFIERS = {
  normal: { name: 'Обычный рынок', multiplier: 1.0 },
  war: { name: 'Военное время', multiplier: 1.5 }, // +50% к ценам
  deficit: { name: 'Дефицит', multiplier: 1.8 }, // +80% к ценам
  surplus: { name: 'Перепроизводство', multiplier: 0.7 }, // -30% к ценам
  boom: { name: 'Экономический бум', multiplier: 1.2 }, // +20% к ценам
  crisis: { name: 'Кризис', multiplier: 0.5 }, // -50% к ценам
} as const;

export type MarketEventType = keyof typeof MARKET_EVENT_MODIFIERS;

/**
 * Ресурсы, которыми торгует биржа, — единственный список на весь клиент.
 *
 * Было два: этот из 30 и свой у панелей биржи из 52. Справочник смотрел сюда и писал «вне рынка»
 * про ракеты, роботов и всё T6–T7, хотя на бирже они лежали рядом (аудит 12.2026, п. 108).
 *
 * Обязан совпадать с RESOURCE_UNIVERSE в server/market-sim/universe.js: чего там нет, сервер
 * отвергнет. Сверяет marketLabels.test.ts.
 */
export const MARKET_RESOURCES: TradeResourceType[] = [
  'ore', 'ice', 'carbon', 'steel',
  'natural_gas', 'oil', 'gasoline', 'plastic', 'glass', 'sand',
  'uranium', 'chrome', 'titanium',
  'copper', 'semiconductors', 'dynamite', 'fiber',
  'integrated_circuit', 'battery', 'engine', 'display', 'computer',
  'liquid_fuel', 'chrome_alloy', 'titanium_alloy', 'enriched_uranium',
  'weapon', 'artillery', 'radar', 'nuclear_bomb',
  'jet_engine', 'satellite', 'rocket', 'spaceship', 'console', 'space_station',
  'robot',
  // T6–T7
  'music_album', 'movie', 'video_game', 'vr_headset', 'ar_glasses',
  'gaming_console', 'smart_tv', 'artwork', 'sculpture', 'literature',
  'fashion', 'jewelry', 'medicine', 'vaccine', 'cryptocurrency',
];

/** Тот же список для мест, где под рукой любой ResourceType: `includes` не примет более узкий тип. */
export const TRADEABLE_RESOURCES: ResourceType[] = MARKET_RESOURCES;

/**
 * Вычисление цены продажи с учетом события
 */
export function calculateSellPrice(
  resource: ResourceType,
  event: MarketEventType = 'normal'
): Decimal {
  const basePrice = BASE_RESOURCE_PRICES[resource] ?? D(1);
  const modifier = MARKET_EVENT_MODIFIERS[event]?.multiplier ?? 1.0;
  return basePrice.mul(D(modifier));
}

/**
 * Вычисление цены покупки (обычно выше цены продажи)
 * Наценка 30% для баланса
 */
export function calculateBuyPrice(
  resource: ResourceType,
  event: MarketEventType = 'normal'
): Decimal {
  const sellPrice = calculateSellPrice(resource, event);
  return sellPrice.mul(D(1.3)); // +30% наценка для покупки
}
