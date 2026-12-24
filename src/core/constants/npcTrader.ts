/**
 * ВОЛЬНЫЙ ТОРГОВЕЦ (Scens/15-Новый-сценарий.md §4, Scens/16-Сценарий-2.0.md §1.5).
 *
 * ЗАЧЕМ ОТДЕЛЬНЫЙ ТОРГОВЕЦ, ЕСЛИ В ИГРЕ ЕСТЬ БИРЖА
 * Биржа серверная и ОБЩАЯ: сделка зависит от чужой ликвидности. Вешать на неё первое
 * знакомство с торговлей нельзя — новичок может просто не найти контрагента, и обучающая
 * сцена превратится в зависший квест. Плюс биржа открывается только во второй главе.
 *
 * И это не костыль ради обучения: жилы конечны, а редких металлов на стартовой планете
 * нет вовсе (STARTER_MAP_DEPOSITS). Канал, через который можно получить то, чего здесь не
 * добыть, нужен всегда — просто в первый раз он ещё и объясняет, зачем торговля бывает.
 *
 * ПОЧЕМУ ПЕРВАЯ СДЕЛКА — ОДИН К ОДНОМУ
 * Курс требует понимания цен, которого у игрока пока нет. Бартер «столько же за столько
 * же» понятен без единой цифры, а сюжетное объяснение у него честное: у торговца сломалась
 * станция добычи, ему дороже время, чем курс. Последующие сделки идут уже по ценам.
 *
 * ПОЧЕМУ ТОРГОВЦУ НУЖНА НЕ НЕФТЬ, А «ТО, ЧТО У ИГРОКА ЕСТЬ»
 * Первая редакция просила ровно нефть: две технологии второй эры плюс скважина. Игрок,
 * не выбравший эту ветку, не встречал торговца никогда, и утверждение «сцена обязательна»
 * было враньём. Теперь торговец «срочно нуждается» в первом из TRADER_WANTS_CANDIDATES,
 * которого у игрока накопилось на сделку. Сталь стоит первой: она есть у каждого к
 * десятому зданию, а лор («встал добывающий модуль, нужен ремонт») с ней сходится лучше.
 */

import type { DepositType, ResourceType } from '../gameTypes';
import { BASE_RESOURCE_PRICES } from './market';
import { RESOURCE_LABEL } from './labels';

export const TRADER_NAME = 'Вольный торговец Сельм';

/**
 * Что торговцу может быть нужно, в порядке предпочтения. Всё это добывается или
 * производится на стартовой карте — иначе меняться нечем.
 */
export const TRADER_WANTS_CANDIDATES: readonly ResourceType[] = ['steel', 'oil', 'natural_gas', 'copper'];

/** Значение по умолчанию (для старых сейвов и тестов): первый кандидат. */
export const TRADER_WANTS: ResourceType = TRADER_WANTS_CANDIDATES[0];

/** Сколько единиц просит первая, обучающая сделка. */
export const FIRST_DEAL_AMOUNT = 200;

/**
 * Сколько сделок держим в предложении одновременно.
 * Три: одна очевидно выгодная, одна спорная, одна про запас — иначе выбора нет,
 * а «выбор из одного» читается как кнопка «получить».
 */
export const DEALS_ON_OFFER = 3;

/** Как часто предложения обновляются. Полчаса: чаще — суета, реже — торговец «мёртвый». */
export const DEAL_REFRESH_MS = 30 * 60 * 1000;

export interface TraderDeal {
  id: string;
  /** Что торговец отдаёт — то, чего на этой карте не добыть. */
  gives: ResourceType;
  givesAmount: number;
  /** Что просит взамен. */
  wants: ResourceType;
  wantsAmount: number;
  /** Обучающая сделка: один к одному и без неё рынок не открывается. */
  tutorial?: boolean;
}

/**
 * Что торговцу нужно прямо сейчас: первый кандидат, которого на складе хватает на
 * обучающую сделку. `null` — ни одного, знакомиться рано.
 */
export function pickTraderWants(stockOf: (resource: ResourceType) => number): ResourceType | null {
  for (const candidate of TRADER_WANTS_CANDIDATES) {
    if (stockOf(candidate) >= FIRST_DEAL_AMOUNT) return candidate;
  }
  return null;
}

/**
 * Первая сделка. Фиксированная, а не сгенерированная: это сцена, и её условия не должны
 * зависеть от броска — иначе «один к одному», о котором говорит торговец, окажется враньём.
 */
