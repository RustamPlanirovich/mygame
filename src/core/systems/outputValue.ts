/**
 * ВЫПУСК БАЗЫ В ₡/с — число шапки (bigplan 77).
 *
 * Шапка складывала ставки «±N/с» склада, а в них вычтены продажи: включил Брокера — и «выпуск» падал с 1.16K до 12.
 * Теперь это тот же выпуск за вычетом расхода, по которому престиж считает пик (runPeak.ts): шаг записывает его
 * один раз. Среднее здесь короче, чем у пика: пик начинается с нуля, и после каждого входа шапка полминуты врала бы.
 *
 * Живёт рядом со стором, как и измеритель пика: это не прогресс, и в сейв ему незачем.
 */
import type Decimal from 'break_eternity.js';
import type { ResourceType } from '../gameTypes';
import { D } from '../math/format';
import { smoothRate } from './netRate';
import { productionValuePerSec } from './runPeak';

type Amounts = Partial<Record<ResourceType, Decimal>>;

const SAMPLE_SECONDS = 1;
/** Подвоз приходит пачками: секундные числа без среднего дрожали бы. */
const SMOOTHING_SECONDS = 3;

export interface OutputValueMeter {
  value: Decimal;
  runKey: unknown;
  /** Сумма за неполную секунду. */
  net: Amounts;
  seconds: number;
  /** null — первая секунда партии: её число и есть среднее. */
  rates: Amounts | null;
}

export const createOutputValueMeter = (): OutputValueMeter => ({ value: D(0), runKey: undefined, net: {}, seconds: 0, rates: null });

/** Измеритель базы: пишет шаг игры, читает шапка. */
export const baseOutputValue = createOutputValueMeter();

/** Учесть шаг: `net` — выпущено минус израсходовано, единицы. */
export function noteOutputValue(meter: OutputValueMeter, step: { runKey: unknown; net: Readonly<Amounts>; dt: number }): void {
  if (meter.runKey !== step.runKey) Object.assign(meter, createOutputValueMeter(), { runKey: step.runKey });
  if (!(step.dt > 0)) return;
  for (const [res, amount] of Object.entries(step.net) as [ResourceType, Decimal][]) {
    meter.net[res] = meter.net[res]?.add(amount) ?? amount;
  }
  meter.seconds += step.dt;
  // Доля шага: одиннадцать шагов по 0.1 дают 0.9999999 — и секунда не кончалась бы.
  if (meter.seconds < SAMPLE_SECONDS - 1e-6) return;

  const { net, seconds, rates } = meter;
  const next: Amounts = {};
  for (const res of new Set([...Object.keys(rates ?? {}), ...Object.keys(net)]) as Set<ResourceType>) {
    const rate = (net[res] ?? D(0)).div(seconds);
    next[res] = rates ? smoothRate(rates[res] ?? D(0), rate, seconds, SMOOTHING_SECONDS) : rate;
  }
  meter.rates = next;
  meter.net = {};
  meter.seconds = 0;
  meter.value = productionValuePerSec(next, 1);
}
