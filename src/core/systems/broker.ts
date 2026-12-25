/**
 * БРОКЕР: С КАКОГО ЗАПАСА ПРОДАЁТ И СКОЛЬКО ПРИНЁС (bigplan 73).
 *
 * О пользе Брокера игра не говорила ничего: включил, ⚡ списывается, а сколько пришло — не видно, потому что
 * выручка тонула в общем приходе кредитов. Шаг игры записывает её сюда, а карточка на «Рынке» показывает
 * за последний час игры.
 *
 * Живёт рядом со стором, а не в состоянии (как outputMeter.ts): это не прогресс, и в сейв ему незачем. Поэтому
 * после загрузки счёт начинается заново — и карточка пишет, за сколько минут он собран, а не «за час».
 */
import type Decimal from 'break_eternity.js';
import type { DemonsState, TradeResourceType } from '../gameTypes';
import { D } from '../math/format';

/** Доля склада, выше которой Брокер продаёт: остальное — запас игрока. */
export const BROKER_KEEP_SHARE = D('0.90');

/**
 * Сколько этого товара Брокер оставит на складе; null — он его не тронет (выключен или товар в «Не продавать»).
 *
 * «До полного» покупало доверху, а Брокер тут же продавал верхние 10 % по цене продажи — на трети дешевле
 * (bigplan 77). Аренду не спрашиваем: без ⚡ Брокер стоит минуту, а купленное сгорит, как только ток вернётся.
 */
export function brokerKeep(
  resource: TradeResourceType,
  cap: Decimal,
  demons: Pick<DemonsState, 'active' | 'brokerExcludeFromAutoSell'>,
): Decimal | null {
  if (!demons.active.smart_broker || demons.brokerExcludeFromAutoSell[resource]) return null;
  return cap.mul(BROKER_KEEP_SHARE);
}

const MINUTE = 60;
const MINUTES = 60;

interface MinuteSales {
  credits: Decimal;
  energy: Decimal;
}

export interface BrokerMeter {
  /** Последние минуты, текущая — последней. */
  minutes: MinuteSales[];
  /** Сколько секунд прошло в текущей минуте. */
  elapsed: number;
  /** Работал ли Брокер на прошлом шаге. */
  working: boolean;
}

const nothing = (): MinuteSales => ({ credits: D(0), energy: D(0) });

export const createBrokerMeter = (): BrokerMeter => ({ minutes: [nothing()], elapsed: 0, working: false });

/** Счётчик базы: его пишет шаг игры и читает карточка Брокера. */
export const baseBrokerMeter = createBrokerMeter();

/** Записать шаг. Зовут и при выключенном Брокере: иначе вчерашняя выручка висела бы «за последний час». */
export function noteBrokerSales(meter: BrokerMeter, dt: number, credits: Decimal, energy: Decimal, working: boolean): void {
  if (!(dt > 0)) return;
  // Включили, а продаж за час не было: счёт — с этой минуты. Раньше он шёл с загрузки страницы, и только что
  // включённый Брокер писал «за 14 минут», занижая заработок (bigplan 77).
  if (working && !meter.working && meter.minutes.every((m) => m.credits.eq(0))) {
    meter.minutes = [nothing()];
    meter.elapsed = 0;
  }
  meter.working = working;
  if (credits.gt(0) || energy.gt(0)) {
    const current = meter.minutes[meter.minutes.length - 1];
    current.credits = current.credits.add(credits);
    current.energy = current.energy.add(energy);
  }
  meter.elapsed += dt;
  while (meter.elapsed >= MINUTE) {
    meter.elapsed -= MINUTE;
    meter.minutes.push(nothing());
    if (meter.minutes.length > MINUTES) meter.minutes.shift();
  }
}

export interface BrokerSales extends MinuteSales {
  /** За сколько минут игры собрано, от 1 до 60. */
  minutes: number;
}

export function brokerSales(meter: BrokerMeter): BrokerSales {
  const total = meter.minutes.reduce(
    (sum, m) => ({ credits: sum.credits.add(m.credits), energy: sum.energy.add(m.energy) }),
    nothing(),
  );
  return { ...total, minutes: meter.minutes.length };
}