export function firstDeal(gives: DepositType, wants: ResourceType = TRADER_WANTS): TraderDeal {
  return {
    id: 'deal_first',
    gives,
    givesAmount: FIRST_DEAL_AMOUNT,
    wants,
    wantsAmount: FIRST_DEAL_AMOUNT,
    tutorial: true,
  };
}

/**
 * Обычные сделки — по базовым ценам с наценкой торговца.
 *
 * Наценка есть всегда: торговец удобнее биржи (мгновенно, без ордеров и комиссии), и если
 * он ещё и дешевле, биржа не понадобится никогда. Это ровно та ошибка, из-за которой
 * обучающие «магазины» в играх переживают весь остальной контент.
 */
export const TRADER_MARKUP = 1.35;

export function generateDeals(
  absent: readonly DepositType[],
  wantsStock: ResourceType,
  rng: () => number = Math.random
): TraderDeal[] {
  if (absent.length === 0) return [];

  const deals: TraderDeal[] = [];
  for (let i = 0; i < DEALS_ON_OFFER; i++) {
    const gives = absent[Math.floor(rng() * absent.length) % absent.length];
    const givesAmount = 50 + Math.floor(rng() * 150);

    const givesPrice = (BASE_RESOURCE_PRICES[gives] ?? undefined)?.toNumber() ?? 1;
    const wantsPrice = (BASE_RESOURCE_PRICES[wantsStock] ?? undefined)?.toNumber() ?? 1;
    const wantsAmount = Math.max(
      1,
      Math.ceil((givesAmount * givesPrice * TRADER_MARKUP) / Math.max(wantsPrice, 0.0001))
    );

    deals.push({ id: `deal_${i}_${gives}`, gives, givesAmount, wants: wantsStock, wantsAmount });
  }
  return deals;
}

/*
 * СБЫТ ЗА КРЕДИТЫ (Scens/17, §4.2).
 *
 * В первой главе нет биржи и контрактов, а здания дорожают ×1,15: к тридцатому зданию кредиты
 * кончались, и заработать их было негде, кроме наград. Торговец после обучающей сделки
 * покупает то, что станция уже делает, — сталь, стекло, пластик — за кредиты по 0,8 базовой
 * цены. Дешевле биржи: у биржи ликвидность и выбор, у торговца — «сразу и без ордеров».
 *
 * Спрос ограничен — столько-то единиц каждого ресурса на окно обновления предложений. Без
 * предела торговец стал бы бесконечным краном кредитов за сталь, и биржа второй главы
 * оказалась бы ненужной.
 */

/** Что торговец покупает за кредиты. Всё это делается на стартовой планете. */
export const TRADER_BUYS: readonly ResourceType[] = ['steel', 'glass', 'plastic'];

/** Доля базовой цены, которую платит торговец. */
export const TRADER_BUY_RATE = 0.8;

/** Сколько единиц каждого ресурса торговец берёт за одно окно обновления (DEAL_REFRESH_MS). */
export const TRADER_BUY_DEMAND = 300;

/** Цена торговца за единицу, в кредитах. */
export function traderBuyPrice(resource: ResourceType): number {
  const base = BASE_RESOURCE_PRICES[resource]?.toNumber() ?? 0;
  return base * TRADER_BUY_RATE;
}

/** Спрос на новое окно: полный по каждому покупаемому ресурсу. */
export function freshTraderDemand(): Partial<Record<ResourceType, number>> {
  return Object.fromEntries(TRADER_BUYS.map((resource) => [resource, TRADER_BUY_DEMAND]));
}

/**
 * Сколько продать и сколько за это получить. Продаётся всё, что есть, в пределах оставшегося
 * спроса; только целыми единицами — дробная сталь в сделке выглядела бы ошибкой.
 */
export function quoteTraderSale(
  resource: ResourceType,
  stock: number,
  demandLeft: number,
): { amount: number; credits: number } {
  if (!TRADER_BUYS.includes(resource)) return { amount: 0, credits: 0 };
  const amount = Math.max(0, Math.floor(Math.min(stock, demandLeft)));
  return { amount, credits: Math.floor(amount * traderBuyPrice(resource)) };
}

/** Подпись ресурса в родительном падеже для реплик: «нужна сталь» → «нужно 200 стали». */
function wantsLabel(resource: ResourceType): string {
  return (RESOURCE_LABEL[resource] ?? resource).toLowerCase();
}

