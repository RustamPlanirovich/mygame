/**
 * ПИК ПРОИЗВОДСТВА ЗАБЕГА (Scens/19, этап 0.2).
 *
 * Формула QP считала «1 QP за 10 зданий» (Scens/18, §3) — и десять аварийных генераторов
 * стоили ровно стартовые 1 000 ₡ (50 ₡ × 1,15⁹ в сумме ≈ 1 015), то есть кнопка «Престиж»
 * загоралась на первой минуте без единого майнера. Считать поставленное — считать то, что
 * игрок может наштамповать; считать надо то, что база ПРОИЗВОДИТ.
 *
 * Мера — стоимость производства в секунду: нетто каждого ресурса (что здания НА ДЕЛЕ выпустили
 * минус что они на деле израсходовали) × базовая цена. До аудита 12.2026 (п. 154) бралась
 * паспортная ставка каталога, и завод без сырья и вне энергосети давал полный пик: перед
 * престижем и концом карты дня выгодно было застроить поле мёртвыми заводами.
 * Нетто, а не брутто: руда, ушедшая в плавильню, уже посчитана сталью, а сталь стоит
 * дороже — это добавленная стоимость экономики, а не оборот. Энергия цены не имеет и не
 * считается: генератор сам по себе стоит ноль, обесточенная база не выпускает ничего.
 *
 * Фактический выпуск за один шаг дрожит (удвоение, полный склад, сырьё пачкой), и максимум по
 * дрожи — это максимум удачи. Поэтому пик берётся по среднему за PEAK_SMOOTHING_SECONDS.
 *
 * Пик, а не текущее значение: сброс — это расчёт, и игрок не должен терять очки за то, что
 * перед престижем снёс базу или у него кончилась жила. Пик живёт в `prestige.runPeakValuePerSec`
 * и обнуляется вместе с забегом.
 *
 * Корень, а не деление: поздняя база печатает миллионы в секунду, и линейная шкала давала
 * бы в сотни раз больше QP, чем слагаемое за кредиты. √14 ≈ 3 — честная первая глава
 * (4 майнера, 2 сборщика, 2 плавильни) получает те же 3 QP, что раньше давали 30 зданий.
 */

import type Decimal from 'break_eternity.js';
import { D } from '../math/format';
import { BASE_RESOURCE_PRICES } from '../constants/market';
import type { ResourceType } from '../gameTypes';
import { balanceNumber } from '../tuning/balance';
import { smoothRate } from './netRate';

const PEAK_SMOOTHING_SECONDS = balanceNumber({
  key: 'prestige.peak_smoothing_seconds',
  group: 'Престиж',
  section: 'Пик производства',
  label: 'За сколько секунд усредняется пик производства',
  hint: '10 — новое производство попадает в пик на 95% за полминуты',
  unit: 'с',
  default: 10,
  min: 0,
  max: 600,
  step: 1,
});

/** Стоимость нетто-производства в секунду при данной энергоэффективности. */
export function productionValuePerSec(
  rates: Readonly<Partial<Record<ResourceType, Decimal>>>,
  energyEfficiency: number,
): Decimal {
  if (!(energyEfficiency > 0)) return D(0);
  let total = D(0);
  for (const [res, rate] of Object.entries(rates)) {
    if (!rate || rate.lte(0)) continue;
    const price = BASE_RESOURCE_PRICES[res as ResourceType];
    if (!price) continue;
    total = total.add(rate.mul(price));
  }
  return total.mul(D(Math.min(1, energyEfficiency)));
}

/**
 * Измеритель пика: среднее нетто каждого ресурса. Живёт рядом со стором, как расписание тика:
 * это не прогресс игрока — в сейв ему незачем, а менять ссылку на `prestige` ради него 20 раз в
 * секунду значило бы столько же раз перерисовать панель престижа.
 */
export interface PeakMeter {
  runKey: unknown;
  lastPeak: Decimal;
  rates: Partial<Record<ResourceType, Decimal>>;
}

export const createPeakMeter = (): PeakMeter => ({ runKey: undefined, lastPeak: D(0), rates: {} });

/**
 * Учесть шаг и вернуть среднюю стоимость производства в секунду. МУТИРУЕТ измеритель.
 *
 * Новый забег узнаётся сам: сменился `runKey` (загрузка, другая карта, сброс) или пик в
 * состоянии стал МЕНЬШЕ виденного — внутри забега он только растёт. Без этого среднее богатой
 * партии досталось бы первому шагу следующей и сразу стало её пиком.
 */
export function advancePeakMeter(
  meter: PeakMeter,
  step: {
    runKey: unknown;
    /** Пик, записанный в состоянии. */
    peak: Decimal;
    /** Нетто ресурсов за шаг: выпущено минус израсходовано, единицы. */
    net: Readonly<Partial<Record<ResourceType, Decimal>>>;
    dt: number;
    /**
     * Во сколько раз временные прибавки подняли этот шаг: усиление гильдии, сигнал «×7», аномалия. Пик
     * считается без них: очки престижа и счёт «Карты дня» — за построенную базу, а не за купленные в этот
     * день проценты и не за удачный сигнал (bigplan 71). Делится выпуск ШАГА, а не среднее: среднее ещё
     * помнит прошлые секунды, и деление его целиком дало бы яму в начале буста и прыжок в конце.
     */
    boost?: number;
  },
): Decimal {
  const { runKey, peak, net, dt, boost = 1 } = step;
  if (meter.runKey !== runKey || peak.lt(meter.lastPeak)) {
    meter.runKey = runKey;
    meter.rates = {};
  }
  meter.lastPeak = peak;
  if (!(dt > 0)) return D(0);

  const seconds = PEAK_SMOOTHING_SECONDS.get();
  for (const res of new Set([...Object.keys(meter.rates), ...Object.keys(net)]) as Set<ResourceType>) {
    meter.rates[res] = smoothRate(meter.rates[res] ?? D(0), (net[res] ?? D(0)).div(dt * boost), dt, seconds);
  }
  return productionValuePerSec(meter.rates, 1);
}

/** QP за пик производства: √(₡/с), округлённый вниз. Ноль — допустимый результат. */
export function quantumPointsForPeak(peakValuePerSec: Decimal | undefined): number {
  if (!peakValuePerSec || peakValuePerSec.lte(0)) return 0;
  const qp = Math.floor(peakValuePerSec.sqrt().toNumber());
  return Number.isFinite(qp) ? Math.max(0, qp) : 0;
}