/**
 * Реплики сцены. Лежат здесь, а не в core/icarus: говорит их не ИКАР, и смешивать голоса
 * в одном списке значило бы, что однажды кто-нибудь припишет ИКАРу чужую строку.
 *
 * Реплики, в которых звучит нужный торговцу ресурс, — функции: он выбирается по складу
 * игрока, и подставлять «нефть» в текст при сделке за сталь значило бы, что торговец врёт.
 */
export const TRADER_LINES = {
  /** ИКАР — когда игрок упёрся в отсутствующий ресурс. */
  discovery:
    'Анализ грунта завершён. Этого металла здесь нет — и не будет: планета его не содержит. Придётся искать снаружи.',
  /** ИКАР — о найденном сигнале. */
  signal: (wants: ResourceType) =>
    `Принят сигнал. Неподалёку вольный торговец: у него отказала станция добычи, и ему срочно нужно около ${FIRST_DEAL_AMOUNT} единиц — ${wantsLabel(wants)}.`,
  /** Торговец — предложение. */
  offer: (wants: ResourceType) =>
    `Слушай, у меня встал добывающий модуль, а контракт горит. Нужна ${wantsLabel(wants)} — меняюсь один к одному, не торгуясь. Мне сейчас время дороже курса.`,
  /**
   * ИКАР — зачем торговец нужен до биржи. В первой главе он один платит кредитами за излишек, а сказано
   * об этом было только в его разделе: игроки проходили главу, не продав ни единицы (bigplan 71).
   */
  income: () =>
    `Он платит кредитами: ${TRADER_BUYS.map(wantsLabel).join(', ')} — до ${TRADER_BUY_DEMAND} единиц каждого, и так каждые ` +
    `${Math.round(DEAL_REFRESH_MS / 60_000)} минут. Пока биржи нет, это наш доход. Начнёт покупать после первого обмена.`,
  /** Торговец — после обучающей сделки. */
  thanks:
    'Выручил. Держи канал связи — если понадобится что-то, чего у тебя под ногами нет, я рядом. Работаю с Гильдией вольных торговцев: когда восстановишь доступ к бирже, найдёшь там наши закупки и поставки.',
  /** ИКАР — итог сцены. */
  lesson:
    'Отмечаю: состав планет различается, и часть ресурсов добывается только там, где они есть. Торговля — не удобство, а необходимость.',
} as const;

/**
 * Состояние торговца. Живёт в сейве: встреча — событие забега, а не настройка клиента.
 */
export interface NpcTraderState {
  /** Сцена знакомства сыграна. До этого торговца в интерфейсе нет вовсе. */
  met: boolean;
  /** Обучающая сделка «один к одному» закрыта. */
  firstDealDone: boolean;
  /** Чем торговец берёт плату. Выбирается при знакомстве по складу игрока. */
  wants: ResourceType;
  deals: TraderDeal[];
  /** Когда обновить предложения. */
  refreshAt: number;
  /**
   * Сколько ещё торговец купит за кредиты в этом окне (Scens/17, §4.2). Пополняется вместе
   * с предложениями; до обучающей сделки пуст — торговец ещё не «свой».
   */
  demand: Partial<Record<ResourceType, number>>;
}

/**
 * Пора ли знакомить игрока с торговцем.
 *
 * Основной повод — тот, что описан в сценарии: игрок ВЗЯЛСЯ за постройку, которой нужен
 * ресурс, отсутствующий на планете. Это самый честный момент: вопрос «где это взять?»
 * возникает у игрока сам, и ответ приходит ровно на него.
 *
 * Запасной повод — размер базы. Без него сцена зависела бы от того, откроет ли игрок
 * конкретную ветку технологий, и у части игроков не сыграла бы никогда. Обучающая сцена,
 * которая может не случиться, — это не сцена.
 *
 * Оба повода требуют запаса того, что торговец берёт (см. pickTraderWants): меняться
 * нечем — знакомиться незачем.
 */
export function shouldMeetTrader(input: {
  placedBuildings: number;
  wantsInStock: number;
  selectedBuildingNeedsAbsent: boolean;
}): boolean {
  if (input.wantsInStock < FIRST_DEAL_AMOUNT) return false;
  return input.selectedBuildingNeedsAbsent || input.placedBuildings >= 12;
}
